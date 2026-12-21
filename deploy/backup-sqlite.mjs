import {createHash} from 'node:crypto';
import {chmod, mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync, backup} from 'node:sqlite';
import {gunzipSync, gzipSync} from 'node:zlib';

const server = '/opt/poslanie-storage/current/server';
const require = createRequire(join(server, 'package.json'));
const {S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command, DeleteObjectsCommand} =
  require('@aws-sdk/client-s3');
const {configuration} = await import(join(server, 'config.mjs'));
const {timewebS3} = await import(join(server, 's3.mjs'));
const prefix = 'poslanie/backups/sqlite/v1/';
const filename = /^\d{4}-\d\d-\d\d\.sqlite\.gz$/;
const maxSize = 16 * 1024 * 1024;
const maxCompressedSize = maxSize + 16384;
const keep = 7;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const requiredTables = ['gifts', 'links', 'rk_test'];

function inspect(path) {
  const db = new DatabaseSync(path, {readOnly: true});
  try {
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') {
      throw new Error('SQLite integrity check failed');
    }
    const names = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
    if (requiredTables.some(name => !names.has(name))) throw new Error('POSLANIE tables are missing');
    return requiredTables.map(name => db.prepare('SELECT count(*) AS total FROM ' + name).get().total);
  } finally {
    db.close();
  }
}

async function list(client, bucket) {
  const keys = [];
  let next;
  do {
    const page = await send(client, new ListObjectsV2Command({Bucket: bucket, Prefix: prefix, ContinuationToken: next}));
    for (const {Key} of page.Contents ?? []) {
      if (Key?.startsWith(prefix) && filename.test(Key.slice(prefix.length))) keys.push(Key);
    }
    next = page.NextContinuationToken;
  } while (next);
  return keys.sort().reverse();
}

function send(client, command) {
  return client.send(command, {abortSignal: AbortSignal.timeout(30000)});
}

async function restore(client, bucket, key, path) {
  const object = await send(client, new GetObjectCommand({Bucket: bucket, Key: key}));
  const digest = object.Metadata?.sha256;
  if (!/^[a-f0-9]{64}$/.test(digest ?? '') || !object.Body || object.ContentLength > maxCompressedSize) {
    object.Body?.destroy();
    throw new Error('Invalid backup object');
  }
  const parts = [];
  let total = 0;
  for await (const part of object.Body) {
    total += part.length;
    if (total > maxCompressedSize) throw new Error('Backup object exceeds size limit');
    parts.push(part);
  }
  const raw = gunzipSync(Buffer.concat(parts, total), {maxOutputLength: maxSize});
  if (sha256(raw) !== digest) throw new Error('Backup checksum mismatch');
  await writeFile(path, raw, {mode: 0o600, flag: 'wx'});
  return inspect(path);
}

async function main() {
  const mode = process.argv[2] ?? 'backup';
  if (!['backup', 'verify-latest'].includes(mode) || process.argv.length > 3) {
    throw new Error('Expected backup or verify-latest');
  }
  const config = configuration();
  const client = new S3Client({
    endpoint: config.endpoint, region: config.region, credentials: config.credentials,
    forcePathStyle: true, requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED', maxAttempts: 2,
    requestHandler: {connectionTimeout: 5000, requestTimeout: 30000},
  });
  const path = await mkdtemp(join(tmpdir(), 'poslanie-sqlite-'));
  try {
    if (mode === 'verify-latest') {
      const [key] = await list(client, config.bucket);
      if (!key) throw new Error('No SQLite backups in S3');
      await restore(client, config.bucket, key, join(path, 'restored.sqlite'));
      console.log('SQLite backup restored and checked:', key.slice(prefix.length));
      return;
    }

    const privacy = timewebS3(config);
    try {
      await privacy.check();
    } finally {
      privacy.destroy();
    }
    const file = await stat(config.database);
    if (!file.isFile() || file.size > maxSize) throw new Error('SQLite source exceeds backup limit or is missing');
    const snapshot = join(path, 'snapshot.sqlite');
    const db = new DatabaseSync(config.database, {readOnly: true});
    try {
      await backup(db, snapshot);
    } finally {
      db.close();
    }
    await chmod(snapshot, 0o600);
    const expected = inspect(snapshot);
    if ((await stat(snapshot)).size > maxSize) throw new Error('SQLite snapshot exceeds backup limit');
    const raw = await readFile(snapshot);
    const key = prefix + new Date().toISOString().slice(0, 10) + '.sqlite.gz';
    const body = gzipSync(raw);
    await send(client, new PutObjectCommand({
      Bucket: config.bucket, Key: key, Body: body, ContentType: 'application/gzip',
      CacheControl: 'private, no-store', Metadata: {sha256: sha256(raw)},
    }));
    const actual = await restore(client, config.bucket, key, join(path, 'restored.sqlite'));
    if (expected.some((value, index) => value !== actual[index])) throw new Error('SQLite restore row counts differ');
    const stale = (await list(client, config.bucket)).slice(keep);
    for (let start = 0; start < stale.length; start += 1000) {
      const Objects = stale.slice(start, start + 1000).map(Key => ({Key}));
      const result = await send(client, new DeleteObjectsCommand({
        Bucket: config.bucket, Delete: {Objects, Quiet: true},
      }));
      if (result.Errors?.length) throw new Error('Old backup removal failed');
    }
    console.log('SQLite backup uploaded and restored:', key.slice(prefix.length), body.length + ' bytes');
  } finally {
    client.destroy();
    await rm(path, {recursive: true, force: true});
  }
}

main().catch(error => {
  console.error('SQLite backup failed:', error.message);
  process.exitCode = 1;
});

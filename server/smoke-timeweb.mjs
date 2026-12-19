import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {configuration} from './config.mjs';
import {assetKey,timewebS3} from './s3.mjs';

const config=configuration();
const storage=timewebS3(config);
const id=randomUUID();
const key=assetKey(id,'test-swatch');
const sample=await sharp({create:{width:24,height:16,channels:3,background:'#bf7654'}}).webp().toBuffer();
let failed=false;
try {
  await storage.check();
  await storage.put(key,sample,'image/webp');
  assert.deepEqual(await storage.data(key),sample);
  const anonymous=await fetch(config.endpoint+'/'+config.bucket+'/'+key,{signal:AbortSignal.timeout(10000),redirect:'error'});
  assert.ok([403,404].includes(anonymous.status),'The test object is accessible without authentication.');
  await anonymous.body?.cancel();
  const url=await storage.signed(key,15);
  const signed=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error'});
  assert.equal(signed.status,200);
  assert.deepEqual(Buffer.from(await signed.arrayBuffer()),sample);
  await storage.removeGift(id);
  const deleted=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error'});
  assert.ok([403,404].includes(deleted.status),'The test object is still readable after deletion.');
  await deleted.body?.cancel();
  console.info('PASS: Timeweb writes, private access, temporary signed GET and deletion of a generated test image.');
} catch {
  failed=true;
  console.error('Timeweb smoke failed. Check POSLANIE bucket permissions, privacy, versioning and provider connectivity.');
} finally {
  try {await storage.removeGift(id);}
  catch {failed=true;console.error('Automatic cleanup failed for the synthetic test prefix '+id+'.');}
  storage.destroy();
}
if(failed)process.exitCode=1;

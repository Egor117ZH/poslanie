import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,sep,extname} from 'node:path';
import sharp from 'sharp';
import {unzipSync,strFromU8} from 'fflate';
import {createApi} from './api.mjs';
import {openIndex} from './index-store.mjs';
import {ROOT,timewebS3} from './s3.mjs';
import {newScene,sampleDraft} from '../site/scenarios.mjs';
import {DAY,HOUR} from './config.mjs';

const silentWav=Buffer.alloc(44+8000*8,128);
Buffer.from('UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==','base64').copy(silentWav);
silentWav.writeUInt32LE(silentWav.length-8,4);
silentWav.writeUInt32LE(silentWav.length-44,40);

async function listen(server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return 'http://127.0.0.1:'+server.address().port;
}

function fakeBucket() {
  const values=new Map();
  let temporaryError=false;
  let sawSignedGet=false;
  let publicAcl=false;
  function xml(res,body,status=200) {res.writeHead(status,{'Content-Type':'application/xml'});res.end(body);}
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://fixture.invalid');
    const key=decodeURIComponent(url.pathname.replace(/^\/poslanie-gifts\/?/,''));
    const signed=url.searchParams.has('X-Amz-Signature');
    if(!req.headers.authorization&&!signed) {xml(res,'<Error><Code>AccessDenied</Code></Error>',403);return;}
    if(url.searchParams.has('versioning')) {xml(res,'<VersioningConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"/>');return;}
    if(url.searchParams.has('policy')) {xml(res,'<Error><Code>NoSuchBucketPolicy</Code></Error>',404);return;}
    if(url.searchParams.has('acl')) {xml(res,publicAcl?
      '<AccessControlPolicy><AccessControlList><Grant><Grantee><URI>http://acs.amazonaws.com/groups/global/AllUsers</URI></Grantee><Permission>READ</Permission></Grant></AccessControlList></AccessControlPolicy>':
      '<AccessControlPolicy><AccessControlList/></AccessControlPolicy>');return;}
    if(url.searchParams.has('list-type')) {
      const prefix=url.searchParams.get('prefix')||'';
      const objects=[...values.keys()].filter(k=>k.startsWith(prefix)).map(k=>'<Contents><Key>'+k+'</Key></Contents>').join('');
      xml(res,'<ListBucketResult><IsTruncated>false</IsTruncated>'+objects+'</ListBucketResult>');return;
    }
    if(req.method==='POST'&&url.searchParams.has('delete')) {
      const parts=[];
      for await(const part of req)parts.push(part);
      const keys=[...Buffer.concat(parts).toString('utf8').matchAll(/<Key>([^<]+)<\/Key>/g)].map(match=>match[1]);
      if(temporaryError) {
        temporaryError=false;xml(res,'<DeleteResult><Error><Key>'+keys[0]+'</Key><Code>AccessDenied</Code></Error></DeleteResult>');return;
      }
      for(const remove of keys)values.delete(remove);
      xml(res,'<DeleteResult/>');return;
    }
    if(req.method==='PUT') {
      const parts=[];
      for await(const part of req)parts.push(part);
      values.set(key,{bytes:Buffer.concat(parts),type:req.headers['content-type']});
      res.writeHead(200,{ETag:'"dummy"'});res.end();return;
    }
    if(req.method==='GET') {
      const item=values.get(key);
      if(!item) {xml(res,'<Error><Code>NoSuchKey</Code></Error>',404);return;}
      if(signed)sawSignedGet=true;
      const range=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range||'');
      const bytes=range?item.bytes.subarray(Number(range[1]),Number(range[2])+1):item.bytes;
      const headers={'Content-Type':item.type,'Content-Length':bytes.length};
      if(range)headers['Content-Range']='bytes '+range[1]+'-'+range[2]+'/'+item.bytes.length;
      res.writeHead(range?206:200,headers);res.end(bytes);return;
    }
    res.writeHead(405);res.end();
  });
  return {server,values,hasSignedGet:()=>sawSignedGet,failNextDelete:()=>{temporaryError=true;},publicBucket:()=>{publicAcl=true;}};
}

function giftUpload({now,locked=false,download=false,testOnly=true,photoBytes,musicBytes,retentionDays=3,linkHours=3}) {
  const draft=sampleDraft('love-film');
  draft.title='История для теста';
  draft.recipient='Вымышленный персонаж';
  if(photoBytes)draft.scenes[0].props.photo='test-photo';
  if(musicBytes)draft.musicAssetId='test-audio';
  if(locked)draft.scenes.splice(1,0,newScene('countdown',{props:{
    localTime:new Date(now+HOUR).toISOString().slice(0,16),timeZone:'UTC',text:'Это тестовый отсчёт',
  }}));
  const form=new FormData();
  form.set('document',JSON.stringify({draft,retentionDays,linkHours,testOnly,downloads:download}));
  if(photoBytes)form.set('asset:test-photo',new Blob([photoBytes],{type:'image/jpeg'}),'synthetic.jpg');
  if(musicBytes)form.set('asset:test-audio',new Blob([musicBytes],{type:'audio/wav'}),'synthetic.wav');
  return form;
}

async function verifyOffline(bytes) {
  if(process.env.POSLANIE_BROWSER_TEST!=='1')return;
  const {chromium}=createRequire(import.meta.url)('playwright');
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
  try {
    const page=await browser.newPage({viewport:{width:360,height:800}});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.context().setOffline(true);
    await page.setContent(bytes.toString('utf8'));
    await page.getByRole('heading',{name:'История для теста'}).waitFor();
    assert.ok(await page.locator('audio').evaluate(audio=>audio.paused&&audio.src.startsWith('data:audio/wav')));
    await page.getByRole('button',{name:'Включить музыку',exact:true}).click();
    await page.getByRole('button',{name:'Пауза музыки',exact:true}).waitFor();
    assert.equal(await page.locator('audio').evaluate(audio=>audio.paused),false);
    await page.locator('.story-visual img').first().evaluate(img=>img.decode());
    assert.equal(await page.locator('.story-visual img').first().evaluate(img=>getComputedStyle(img).animationName),'story-screen-focus');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await page.locator('.story-visual img').first().evaluate(img=>getComputedStyle(img).animationName),'none');
    await page.getByRole('button',{name:'Начать историю',exact:true}).click();
    await page.getByRole('heading',{name:'Первый кадр'}).waitFor();
    await page.getByRole('button',{name:'Пауза музыки',exact:true}).click();
    await page.getByRole('button',{name:'Включить музыку',exact:true}).waitFor();
    await page.getByRole('button',{name:'Далее →',exact:true}).click();
    await page.getByRole('button',{name:'Следующая сцена →',exact:true}).click();
    await page.getByRole('heading',{name:'Главное',exact:true}).waitFor();
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
}

async function verifyBrowserUI(api,config,fake) {
  if(process.env.POSLANIE_BROWSER_TEST!=='1')return;
  const {chromium}=createRequire(import.meta.url)('playwright');
  const root=fileURLToPath(new URL('../site',import.meta.url));
  const types={'.html':'text/html; charset=utf-8','.css':'text/css','.mjs':'text/javascript','.webp':'image/webp','.svg':'image/svg+xml'};
  const route=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://fixture.invalid').pathname;
    if(path.startsWith('/api/storage/')) {api.server.emit('request',req,res);return;}
    const file=resolve(root,'.'+(path==='/'?'/index.html':path));
    try {
      if(!file.startsWith(root+sep))throw new Error('Invalid test path');
      res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'});
      res.end(await readFile(file));
    } catch {if(!res.headersSent)res.writeHead(404);res.end();}
  });
  const priorOrigin=config.origin;
  const base=await listen(route);
  config.origin=base;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
  try {
    const author=await browser.newPage({viewport:{width:375,height:800}});
    const receiver=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    for(const page of [author,receiver])page.on('pageerror',error=>errors.push(error.message));
    await author.goto(base);
    await author.getByRole('button',{name:'Быстрая открытка',exact:true}).click();
    await author.locator('[data-select="winter"]').click();
    await author.locator('#recipient').fill('Вымышленный тестовый персонаж');
    await author.locator('#message').fill('Яркого синтетического теста!');
    await author.locator('#photos').setInputFiles('site/assets/art/quick-winter.webp');
    await author.getByRole('button',{name:'Предпросмотр'}).click();
    await author.getByText('Опубликовать тестовый подарок',{exact:true}).click();
    const storageDays=author.getByLabel('Срок хранения',{exact:true});
    const publishLinkDays=author.getByLabel('Срок действия ссылки',{exact:true});
    assert.equal(await storageDays.inputValue(),'30');
    assert.equal(await publishLinkDays.inputValue(),'30');
    await storageDays.selectOption('14');
    assert.equal(await publishLinkDays.locator('option').count(),14);
    await publishLinkDays.selectOption('7');
    await author.getByLabel('Код пилота').fill(config.pilotToken);
    await author.getByLabel('Все данные в подарке вымышленные').check();
    await author.getByRole('button',{name:'Сохранить подарок в хранилище'}).click();
    await author.getByText('Тестовый подарок опубликован.',{exact:true}).waitFor();
    const publicLink=await author.getByLabel('Ссылка получателя',{exact:true}).inputValue();
    const owner=await author.getByLabel('Личная ссылка управления',{exact:true}).inputValue();
    await receiver.goto(publicLink);
    await receiver.getByRole('button',{name:'Открыть подарок',exact:true}).click();
    await receiver.getByRole('heading',{name:'Фотографии',exact:true}).waitFor();
    await receiver.locator('.story-visual img').evaluate(image=>image.decode());
    await receiver.getByRole('button',{name:'Следующая сцена →',exact:true}).click();
    await receiver.getByText('Яркого синтетического теста!',{exact:true}).waitFor();
    await author.goto(owner);
    await author.getByRole('heading',{name:'Хранение',exact:true}).waitFor();
    await author.getByRole('combobox',{name:'Срок хранения',exact:true}).selectOption('10');
    await author.getByRole('button',{name:'Сохранить настройки',exact:true}).click();
    await author.getByText('Настройки сохранены.',{exact:true}).waitFor();
    const linkDays=author.getByLabel('Новый срок ссылки',{exact:true});
    assert.equal(await linkDays.locator('option').count(),10);
    await linkDays.selectOption('4');
    await author.getByRole('button',{name:'Сохранить срок ссылки',exact:true}).click();
    await author.getByText('Срок ссылки изменён. Получатель может открыть подарок по той же ссылке.',{exact:true}).waitFor();
    assert.equal(await author.locator('#publication').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    await receiver.reload();
    await receiver.getByRole('button',{name:'Открыть подарок',exact:true}).waitFor();
    await author.getByRole('button',{name:'Отозвать ссылку',exact:true}).click();
    await author.getByText('Ссылка отозвана.',{exact:true}).waitFor();
    await receiver.reload();
    await receiver.getByRole('heading',{name:'Ссылка больше не действует',exact:true}).waitFor();
    await author.getByRole('button',{name:'Создать новую ссылку',exact:true}).click();
    await author.getByText('Новая ссылка создана.',{exact:true}).waitFor();
    const renewed=await author.locator('#publication').getByLabel('Ссылка получателя',{exact:true}).inputValue();
    assert.notEqual(renewed,publicLink);
    await receiver.goto(renewed);
    await receiver.getByRole('button',{name:'Открыть подарок',exact:true}).waitFor();
    author.on('dialog',dialog=>dialog.accept());
    await author.getByRole('button',{name:'Удалить подарок',exact:true}).click();
    await author.getByText('Подарок удалён.',{exact:true}).waitFor();
    assert.equal(fake.values.size,0);
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    route.closeAllConnections();
    await new Promise(resolve=>route.close(resolve));
    config.origin=priorOrigin;
  }
}

test('pilot uploads and compresses a gift, gates media and exports, revokes links and deletes all S3 objects',async()=>{
  const fake=fakeBucket();
  const endpoint=await listen(fake.server);
  const credentials={accessKeyId:'fake-access-id',secretAccessKey:'fake-test-only-key'};
  const storage=timewebS3({endpoint,credentials,bucket:'poslanie-gifts',region:'ru-1'});
  const index=openIndex(':memory:');
  const origin='https://poslanie.store';
  const config={
    origin,pilotToken:randomBytes(32).toString('hex'),mediaSecret:randomBytes(32).toString('hex'),
    font:process.platform==='win32'?'C:/Windows/Fonts/arial.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  };
  let now=Date.parse('2026-12-20T09:00:00.000Z');
  const api=createApi({config,index,storage,clock:()=>now,log:{warn(){},error(){}}});
  const base=await listen(api.server);
  const req=(path,token='',data,originHeader=origin)=>fetch(base+'/api/storage'+path,{
    method:data===undefined?'GET':'POST',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(originHeader?{Origin:originHeader}:{}),...(data instanceof FormData||data===undefined?{}:{'Content-Type':'application/json'})},
    body:data===undefined?undefined:data instanceof FormData?data:JSON.stringify(data),
  });
  try {
    await storage.check();
    const photo=await sharp({create:{width:1900,height:1200,channels:3,background:'#bf7654'}}).jpeg().toBuffer();
    let r=await req('/gifts','bad-code',giftUpload({now}));
    assert.equal(r.status,401);
    r=await req('/gifts',config.pilotToken,giftUpload({now,testOnly:false}));
    assert.equal(r.status,422);
    r=await req('/gifts',config.pilotToken,giftUpload({now}),'https://other.invalid');
    assert.equal(r.status,403);
    r=await req('/gifts',config.pilotToken,giftUpload({now,photoBytes:Buffer.from('invalid photo')}));
    assert.equal(r.status,422);
    assert.equal(fake.values.size,0);

    r=await req('/gifts',config.pilotToken,giftUpload({now,locked:true,photoBytes:photo,musicBytes:silentWav}));
    assert.equal(r.status,201,await r.clone().text());
    const created=await r.json();
    assert.equal(fake.values.size,3);
    const raw=[...fake.values].find(([name])=>name.endsWith('/test-photo'))[1];
    const meta=await sharp(raw.bytes).metadata();
    assert.equal(meta.format,'webp');
    assert.equal(meta.width,1600);
    assert.equal(meta.exif,undefined);
    assert.equal(raw.type,'image/webp');
    assert.notEqual(created.owner,created.link);

    r=await req('/view',created.link);
    assert.deepEqual(await r.json(),{status:'locked',opensAt:new Date(now+HOUR).toISOString()});
    assert.equal((await req('/download/html',created.link)).status,425);
    assert.equal((await req('/download/html?owner=1',created.owner)).status,425);
    assert.equal((await req('/manage',created.link)).status,404);
    assert.equal((await req('/manage/link',created.owner,{linkHours:1})).status,422);
    r=await req('/manage',created.owner);
    assert.equal((await r.json()).downloads,false);
    assert.equal(fake.hasSignedGet(),false);
    now+=HOUR;

    r=await req('/view',created.link);
    const open=await r.json();
    assert.equal(open.status,'open');
    assert.equal(open.draft.recipient,'Вымышленный персонаж');
    assert.equal(open.downloads,false);
    assert.ok(open.assets['test-photo'].startsWith('/api/storage/media?ticket='));
    assert.ok(!JSON.stringify(open).includes(credentials.accessKeyId));
    r=await fetch(base+open.assets['test-photo']);
    assert.equal(r.status,200);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),raw.bytes);
    assert.equal(fake.hasSignedGet(),true);
    r=await fetch(base+open.assets['test-audio'],{headers:{Range:'bytes=0-5'}});
    assert.equal(r.status,206);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),silentWav.subarray(0,6));
    assert.equal((await req('/download/zip',created.link)).status,403);

    r=await req('/manage/settings',created.owner,{downloads:true,retentionDays:2});
    assert.equal(r.status,200);
    const portable=await req('/download/html',created.link);
    assert.equal(portable.status,200,await portable.clone().text().then(text=>text.slice(0,150)));
    const markup=Buffer.from(await portable.arrayBuffer());
    assert.match(markup.toString(),/data:image\/webp;base64/);
    assert.match(markup.toString(),/data:audio\/wav;base64/);
    await verifyOffline(markup);
    r=await req('/download/zip',created.link);
    assert.equal(r.status,200);
    const zip=unzipSync(new Uint8Array(await r.arrayBuffer()));
    assert.ok(zip['media/test-photo.webp']&&zip['media/test-audio.wav']);
    assert.ok(strFromU8(zip['poslanie.html']).includes('Автономная копия'));
    r=await req('/download/pdf?owner=1',created.owner);
    assert.equal(r.status,200);
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0,4).toString(),'%PDF');
    r=await req('/download/media',created.link);
    assert.equal(r.status,200);
    const archive=unzipSync(new Uint8Array(await r.arrayBuffer()));
    assert.deepEqual(Object.keys(archive).sort(),['media/test-audio.wav','media/test-photo.webp']);

    r=await req('/manage/revoke',created.owner,{});
    assert.equal(r.status,200);
    assert.equal((await req('/view',created.link)).status,410);
    assert.equal((await fetch(base+open.assets['test-photo'])).status,410);
    r=await req('/manage/rotate',created.owner,{linkHours:1});
    const newLink=(await r.json()).link;
    assert.equal((await req('/view',newLink)).status,200);
    now+=HOUR+1;
    assert.equal((await req('/view',newLink)).status,410);
    assert.equal(fake.values.size,3);
    now+=2*DAY;
    await api.sweep();
    assert.equal(fake.values.size,0);
    assert.equal((await req('/view',newLink)).status,410);

    const other=await (await req('/gifts',config.pilotToken,giftUpload({now}))).json();
    fake.failNextDelete();
    r=await req('/manage/delete',other.owner,{});
    assert.equal(r.status,202);
    assert.equal((await req('/view',other.link)).status,410);
    assert.equal(fake.values.size,1);
    await api.sweep();
    assert.equal(fake.values.size,0);
    assert.equal((await(await req('/manage',other.owner)).json()).state,'removed');
    r=await req('/gifts',config.pilotToken,giftUpload({now,retentionDays:30,linkHours:721}));
    assert.equal(r.status,422);
    assert.equal((await r.json()).code,'link_ttl');
    r=await req('/gifts',config.pilotToken,giftUpload({now,retentionDays:30,linkHours:720}));
    assert.equal(r.status,201);
    const longGift=await r.json();
    assert.equal(Date.parse(longGift.storageExpiresAt),now+30*DAY);
    assert.equal(longGift.linkExpiresAt,longGift.storageExpiresAt);
    now+=DAY;
    r=await req('/manage/link',longGift.owner,{linkHours:721});
    assert.equal(r.status,422);
    r=await req('/manage/link',longGift.owner,{linkHours:24});
    assert.equal(r.status,200);
    const updated=await r.json();
    assert.equal(updated.link,null);
    assert.equal(Date.parse(updated.linkExpiresAt),now+DAY);
    assert.equal((await req('/view',longGift.link)).status,200);
    now+=DAY;
    assert.equal((await req('/view',longGift.link)).status,410);
    assert.equal((await req('/manage/link',longGift.owner,{linkHours:720})).status,410);
    r=await req('/manage/rotate',longGift.owner,{linkHours:720});
    assert.equal(r.status,200);
    const replaced=await r.json();
    assert.equal(replaced.linkExpiresAt,longGift.storageExpiresAt);
    r=await req('/manage/settings',longGift.owner,{retentionDays:5,downloads:false});
    const shortened=await r.json();
    assert.equal(Date.parse(shortened.storageExpiresAt),now+3*DAY);
    assert.equal(shortened.linkExpiresAt,shortened.storageExpiresAt);
    now+=3*DAY;
    await api.sweep();
    assert.equal((await req('/view',replaced.link)).status,410);
    assert.equal(fake.values.size,0);
    assert.ok([...fake.values.keys()].every(key=>key.startsWith(ROOT)));
    await verifyBrowserUI(api,config,fake);
    fake.publicBucket();
    await assert.rejects(storage.check(),/private/);
  } finally {
    api.server.closeAllConnections();
    fake.server.closeAllConnections();
    await Promise.all([new Promise(resolve=>api.server.close(resolve)),new Promise(resolve=>fake.server.close(resolve))]);
    index.close();storage.destroy();
  }
});

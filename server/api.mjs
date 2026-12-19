import {createServer} from 'node:http';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {ApiError,LIMITS,DAY} from './config.mjs';
import {digest,equal,expired,life,missing,validId,validToken} from './index-store.mjs';
import {assetKey,documentKey} from './s3.mjs';
import {cleanGift,media,readJson,readUpload} from './content.mjs';
import {formats,makeExport} from './exports.mjs';

const API='/api/storage';
const iso=value=>value===null?null:new Date(value).toISOString();
const needsOpen=(gift,now)=>gift.opens!==null && gift.opens>now;
const hold=()=>new ApiError(425,'locked','Подарок пока закрыт.');
const wait=()=>new ApiError(429,'busy','Сервис обрабатывает другой подарок. Повтори попытку чуть позже.');

function json(response,status,value) {
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  response.end(JSON.stringify(value));
}

function bearer(request) {
  const match=/^Bearer ([A-Za-z0-9_-]{1,128})$/.exec(request.headers.authorization||'');
  return match?.[1]||'';
}

function ownerState(row,linkInfo,now) {
  return {
    active:row.state==='ready'&&row.expires>now, state:row.state,
    createdAt:iso(row.created),storageExpiresAt:iso(row.expires),opensAt:iso(row.opens),
    linkExpiresAt:linkInfo?.expires>now?iso(linkInfo.expires):null,
    retentionDays:Math.round((row.expires-row.created)/DAY),downloads:Boolean(row.downloads),
  };
}

export function createApi({config,index,storage,clock=Date.now,log=console}) {
  const removing=new Map();
  let activeHeavy=false,activeMedia=0,sweeping=false;

  function clean(id) {
    if(!removing.has(id))removing.set(id,(async()=>{
      await storage.removeGift(id);
      index.removed(id,clock());
    })().finally(()=>removing.delete(id)));
    return removing.get(id);
  }

  async function sweep() {
    if(sweeping)return;
    sweeping=true;
    try {
      for(const id of index.beginCleanup(clock())) {
        try {await clean(id);}
        catch {log.warn('A gift could not be removed from S3. Cleanup will retry.');}
      }
      index.trim(clock());
    } finally {sweeping=false;}
  }

  async function heavy(run) {
    if(activeHeavy)throw wait();
    activeHeavy=true;
    try {return await run();}finally{activeHeavy=false;}
  }

  function assertOrigin(request) {
    if(request.headers.origin && request.headers.origin!==config.origin)throw new ApiError(403,'origin','Недопустимый источник запроса.');
  }

  function view(token) {
    if(!validToken(token))throw missing();
    return index.viewer(digest(token),clock());
  }

  async function giftDocument(id) {
    const bytes=await storage.data(documentKey(id),LIMITS.document);
    return JSON.parse(bytes.toString('utf8'));
  }

  function sign(value) {
    return createHmac('sha256',config.mediaSecret).update(value).digest('base64url');
  }

  function ticket(hash,id,expiry) {
    const value=hash+'.'+id+'.'+expiry;
    return value+'.'+sign(value);
  }

  function readTicket(value) {
    const [hash,id,expires,mac,extra]=(value||'').split('.');
    if(extra!==undefined||!/^[a-f0-9]{64}$/.test(hash)||!validId(id)||!/^\d{10,15}$/.test(expires)||!validToken(mac))throw missing();
    const expiration=Number(expires);
    if(!equal(mac,sign(hash+'.'+id+'.'+expires)))throw missing();
    if(expiration<=clock())throw expired();
    const gift=index.viewer(hash,clock());
    if(needsOpen(gift,clock()))throw hold();
    return {gift,id,hash};
  }

  async function publish(request,response,token) {
    assertOrigin(request);
    if(!equal(token,config.pilotToken))throw new ApiError(401,'pilot','Неверный код пилота.');
    await heavy(async()=>{
      const {payload,files}=await readUpload(request);
      const now=clock();
      const {until,linkUntil}=life(payload,now);
      const {draft,opens}=cleanGift(payload.draft,now,until);
      if(opens!==null&&opens>=linkUntil)throw new ApiError(422,'link_before_open','Ссылка должна действовать после открытия подарка.');
      const assets=await media(draft,files);
      const {id,owner}=index.reserve({until,opens,downloads:payload.downloads,now});
      try {
        for(const asset of assets)await storage.put(assetKey(id,asset.id),asset.bytes,asset.type);
        const document={version:1,draft,assets:assets.map(({id,type})=>({id,type}))};
        const bytes=Buffer.from(JSON.stringify(document));
        if(bytes.length>LIMITS.document)throw new ApiError(413,'limit','Слишком большой сценарий.');
        await storage.put(documentKey(id),bytes,'application/json');
        const link=index.publish(id,linkUntil);
        json(response,201,{owner,link,storageExpiresAt:iso(until),linkExpiresAt:iso(linkUntil)});
      } catch(error) {
        index.tombstone(id);
        try {await clean(id);}catch {log.warn('Incomplete upload will be removed by cleanup.');}
        throw error;
      }
    });
  }

  async function serveView(response,token) {
    const gift=view(token);
    const now=clock();
    if(needsOpen(gift,now)) {
      json(response,200,{status:'locked',opensAt:iso(gift.opens)});
      return;
    }
    const document=await giftDocument(gift.id);
    const current=view(token);
    const hash=digest(token);
    const expires=Math.min(current.link_expires,current.expires);
    const assets=Object.fromEntries(document.assets.map(asset=>[
      asset.id,API+'/media?ticket='+encodeURIComponent(ticket(hash,asset.id,expires)),
    ]));
    json(response,200,{status:'open',draft:document.draft,assets,downloads:Boolean(current.downloads)});
  }

  async function serveMedia(request,response,url) {
    const {gift,id,hash}=readTicket(url.searchParams.get('ticket'));
    if(activeMedia>=6)throw wait();
    activeMedia++;
    const abort=new AbortController();
    const close=()=>abort.abort();
    response.once('close',close);
    try {
      const document=await giftDocument(gift.id);
      if(!document.assets.some(asset=>asset.id===id))throw missing();
      const asset=document.assets.find(asset=>asset.id===id);
      const signed=await storage.signed(assetKey(gift.id,id),60);
      const range=request.headers.range;
      if(range && !/^bytes=(?:\d{0,12}-\d{1,12}|\d{1,12}-)$/.test(range))throw new ApiError(416,'range','Некорректный диапазон.');
      const upstream=await fetch(signed,{
        headers:range?{range}:{},signal:AbortSignal.any([abort.signal,AbortSignal.timeout(30000)]),redirect:'error',
      });
      if(![200,206,416].includes(upstream.status)) {
        await upstream.body?.cancel();
        throw new Error('Stored media request failed');
      }
      try {index.viewer(hash,clock());}
      catch(error){await upstream.body?.cancel();throw error;}
      const headers={'Content-Type':asset.type,'Accept-Ranges':'bytes','Content-Disposition':'inline'};
      for(const name of ['Content-Length','Content-Range']) {
        const value=upstream.headers.get(name);
        if(value)headers[name]=value;
      }
      response.writeHead(upstream.status,headers);
      if(upstream.body)await pipeline(Readable.fromWeb(upstream.body),response);
      else response.end();
    } finally {
      activeMedia--;
      response.off('close',close);
    }
  }

  function authorizedExport(token,owner) {
    const gift=owner?index.owner(token):view(token);
    if(gift.state!=='ready'||gift.expires<=clock())throw expired();
    if(needsOpen(gift,clock()))throw hold();
    if(!owner&&!gift.downloads)throw new ApiError(403,'downloads','Автор отключил скачивание.');
    return gift;
  }

  async function download(response,token,format,owner) {
    if(!Object.hasOwn(formats,format))throw missing();
    const gift=authorizedExport(token,owner);
    await heavy(async()=>{
      const document=await giftDocument(gift.id);
      const bytes=await makeExport(format,gift.id,document,storage,config.font);
      authorizedExport(token,owner);
      const {type,name}=formats[format];
      response.writeHead(200,{'Content-Type':type,'Content-Disposition':'attachment; filename="'+name+'"','Content-Length':bytes.length});
      response.end(bytes);
    });
  }

  async function operate(request,response,token,action) {
    assertOrigin(request);
    const input=['rotate','settings'].includes(action)?await readJson(request):{};
    const now=clock();
    if(action==='rotate') {
      const gift=index.owner(token);
      const {linkUntil}=life(input,now,gift.expires);
      if(gift.opens!==null&&gift.opens>=linkUntil)throw new ApiError(422,'link_before_open','Ссылка должна действовать после открытия подарка.');
    }
    const row=index.manage(token,action,input,now);
    if(action==='delete'&&row.state==='deleting') {
      try {await clean(row.id);json(response,200,{state:'removed'});}
      catch {json(response,202,{state:'deleting'});}
      return;
    }
    json(response,200,{...ownerState(row,index.linkInfo(row.id),now),link:row.link??null});
  }

  const server=createServer(async(request,response)=>{
    response.setHeader('Cache-Control','private, no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Referrer-Policy','no-referrer');
    response.setHeader('X-Robots-Tag','noindex, nofollow');
    try {
      const url=new URL(request.url,config.origin);
      const path=url.pathname;
      const method=request.method;
      const token=bearer(request);
      if(method==='GET'&&path===API+'/status')json(response,200,{pilot:true,maxRetentionDays:LIMITS.retentionDays,maxLinkHours:LIMITS.linkHours});
      else if(method==='POST'&&path===API+'/gifts')await publish(request,response,token);
      else if(method==='GET'&&path===API+'/view')await serveView(response,token);
      else if(method==='GET'&&path===API+'/media')await serveMedia(request,response,url);
      else if(method==='GET'&&path===API+'/manage'){
        const gift=index.owner(token);
        json(response,200,ownerState(gift,index.linkInfo(gift.id),clock()));
      } else if(method==='POST'&&[API+'/manage/rotate',API+'/manage/revoke',API+'/manage/settings',API+'/manage/delete'].includes(path))
        await operate(request,response,token,path.split('/').at(-1));
      else if(method==='GET'&&path.startsWith(API+'/download/'))await download(response,token,path.slice((API+'/download/').length),url.searchParams.get('owner')==='1');
      else throw missing();
    } catch(error) {
      if(response.headersSent) {response.destroy();return;}
      if(error instanceof ApiError) {
        if(error.status===413)response.setHeader('Connection','close');
        json(response,error.status,{code:error.code,message:error.message});
      } else {
        log.error('A storage operation failed.');
        json(response,503,{code:'storage',message:'Хранилище временно недоступно.'});
      }
    }
  });
  server.headersTimeout=12000;
  server.requestTimeout=55000;
  server.keepAliveTimeout=5000;
  server.maxConnections=36;
  return {server,sweep};
}

import sharp from 'sharp';
import {ApiError,LIMITS,DAY} from './config.mjs';
import {validId} from './index-store.mjs';
import {SCENES,THEMES,SCENARIOS,sceneFields,validateDraft,draftAssets,resolveArt,safeLink,toUtc} from '../site/scenarios.mjs';

sharp.cache(false);
sharp.concurrency(1);
const invalid=(message='Некорректное содержимое подарка.')=>new ApiError(422,'invalid_gift',message);
const oversized=()=>new ApiError(413,'limit','Превышен технический лимит загрузки.');
const text=(value,max=100)=>typeof value==='string'?value.trim().slice(0,max):'';
const own=(o,key)=>Boolean(o && typeof o==='object' && !Array.isArray(o) && Object.hasOwn(o,key));

export async function body(request,max) {
  const size=Number(request.headers['content-length']||0);
  if(!Number.isSafeInteger(size)||size>max||size<0) throw oversized();
  const parts=[];
  let total=0;
  for await (const part of request.iterator({destroyOnReturn:false})) {
    total+=part.length;
    if(total>max) throw oversized();
    parts.push(part);
  }
  return Buffer.concat(parts,total);
}

export async function readJson(request) {
  if(!/^application\/json\b/i.test(request.headers['content-type']||'')) throw new ApiError(415,'format','Ожидается JSON.');
  let value;
  const bytes=await body(request,LIMITS.document);
  try {value=JSON.parse(bytes.toString('utf8'));}catch {throw invalid();}
  if(!value||typeof value!=='object'||Array.isArray(value))throw invalid();
  return value;
}

function sanitizeFields(definitions,source) {
  if(!source || typeof source!=='object'||Array.isArray(source))throw invalid();
  const result={};
  if(own(source,'art')) result.art=resolveArt(source.art);
  for(const field of definitions) {
    if(field.when && !field.when(source))continue;
    const value=own(source,field.key)?source[field.key]:undefined;
    if(field.kind==='list') {
      if(!Array.isArray(value)||value.length<field.min||value.length>field.max)throw invalid('Проверь количество элементов в сцене.');
      result[field.key]=value.map(item=>{
        if(!item||!validId(item.id))throw invalid();
        return {...sanitizeFields(field.fields,item),id:item.id};
      });
    } else if(field.kind==='checkbox') result[field.key]=value===true;
    else if(field.kind==='number') {
      if(value!=null && (!Number.isInteger(value)||value<field.min||value>field.max))throw invalid();
      result[field.key]=value??0;
    } else {
      if(value!=null && typeof value!=='string')throw invalid();
      if(typeof value==='string' && value.length>(field.max||500))throw invalid('Поле сцены слишком длинное.');
      let normalized=text(value,field.max||500);
      if(field.kind==='image' && normalized && !validId(normalized))throw invalid();
      if(field.kind==='url' && normalized) {
        normalized=safeLink(normalized);
        if(!normalized)throw invalid('Ссылка должна использовать HTTP или HTTPS.');
      }
      result[field.key]=field.key==='art'?resolveArt(value):normalized;
    }
  }
  return result;
}

export function cleanGift(input,now,until) {
  if(input?.version!==1||!Array.isArray(input.scenes)||input.scenes.length>12||input.scenes.length<2)throw invalid();
  if(!THEMES.some(([id])=>id===input.theme))throw invalid('Выбери тему подарка.');
  const draft={
    version:1,theme:input.theme,templateId:own(SCENARIOS,input.templateId)?input.templateId:'custom',
    title:text(input.title),recipient:text(input.recipient,80),sender:text(input.sender,80),
    musicAssetId:text(input.musicAssetId,60),motion:input.motion==='quiet'?'quiet':'normal',navigation:input.navigation==='free'?'free':'guided',
    structure:input.structure===true,scenes:[],
  };
  if(Number.isFinite(input.musicVolume))draft.musicVolume=Math.min(1,Math.max(0,input.musicVolume));
  if(draft.musicAssetId && !validId(draft.musicAssetId))throw invalid();
  for(const scene of input.scenes) {
    if(!scene||!validId(scene.id)||!own(SCENES,scene.type))throw invalid();
    if(scene.hidden===true&&scene.optional===true&&!['opening','finale','countdown'].includes(scene.type))continue;
    const props=sanitizeFields(sceneFields(draft,scene),scene.props);
    draft.scenes.push({
      id:scene.id,type:scene.type,title:text(scene.title)||SCENES[scene.type].name,
      button:text(scene.button,45),transition:['slide','none'].includes(scene.transition)?scene.transition:'fade',
      hidden:false,optional:scene.optional===true,props,
    });
  }
  const issues=validateDraft(draft);
  if(issues.length)throw invalid(issues[0].text);
  const gates=draft.scenes.filter(s=>s.type==='countdown');
  if(gates.length && draft.scenes.indexOf(gates[0])>(draft.scenes[0].type==='opening'?1:0))throw invalid('Помести таймер перед основным содержимым подарка.');
  const timeline=gates[0]?.props;
  const iso=timeline?toUtc(timeline.localTime,timeline.timeZone):null;
  if(timeline&&!iso)throw invalid('Укажи однозначное время открытия и часовой пояс.');
  const opens=iso?Date.parse(iso):null;
  if(opens!==null && (opens>=until||opens>now+LIMITS.retentionDays*DAY))throw invalid('Подарок должен храниться до даты открытия.');
  return {draft,opens};
}

export async function readUpload(request) {
  const type=request.headers['content-type']||'';
  if(!/^multipart\/form-data\s*;/i.test(type))throw new ApiError(415,'format','Ожидается загрузка файлов multipart/form-data.');
  const bytes=await body(request,LIMITS.request);
  let form;
  try {form=await new Response(bytes,{headers:{'content-type':type}}).formData();}
  catch {throw invalid('Не удалось прочитать загрузку.');}
  const doc=form.getAll('document');
  if(doc.length!==1||typeof doc[0]!=='string'||Buffer.byteLength(doc[0])>LIMITS.document)throw invalid();
  let payload;
  try {payload=JSON.parse(doc[0]);}catch {throw invalid();}
  if(!payload||typeof payload!=='object'||Array.isArray(payload)||payload.testOnly!==true||typeof payload.downloads!=='boolean')throw invalid('Подтверди, что данные вымышленные.');
  const files=new Map();
  let size=0;
  for(const [key,file] of form) {
    if(key==='document')continue;
    const id=key.startsWith('asset:')?key.slice(6):'';
    if(!validId(id)||typeof file==='string'||files.has(id)||file.size===0)throw invalid();
    size+=file.size;
    if(files.size>=LIMITS.assets||size>LIMITS.total)throw oversized();
    files.set(id,file);
  }
  return {payload,files};
}

const ascii=(buffer,start,len)=>buffer.toString('ascii',start,start+len);

function audioFormat(b) {
  if(b.length<12)return '';
  if(ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WAVE')return 'audio/wav';
  if(ascii(b,0,4)==='OggS')return 'audio/ogg';
  if(ascii(b,0,3)==='ID3'||(b[0]===255&&(b[1]&224)===224&&(b[1]&6)!==0))return 'audio/mpeg';
  return '';
}

export async function media(draft,files) {
  const references=draftAssets(draft);
  if(references.size>LIMITS.assets)throw oversized();
  const assets=[];
  let size=0;
  const imageReferences=draftAssets({...draft,musicAssetId:''});
  if(draft.musicAssetId && imageReferences.has(draft.musicAssetId))throw invalid('Фото и музыка должны быть разными файлами.');
  for(const id of references) {
    const file=files.get(id);
    if(!file)throw invalid('Один из файлов подарка отсутствует.');
    const audio=id===draft.musicAssetId;
    if(file.size>(audio?LIMITS.audio:LIMITS.image))throw oversized();
    const raw=Buffer.from(await file.arrayBuffer());
    let type,bytes;
    if(audio) {
      type=audioFormat(raw);
      if(!type)throw invalid('Подходит MP3, WAV или OGG.');
      bytes=raw;
    } else {
      try {
        const image=sharp(raw,{limitInputPixels:LIMITS.pixels,failOn:'warning'});
        const meta=await image.metadata();
        if(!['jpeg','png','webp'].includes(meta.format)||(meta.pages||1)>1)throw new Error('Unsupported picture');
        bytes=await image.autoOrient().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();
        type='image/webp';
      } catch {throw invalid('Подходит корректное JPG, PNG или WebP до 24 мегапикселей.');}
    }
    size+=bytes.length;
    if(size>LIMITS.total)throw oversized();
    assets.push({id,type,bytes});
  }
  return assets;
}

import {draftAssets, LIMITS} from './scenarios.mjs';

let connection;
function database() {
  if(!connection) connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open('poslanie-story-editor',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('story');
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();connection=null;};resolve(db);};
    request.onerror=()=>reject(request.error);
  }).catch(error=>{connection=null;throw error;});
  return connection;
}

export async function readStory() {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('story','readonly');
    const storage=tx.objectStore('story');
    const assets=new Map();
    const read=storage.get('active');
    let record=null;
    read.onsuccess=()=>{
      record=read.result??null;
      if(!record?.draft || !Array.isArray(record.draft.scenes)) return;
      for(const id of draftAssets(record.draft)) {
        const asset=storage.get('asset:'+id);
        asset.onsuccess=()=>{if(asset.result?.blob instanceof Blob) assets.set(id,asset.result);};
      }
    };
    tx.oncomplete=()=>resolve({draft:record?.draft??null,revision:record?.revision??0,assets});
    tx.onabort=()=>reject(tx.error);
    tx.onerror=()=>reject(tx.error);
  });
}

export async function saveStory(draft,assets,expectedRevision) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('story','readwrite');
    const storage=tx.objectStore('story');
    const revision=expectedRevision+1;
    const ids=draftAssets(draft);
    let conflict=false;
    const read=storage.get('active');
    read.onsuccess=()=>{
      if((read.result?.revision??0)!==expectedRevision) {
        conflict=true;
        tx.abort();
        return;
      }
      storage.put({draft,revision},'active');
      const keys=storage.getAllKeys();
      keys.onsuccess=()=>{
        const existing=new Set(keys.result);
        for(const key of existing) {
          if(typeof key==='string' && key.startsWith('asset:') && !ids.has(key.slice(6))) storage.delete(key);
        }
        for(const id of ids) {
          const key='asset:'+id;
          if(!existing.has(key) && assets.has(id)) storage.put(assets.get(id),key);
        }
      };
    };
    tx.oncomplete=()=>resolve(revision);
    tx.onabort=()=>reject(conflict?new Error('Черновик менялся в другой вкладке. Обнови страницу перед сохранением.'):tx.error);
    tx.onerror=()=>reject(tx.error);
  });
}

const has=(bytes,index,text)=>[...text].every((letter,offset)=>bytes[index+offset]===letter.charCodeAt(0));
function mediaType(bytes) {
  if(bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
  if(bytes[0]===137 && has(bytes,1,'PNG') && bytes[4]===13 && bytes[5]===10 && bytes[6]===26 && bytes[7]===10) return 'image/png';
  if(has(bytes,0,'RIFF') && has(bytes,8,'WEBP')) return 'image/webp';
  if(has(bytes,0,'RIFF') && has(bytes,8,'WAVE')) return 'audio/wav';
  if(has(bytes,0,'OggS')) return 'audio/ogg';
  if(has(bytes,0,'ID3') || (bytes[0]===255 && (bytes[1]&224)===224 && (bytes[1]&6)!==0)) return 'audio/mpeg';
  return '';
}

export const fileHints={image:'JPG, PNG или WebP до 8 МБ',audio:'MP3, WAV или OGG до 15 МБ'};

export async function prepareAsset(file,kind,available=LIMITS.mediaBytes) {
  const limit=(kind==='image'?8:15)*1024*1024;
  if(!file || !file.size || file.size>limit) throw new Error('Подходит '+fileHints[kind]+'.');
  const bytes=new Uint8Array(await file.slice(0,16).arrayBuffer());
  const type=mediaType(bytes);
  if(!type.startsWith(kind+'/')) throw new Error('Не удалось прочитать файл. Подходит '+fileHints[kind]+'.');
  let blob=new Blob([file],{type});
  if(kind==='image') blob=await compressImage(blob);
  if(blob.size>available) throw new Error('Общий лимит медиа для подарка — 36 МБ. Удали один из файлов.');
  return {blob,name:file.name.slice(0,120),kind};
}

async function compressImage(blob) {
  const url=URL.createObjectURL(blob);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    if(image.naturalWidth*image.naturalHeight>50000000) throw new Error('Фото слишком большое по разрешению.');
    const ratio=Math.min(1,1600/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
    const ctx=canvas.getContext('2d');
    if(!ctx) throw new Error('В этом браузере не удалось обработать фото.');
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const resized=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',.88));
    if(!resized) throw new Error('Не удалось обработать фото.');
    return resized;
  } finally { URL.revokeObjectURL(url); }
}

import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import {strToU8,zipSync} from 'fflate';
import {resolveArt} from '../site/scenarios.mjs';
import {assetKey} from './s3.mjs';

const file=path=>fileURLToPath(new URL(path,import.meta.url));
const ext={'audio/wav':'wav','audio/mpeg':'mp3','audio/ogg':'ogg','image/webp':'webp'};
const escape=text=>String(text).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const dataUri=(type,bytes)=>'data:'+type+';base64,'+bytes.toString('base64');
const inlineData=value=>JSON.stringify(value).replace(/[<\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
let runtime;

function portableRuntime() {
  runtime??=Promise.all([
    build({entryPoints:[file('./portable-entry.mjs')],platform:'browser',format:'iife',bundle:true,write:false,charset:'utf8',legalComments:'inline'}),
    readFile(file('../site/styles.css'),'utf8'),
    readFile(file('../site/story.css'),'utf8'),
    readFile(file('../site/landing.css'),'utf8'),
  ]).then(([bundle,...styles])=>({
    code:bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'),
    style:styles.join('\n').replace(/url\(['"]?assets\/occasions\.webp['"]?\)/g,'none'),
  })).catch(error=>{runtime=null;throw error;});
  return runtime;
}

async function html(gift,media) {
  const {code,style}=await portableRuntime();
  const names=new Set();
  function collect(value) {
    if(Array.isArray(value)) {for(const item of value)collect(item);return;}
    if(!value||typeof value!=='object')return;
    if(typeof value.art==='string'&&resolveArt(value.art))names.add(resolveArt(value.art));
    for(const child of Object.values(value))if(typeof child==='object')collect(child);
  }
  collect(gift.draft.scenes);
  const art={};
  for(const id of names) art[id]=dataUri('image/webp',await readFile(file('../site/assets/art/'+id+'.webp')));
  const embedded={};
  for(const asset of media)embedded[asset.id]=dataUri(asset.type,asset.bytes);
  const data=inlineData({draft:gift.draft,art,media:embedded});
  const csp="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'";
  return Buffer.from('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="'+csp+'"><meta name="referrer" content="no-referrer"><title>'+escape(gift.draft.title)+'</title>'+
    '<style>'+style+'</style><body><main class="wrap workspace" id="portable-gift"></main><script id="poslanie-data" type="application/json">'+
    data+'</script><script>'+code+'</script></body></html>');
}

function printable(value,lines) {
  if(Array.isArray(value)) {for(const item of value)printable(item,lines);return;}
  if(!value||typeof value!=='object')return;
  for(const key of ['title','text','caption','question','hint','event','place','credits'])if(typeof value[key]==='string'&&value[key].trim())lines.push(value[key]);
  for(const key of ['items','options'])if(value[key])printable(value[key],lines);
}

async function pdf(gift,media,font) {
  const doc=new PDFDocument({size:'A4',margin:52,info:{Title:gift.draft.title}});
  const parts=[];
  const completed=new Promise((resolve,reject)=>{
    doc.on('data',part=>parts.push(part));doc.on('end',()=>resolve(Buffer.concat(parts)));doc.on('error',reject);
  });
  const photos=new Map(media.filter(item=>item.type==='image/webp').map(item=>[item.id,item.bytes]));
  try {
    doc.font(font).fontSize(26).fillColor('#352334').text(gift.draft.title).moveDown(.5);
    doc.fontSize(12).fillColor('#493b48');
    if(gift.draft.recipient)doc.text('Для '+gift.draft.recipient);
    for(const scene of gift.draft.scenes) {
      doc.moveDown().fontSize(17).text(scene.title).fontSize(11);
      const lines=[];
      printable(scene.props,lines);
      for(const line of lines)doc.text(line).moveDown(.25);
      const ids=new Set();
      function find(value) {
        if(Array.isArray(value)) {for(const item of value)find(item);return;}
        if(!value||typeof value!=='object')return;
        if(photos.has(value.photo))ids.add(value.photo);
        for(const child of Object.values(value))if(typeof child==='object')find(child);
      }
      find(scene.props);
      for(const id of ids) {
        const jpeg=await sharp(photos.get(id)).resize({width:840,height:600,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg().toBuffer();
        if(doc.y+195>doc.page.height-52)doc.addPage();
        doc.image(jpeg,{fit:[320,185]}).moveDown(.5);
      }
    }
    if(gift.draft.sender)doc.moveDown().text('От '+gift.draft.sender);
    doc.end();
    return await completed;
  } catch(error) {
    completed.catch(()=>{});
    doc.destroy();
    throw error;
  }
}

export const formats={
  html:{type:'text/html; charset=utf-8',name:'poslanie.html'},
  zip:{type:'application/zip',name:'poslanie.zip'},
  pdf:{type:'application/pdf',name:'poslanie.pdf'},
  media:{type:'application/zip',name:'poslanie-media.zip'},
};

export async function makeExport(format,id,gift,storage,font) {
  const media=[];
  for(const asset of gift.assets)media.push({...asset,bytes:await storage.data(assetKey(id,asset.id))});
  if(format==='html')return html(gift,media);
  if(format==='pdf')return pdf(gift,media,font);
  const entries={};
  if(format==='zip') {
    entries['poslanie.html']=await html(gift,media);
    entries['README.txt']=strToU8('Откройте poslanie.html в браузере. Для просмотра интернет не требуется.');
  }
  for(const asset of media)entries['media/'+asset.id+'.'+ext[asset.type]]=asset.bytes;
  return Buffer.from(zipSync(entries,{level:0}));
}

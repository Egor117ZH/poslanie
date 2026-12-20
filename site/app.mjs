import { TEMPLATES, normalizeDraft, encodeGift, decodeGift } from './gift.mjs';
import {mountStoryStudio} from './story-studio.mjs';
import {newScene} from './scenarios.mjs';
import {motionEffect,musicControl} from './story-player.mjs';
import {motionTimeline,revealDetail,revealPhoto} from './story-motion.mjs';
import {offerPublication,publicationRoutes} from './publication.mjs';
const $=id=>document.getElementById(id);
const sections=['landing','story-catalog','builder','preview','stories','publication'];
let studio,publication;
let draft=null,photos=[],music=null,receivedGift=null,photoIndex=0;
const quickMotionPreference=matchMedia('(prefers-reduced-motion: reduce)');
let quickPhotoMotion,quickMessageMotion;
function finishQuickMotion(){
 quickPhotoMotion?.progress(1);
 quickMessageMotion?.progress(1);
 quickPhotoMotion=quickMessageMotion=null;
}
quickMotionPreference.addEventListener('change',event=>{if(event.matches)finishQuickMotion();});
function text(tag,value,className=''){
 const e=document.createElement(tag);e.textContent=value;if(className)e.className=className;return e;
}
function makeButton(label,action,className=''){
 const e=text('button',label,className);e.type='button';e.addEventListener('click',action);return e;
}
function artwork(template,src){
 const img=document.createElement('img');
 img.src=src||'assets/art/quick-'+template+'.webp';
 img.alt=src?'Фотография подарка':'';
 if(!src){img.width=640;img.height=426;}
 return img;
}
function show(section,scroll=true){
 if(section!=='preview'){
  finishQuickMotion();
  $('gift-stage').querySelector('audio')?.pause();
 }
 if(section!=='stories')studio?.leave();
 if(section!=='publication')publication?.leave();
 for(const id of sections)$(id).hidden=id!==section;
 $('route-status').textContent='';
 if(scroll)window.scrollTo({top:0,behavior:'instant'});
}
function step(n){
 for(let i=1;i<=3;i++)$('s'+i).classList.toggle('active',i===n);
}
function home(focus=false){
 if(location.hash)history.replaceState(null,'',location.pathname+location.search);
 receivedGift=null;
 show('landing');$('gift-stage').replaceChildren();
 if(focus)$('story-start').focus({preventScroll:true});
}
function focusHeading(heading){
 heading.tabIndex=-1;
 heading.focus({preventScroll:true});
}
function openCatalog(updateUrl=true){
 if(updateUrl && location.hash!=='#story-catalog')history.pushState(null,'','#story-catalog');
 show('story-catalog');
 focusHeading($('catalog-content').querySelector('h2'));
}
function choose(){
 if(location.hash!=='#quick')history.pushState(null,'','#quick');
 $('editor-title').textContent='Создай своё послание';
 $('editor-subtitle').textContent='Выбери настроение подарка.';
 $('choose').hidden=false;$('edit').hidden=true;step(1);show('builder');
 focusHeading($('editor-title'));
}
function select(template){
 if(!Object.hasOwn(TEMPLATES,template))return;
 if(!draft){
  draft={template,recipient:'',sender:'',message:TEMPLATES[template].defaultMessage};
 }else{
  const prev=draft.template;
  if(!draft.message||draft.message===TEMPLATES[prev].defaultMessage)draft.message=TEMPLATES[template].defaultMessage;
  draft.template=template;
 }
 $('recipient').value=draft.recipient;$('sender').value=draft.sender;$('message').value=draft.message;
 $('editor-title').textContent=TEMPLATES[template].name;$('editor-subtitle').textContent=TEMPLATES[template].intro;
 $('choose').hidden=true;$('edit').hidden=false;step(2);show('builder');renderLive();
}
function syncDraft(){
 if(!draft)return;
 draft.recipient=$('recipient').value;draft.sender=$('sender').value;draft.message=$('message').value;
 renderLive();
}
function updateMedia(){
 const list=$('photo-list');list.replaceChildren();
 for(const [i,p] of photos.entries()){
  const wrap=document.createElement('div');wrap.className='photo-item';
  wrap.append(artwork(draft?.template||'love',p.url),makeButton('×',()=>{
   URL.revokeObjectURL(p.url);photos.splice(i,1);updateMedia();renderLive();
  }));wrap.lastChild.setAttribute('aria-label','Удалить фотографию '+(i+1));list.append(wrap);
 }
 const name=$('music-name');name.replaceChildren();
 if(music){
  name.append(text('span',music.name),makeButton('Удалить',()=>{URL.revokeObjectURL(music.url);music=null;updateMedia();}));
 }
}
function renderLive(){
 if(!draft)return;
 $('message-count').textContent=draft.message.length+'/1000';
 const t=TEMPLATES[draft.template],card=document.createElement('article');
 card.className='live-card theme-'+draft.template;
 card.append(text('h3',t.title),text('div',draft.recipient||'Для особенного человека','recipient'),artwork(draft.template,photos[0]?.url),text('p',draft.message||'Здесь появится твоё послание.'),text('small',draft.sender?'От '+draft.sender:'С любовью'));
 $('live-gift').replaceChildren(card);
}
$('photos').addEventListener('change',e=>{
 const errors=[];
 for(const file of e.target.files){
  if(photos.length>=3){errors.push('Можно добавить только 3 фото.');break;}
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024){errors.push('Пропущен файл: нужен JPG, PNG или WebP до 8 МБ.');continue;}
  photos.push({name:file.name,url:URL.createObjectURL(file)});
 }
 e.target.value='';$('file-status').textContent=errors.join(' ');updateMedia();renderLive();
});
$('music').addEventListener('change',e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 if(!['audio/mpeg','audio/wav','audio/x-wav','audio/ogg'].includes(file.type)||file.size>15*1024*1024){
  $('file-status').textContent='Выбери MP3, WAV или OGG до 15 МБ.';return;
 }
 if(music)URL.revokeObjectURL(music.url);music={name:file.name,url:URL.createObjectURL(file)};updateMedia();$('file-status').textContent='';
});
async function quickPublication(){
 const quick=normalizeDraft(draft);
 const gallery=[...photos];
 const track=music;
 const template=TEMPLATES[quick.template];
 const assets=new Map();
 async function add(file){
  if(!file)return '';
  const id=crypto.randomUUID();
  assets.set(id,{blob:await (await fetch(file.url)).blob()});
  return id;
 }
 const list=[];
 for(const file of gallery)list.push({photo:await add(file)});
 const scenes=[newScene('opening',{title:template.title,props:{art:'quick-'+quick.template,text:''}})];
 if(list.length)scenes.push(newScene('gallery',{title:'Фотографии',props:{items:list}}));
 scenes.push(newScene('finale',{title:template.title,props:{text:quick.message||template.defaultMessage}}));
 return {draft:{
  version:1,theme:{love:'rose',winter:'aurora',birthday:'gold'}[quick.template],templateId:'custom',structure:true,
  title:template.title,recipient:quick.recipient,sender:quick.sender,musicAssetId:await add(track),scenes,
 },assets};
}
function openPreview(gift=null){
 receivedGift=gift;photoIndex=0;show('preview');
 const received=receivedGift!==null;
 $('back-edit').hidden=received;$('received-home').hidden=!received;
 $('preview-tag').textContent=received?'Послание для тебя':'Предпросмотр';
 $('share-controls').hidden=received;$('share-box').hidden=true;
 const publish=$('quick-publish');
 publish.hidden=received;
 if(!received)void offerPublication(publish,quickPublication);
 renderCover();
}
function renderCover(){
 const d=receivedGift??normalizeDraft(draft);if(!d)return;
 const t=TEMPLATES[d.template],stage=$('gift-stage');stage.className='gift-stage theme-'+d.template;
 finishQuickMotion();
 const cover=document.createElement('div');cover.className='gift-cover';
 const inner=document.createElement('div');inner.className='gift-cover-inner';
 inner.append(text('div',t.symbol,'gift-symbol'),text('h2',d.recipient?'Для '+d.recipient:t.title),text('p',d.sender?'От '+d.sender:'Кто-то хочет подарить тебе улыбку.'),makeButton('Открыть подарок',renderReveal));
 stage.querySelector('audio')?.pause();
 cover.append(inner);stage.replaceChildren(cover);
}
function renderReveal(){
 const d=receivedGift??normalizeDraft(draft);if(!d)return;
 const t=TEMPLATES[d.template],reveal=document.createElement('div');reveal.className='gift-reveal';
 reveal.append(text('h2',t.title));
 if(d.recipient)reveal.append(text('p',d.recipient));
 if(!receivedGift&&music)reveal.append(musicControl(music.url).control);
 const photo=document.createElement('div');photo.className='photo-wrap';
 const gallery=receivedGift?[]:photos;
 const paint=(direction=0)=>{
  quickPhotoMotion?.progress(1);
  const image=artwork(d.template,gallery[photoIndex]?.url);
  photo.replaceChildren(image);
  const animate=()=>{
   if(quickMotionPreference.matches||!image.isConnected||$('preview').hidden||!image.naturalWidth)return;
   quickPhotoMotion=revealPhoto(motionTimeline(),image,direction).play();
  };
  if(image.complete)animate();
  else image.addEventListener('load',animate,{once:true});
 };
 reveal.append(photo);
 if(gallery.length>1){
  const controls=document.createElement('div');controls.className='gallery-controls';
  const position=text('span',(photoIndex+1)+' / '+gallery.length);
  const shift=direction=>{
   photoIndex=(photoIndex+direction+gallery.length)%gallery.length;
   position.textContent=(photoIndex+1)+' / '+gallery.length;
   paint(direction);
  };
  const previous=makeButton('‹',()=>shift(-1)),next=makeButton('›',()=>shift(1));
  previous.setAttribute('aria-label','Предыдущая фотография');next.setAttribute('aria-label','Следующая фотография');
  controls.append(previous,position,next);reveal.append(controls);
 }
 const message=text('p',d.message||t.defaultMessage,'gift-message');
 reveal.append(message);
 if(d.sender)reveal.append(text('p','С теплом, '+d.sender,'gift-from'));
 $('gift-stage').replaceChildren(reveal);
 paint();
 if(!quickMotionPreference.matches){
  if(d.template==='winter')motionEffect(reveal,'snow');
  if(d.template==='birthday')motionEffect(reveal,'confetti');
  const style={love:'paper',winter:'thaw',birthday:'box'};
  quickMessageMotion=revealDetail(motionTimeline(),message,style[d.template]).play();
 }
 focusHeading(reveal.querySelector('h2'));
}
function openShare(){
 const url=new URL(location.href);url.hash='gift='+encodeGift(draft);
 $('share-url').value=url.toString();$('share-box').hidden=false;$('copy-status').textContent='';$('share-url').focus();$('share-url').select();
}
$('copy').addEventListener('click',async()=>{
 const input=$('share-url');
 try{
  if(!navigator.clipboard)throw new Error('No clipboard');
  await navigator.clipboard.writeText(input.value);$('copy-status').textContent='Ссылка скопирована.';
 }catch{
  input.focus();input.select();$('copy-status').textContent='Выделенная ссылка готова: скопируй её вручную.';
 }
});
studio=mountStoryStudio($('catalog-content'),$('stories'),{
 show:()=>show('stories',$('stories').hidden),
 home:()=>openCatalog(),
});
publication=publicationRoutes($('publication'),{
 show:()=>show('publication'),
 home:()=>home(true),
 catalog:()=>openCatalog(),
});
$('story-start').addEventListener('click',()=>openCatalog());
$('start').addEventListener('click',choose);
document.querySelectorAll('[data-select]').forEach(button=>button.addEventListener('click',()=>select(button.dataset.select)));
document.querySelectorAll('[data-home],.brand').forEach(el=>el.addEventListener('click',e=>{e.preventDefault();home(true)}));
for(const id of ['recipient','sender','message'])$(id).addEventListener('input',syncDraft);
$('gift-form').addEventListener('submit',e=>{e.preventDefault();syncDraft();step(3);openPreview()});
$('change-template').addEventListener('click',choose);
$('back-edit').addEventListener('click',()=>select(draft.template));
$('replay').addEventListener('click',()=>{photoIndex=0;renderCover();});
$('share').addEventListener('click',openShare);
function route(){
 if(location.hash.startsWith('#gift=')){
  const decoded=decodeGift(location.hash.slice(6));
  if(!decoded){home();$('route-status').textContent='Демо-ссылка недействительна.';return;}
  openPreview(decoded);
 }else if(location.hash.startsWith('#published=')){
  void publication.recipient(location.hash.slice(11));
 }else if(location.hash.startsWith('#manage=')){
  void publication.manager(location.hash.slice(8));
 }else if(location.hash.startsWith('#demo=')){
  if(!studio.openDemo(location.hash.slice(6))){home();$('route-status').textContent='Такого демо нет в каталоге.';}
 }else if(location.hash==='#quick'){choose();}
 else if(['#story-catalog','#templates','#how'].includes(location.hash)){openCatalog(false);}
 else home();
}
window.addEventListener('hashchange',route);
route();

import {draftAssets} from './scenarios.mjs';
import {node,button,mountStoryPlayer} from './story-player.mjs';

const API='/api/storage';
const valid=value=>/^[A-Za-z0-9_-]{43}$/.test(value);
const fileTypes=[
  ['html','Скачать интерактивный HTML'],
  ['zip','Скачать ZIP с подарком'],
  ['pdf','Скачать PDF'],
  ['media','Скачать архив медиа'],
];
const fileNames={html:'poslanie.html',zip:'poslanie.zip',pdf:'poslanie.pdf',media:'poslanie-media.zip'};
const date=value=>value?new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeStyle:'short'}).format(new Date(value)):'—';
const urlFor=(kind,token)=>new URL('#'+kind+'='+token,location.origin+location.pathname).href;
let statusRequest;

async function call(path,{token,method='GET',body,binary=false}={}) {
  const headers={};
  if(token)headers.Authorization='Bearer '+token;
  if(body&&!(body instanceof FormData)) {headers['Content-Type']='application/json';body=JSON.stringify(body);}
  const response=await fetch(API+path,{method,headers,body,credentials:'same-origin',cache:'no-store',redirect:'error'});
  if(!response.ok) {
    const error=await response.json().catch(()=>({}));
    throw Object.assign(new Error(error.message||'Хранилище временно недоступно.'),{status:response.status,code:error.code});
  }
  return binary?response.blob():response.json();
}

function enabled() {
  statusRequest??=call('/status').then(data=>data.pilot===true?data:null).catch(()=>null);
  return statusRequest;
}

function statusLine() {
  const status=node('p','','publication-status-line');
  status.setAttribute('role','status');
  return status;
}

function field(label,type,value,extra={}) {
  const wrap=node('label','','story-field');
  const input=node('input');
  input.type=type;
  if(type==='checkbox') {wrap.classList.add('story-check');input.checked=value;}
  else input.value=String(value??'');
  Object.assign(input,extra);
  wrap.append(node('span',label),input);
  return {wrap,input};
}

function submitButton(label) {
  const result=node('button',label,'story-button story-accent');
  result.type='submit';
  return result;
}

function copyField(label,value) {
  const area=node('div','','publication-link');
  const control=field(label,'url',value,{readOnly:true});
  const status=statusLine();
  const copy=button('Копировать',async()=>{
    try {await navigator.clipboard.writeText(value);status.textContent='Ссылка скопирована.';}
    catch {control.input.focus();control.input.select();status.textContent='Скопируй выделенную ссылку вручную.';}
  });
  area.append(control.wrap,copy,status);
  return area;
}

function formResult(form,run,status) {
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const submit=form.querySelector('button[type=submit]');
    submit.disabled=true;
    status.textContent='Подожди…';
    try {await run();}
    catch(error) {status.textContent=error.message;}
    finally {submit.disabled=false;}
  });
}

function resultLinks(data) {
  const links=node('div','','publication-links');
  links.append(copyField('Ссылка получателя',urlFor('published',data.link)));
  if(data.owner) {
    links.append(copyField('Личная ссылка управления',urlFor('manage',data.owner)));
    links.append(node('p','Сохрани ссылку управления отдельно. По ней можно отозвать ссылку и удалить подарок.','story-muted'));
  }
  links.append(node('p','Ссылка действует до '+date(data.linkExpiresAt)+'.','story-muted'));
  return links;
}

export async function offerPublication(host,getContent) {
  const available=await enabled();
  if(!available||!host.isConnected||host.querySelector('.publication-entry'))return;
  const panel=node('details','','publication-entry story-form');
  panel.append(node('summary','Опубликовать тестовый подарок'));
  const form=node('form');
  const code=field('Код пилота','password','',{required:true,autocomplete:'off',pattern:'[A-Fa-f0-9]{64}'});
  const days=field('Срок хранения, дней','number',7,{min:1,max:available.maxRetentionDays,required:true});
  const hours=field('Срок действия ссылки, часов','number',72,{min:1,max:available.maxLinkHours,required:true});
  const downloads=field('Разрешить получателю скачивание','checkbox',true);
  const synthetic=field('Все данные в подарке вымышленные','checkbox',false,{required:true});
  const status=statusLine();
  const output=node('div');
  form.append(node('p','Пилот для вымышленных имён, текстов и изображений.','story-muted'),
    code.wrap,days.wrap,hours.wrap,downloads.wrap,synthetic.wrap,submitButton('Сохранить подарок в хранилище'),status);
  formResult(form,async()=>{
    const {draft,assets}=await getContent();
    const upload=new FormData();
    upload.set('document',JSON.stringify({draft,retentionDays:days.input.valueAsNumber,linkHours:hours.input.valueAsNumber,downloads:downloads.input.checked,testOnly:synthetic.input.checked}));
    for(const id of draftAssets(draft)) {
      const file=assets.get(id);
      if(!file?.blob)throw new Error('В черновике не найден файл. Добавь его заново или убери.');
      upload.set('asset:'+id,file.blob,id);
    }
    const result=await call('/gifts',{token:code.input.value,method:'POST',body:upload});
    code.input.value='';
    synthetic.input.checked=false;
    output.replaceChildren(resultLinks(result));
    status.textContent='Тестовый подарок опубликован.';
  },status);
  panel.append(form,output);
  host.append(panel);
}

function exportButtons(token,owner) {
  const row=node('div','','publication-downloads');
  const status=statusLine();
  for(const [type,label] of fileTypes) {
    const trigger=button(label,async()=>{
      trigger.disabled=true;status.textContent='Готовлю файл…';
      try {
        const blob=await call('/download/'+type+(owner?'?owner=1':''),{token,binary:true});
        const objectUrl=URL.createObjectURL(blob);
        const link=node('a');
        link.href=objectUrl;link.download=fileNames[type];
        row.append(link);link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(objectUrl),5000);
        status.textContent='Файл готов.';
      } catch(error) {status.textContent=error.message;}
      finally {trigger.disabled=false;}
    });
    row.append(trigger);
  }
  row.append(status);
  return row;
}

export function publicationRoutes(host,{show,home,catalog}) {
  let cleanup=null,sequence=0;
  function leave() {sequence++;cleanup?.();cleanup=null;host.replaceChildren();}
  function start() {leave();show();return sequence;}
  function message(title,description) {
    const block=node('section','','publication-message');
    const heading=node('h1',title);
    heading.tabIndex=-1;
    block.append(heading,node('p',description,'story-muted'));
    host.replaceChildren(block);
    heading.focus({preventScroll:true});
    return block;
  }
  function statusPage(kind='expired') {
    const descriptions={
      expired:['Ссылка больше не действует','Срок её действия закончился, или автор отозвал ссылку. Попроси автора отправить новую.'],
      missing:['Подарок не найден','Проверь, полностью ли скопирована ссылка.'],
      unavailable:['Хранилище временно недоступно','Попробуй открыть ссылку чуть позже.'],
    };
    const block=message(...descriptions[kind]);
    block.append(button('На главную',home),button('Выбрать подарок',catalog,'story-button story-accent'));
  }

  async function recipient(token) {
    const current=start();
    if(!valid(token)) {statusPage('missing');return;}
    message('Открываю подарок','Проверяю ссылку.');
    try {
      const data=await call('/view',{token});
      if(current!==sequence)return;
      if(data.status==='locked') {
        const page=message('Подарок ещё закрыт','Дата открытия — '+date(data.opensAt)+' по твоему местному времени.');
        page.append(button('Проверить снова',()=>recipient(token)),button('На главную',home));
        return;
      }
      host.replaceChildren();
      const player=node('div');
      host.append(player);
      cleanup=mountStoryPlayer(player,data.draft,{assetUrl:id=>data.assets[id]||'',exitLabel:'← POSLANIE',contextLabel:'Послание для тебя',openedGift:true,onExit:home});
      if(data.downloads)host.append(exportButtons(token,false));
    } catch(error) {
      if(current===sequence)statusPage(error.status===410?'expired':error.status===404?'missing':'unavailable');
    }
  }

  async function manager(token) {
    const current=start();
    if(!valid(token)) {statusPage('missing');return;}
    message('Управление подарком','Проверяю доступ.');
    try {
      const state=await call('/manage',{token});
      if(current!==sequence)return;
      dashboard(token,state,current);
    } catch(error) {
      if(current===sequence)statusPage(error.status===404?'missing':'unavailable');
    }
  }

  function dashboard(token,state,current,statusText='') {
    if(current!==sequence)return;
    const block=message('Управление подарком','Тестовый режим. Доступ даёт личная ссылка управления.');
    block.classList.add('publication-dashboard');
    block.append(button('На главную',home));
    if(!state.active) {
      const message=state.state==='deleting'?'Доступ закрыт. Файлы удаляются из хранилища.':
        state.state==='removed'?'Подарок удалён.':'Срок хранения подарка закончился.';
      block.append(node('p',message,'story-muted'));
      return;
    }
    const data=node('dl','','publication-data');
    for(const [label,value] of [
      ['Хранится до',date(state.storageExpiresAt)],
      ['Действующая ссылка до',state.linkExpiresAt?date(state.linkExpiresAt):'Ссылка не действует'],
      ['Откроется',state.opensAt?date(state.opensAt):'Уже доступен'],
    ]) data.append(node('dt',label),node('dd',value));
    block.append(data);
    const status=statusLine();
    status.textContent=statusText;

    const settings=node('form','','story-form');
    const retention=field('Срок хранения с даты публикации, дней','number',state.retentionDays,{min:1,max:30,required:true});
    const downloads=field('Разрешить получателю скачивание','checkbox',state.downloads);
    settings.append(node('h2','Хранение и скачивание'),retention.wrap,downloads.wrap,submitButton('Сохранить настройки'));
    formResult(settings,async()=>{
      const next=await call('/manage/settings',{token,method:'POST',body:{retentionDays:retention.input.valueAsNumber,downloads:downloads.input.checked}});
      dashboard(token,next,current,'Настройки сохранены.');
    },status);

    const renew=node('form','','story-form');
    const hours=field('Срок новой ссылки, часов','number',72,{min:1,max:168,required:true});
    renew.append(node('h2','Ссылка получателя'),hours.wrap,submitButton('Создать новую ссылку'));
    formResult(renew,async()=>{
      const next=await call('/manage/rotate',{token,method:'POST',body:{linkHours:hours.input.valueAsNumber}});
      if(current!==sequence)return;
      dashboard(token,next,current,'Новая ссылка создана. Старая отозвана.');
      host.append(resultLinks(next));
    },status);
    if(state.linkExpiresAt)renew.append(button('Отозвать ссылку',async event=>{
      event.currentTarget.disabled=true;
      try {
        const next=await call('/manage/revoke',{token,method:'POST'});
        dashboard(token,next,current,'Ссылка отозвана.');
      } catch(error) {status.textContent=error.message;event.target.disabled=false;}
    }));
    block.append(settings,renew);
    if(!state.opensAt||Date.parse(state.opensAt)<=Date.now())block.append(exportButtons(token,true));
    else block.append(node('p','Файлы для скачивания станут доступны после открытия подарка.','story-muted'));
    block.append(button('Удалить подарок',async event=>{
      if(!window.confirm('Удалить подарок и связанные файлы из хранилища?'))return;
      event.currentTarget.disabled=true;
      try {
        const next=await call('/manage/delete',{token,method:'POST'});
        dashboard(token,next,current);
      } catch(error) {status.textContent=error.message;event.target.disabled=false;}
    },'story-button publication-danger'),status);
  }

  return {recipient,manager,leave};
}

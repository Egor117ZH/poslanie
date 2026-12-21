import {draftAssets} from './scenarios.mjs';
import {node,button,mountStoryPlayer} from './story-player.mjs';
import {PRODUCTS,TEST_TERMS} from './payment-products.mjs';

const API='/api/storage';
const HOURS_PER_DAY=24;
const pluralDays=new Intl.PluralRules('ru-RU');
const dayLabels={one:'день',few:'дня',many:'дней',other:'дня'};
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

function dayField(label,max,selected=max) {
  const wrap=node('label','','story-field');
  const input=node('select');
  input.setAttribute('aria-label',label);
  function setMax(limit,value=Number(input.value)) {
    const options=Array.from({length:limit},(_,index)=>{
      const days=index+1;
      const option=node('option',days+' '+dayLabels[pluralDays.select(days)]);
      option.value=String(days);
      return option;
    });
    input.replaceChildren(...options);
    input.value=String(Math.min(value,limit));
  }
  setMax(max,selected);
  wrap.append(node('span',label),input);
  return {wrap,input,setMax};
}

function dayLimits(available) {
  return {storage:available?.maxRetentionDays??30,link:Math.floor((available?.maxLinkHours??168)/HOURS_PER_DAY)};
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
  if(data.link)links.append(copyField('Ссылка получателя',urlFor('published',data.link)));
  if(data.owner) {
    links.append(copyField('Личная ссылка управления',urlFor('manage',data.owner)));
    links.append(node('p','Сохрани ссылку управления отдельно. По ней можно отозвать ссылку и удалить подарок.','story-muted'));
  }
  if(data.linkExpiresAt)links.append(node('p','Ссылка действует до '+date(data.linkExpiresAt)+'.','story-muted'));
  return links;
}

async function giftUpload(getContent,settings) {
  const {draft,assets}=await getContent();
  const upload=new FormData();
  upload.set('document',JSON.stringify({draft,...settings}));
  for(const id of draftAssets(draft)) {
    const file=assets.get(id);
    if(!file?.blob)throw new Error('В черновике не найден файл. Добавь его заново или убери.');
    upload.set('asset:'+id,file.blob,id);
  }
  return upload;
}

export async function showTestOrder(host,token) {
  const output=node('div','','publication-links');
  const status=statusLine();
  const refresh=button('Проверить тестовую оплату',update);
  const result=node('div');
  output.append(status,refresh,result);
  host.replaceChildren(output);
  async function update() {
    refresh.disabled=true;
    status.textContent='Проверяем тестовый заказ…';
    try {
      if(!valid(token))throw new Error('Открой личную ссылку тестового заказа.');
      const state=await call('/payments/test/status',{token});
      const product=PRODUCTS[state.product];
      const label=product.name+' · '+state.amount/100+' ₽ (тестовый счёт № '+state.invoice+')';
      result.replaceChildren(node('p',label));
      const messages={pending:'Ожидаем подтверждение от Robokassa.',fulfilled:'Тестовая оплата подтверждена. Подарок опубликован.',
        expired:'Срок тестового заказа закончился.',failed:'Подготовка подарка завершилась ошибкой.',
        review:'Уведомление принято. Заказ требует проверки владельцем.',preparing:'Подготавливаем тестовый подарок.'};
      status.textContent=messages[state.status]||'Проверяем заказ.';
      if(state.checkout) {
        const url=new URL(state.checkout);
        if(url.origin!=='https://auth.robokassa.ru'||url.pathname!=='/Merchant/Index.aspx'||url.searchParams.get('IsTest')!=='1')throw new Error('Некорректная ссылка тестовой оплаты.');
        const link=node('a','Перейти к тестовой оплате','story-button story-accent');
        link.href=url.href;
        link.target='_blank';
        link.rel='noopener noreferrer';
        result.append(link);
      }
      if(state.owner)result.append(resultLinks(state));
    } catch(error) {status.textContent=error.message;}
    finally {refresh.disabled=false;}
  }
  await update();
}

export async function offerPublication(host,getContent) {
  const available=await enabled();
  if(!available||!host.isConnected||host.querySelector('.publication-entry'))return;
  const panel=node('details','','publication-entry story-form');
  panel.append(node('summary','Опубликовать тестовый подарок'));
  const form=node('form');
  const code=field('Код пилота','password','',{required:true,autocomplete:'off',pattern:'[A-Fa-f0-9]{64}'});
  const limits=dayLimits(available);
  const days=dayField('Срок хранения',limits.storage);
  const linkDays=dayField('Срок действия ссылки',Math.min(limits.storage,limits.link));
  days.input.addEventListener('change',()=>linkDays.setMax(Math.min(Number(days.input.value),limits.link)));
  const terms=node('div','','publication-terms');
  terms.append(days.wrap,linkDays.wrap);
  const downloads=field('Разрешить получателю скачивание','checkbox',true);
  const synthetic=field('Все данные в подарке вымышленные','checkbox',false,{required:true});
  const status=statusLine();
  const output=node('div');
  const settings=()=>({retentionDays:Number(days.input.value),linkHours:Number(linkDays.input.value)*HOURS_PER_DAY,
    downloads:downloads.input.checked,testOnly:synthetic.input.checked});
  const documents=node('p','Документы для ознакомления · ','story-muted legal-checkout');
  for(const [path,label] of [['offer','Оферта'],['payment-refunds','Оплата и возврат'],['privacy','Политика обработки данных']]) {
    if(documents.children.length)documents.append(' · ');
    const link=node('a',label);
    link.href='/legal/'+path+'.html';
    link.target='_blank';
    link.rel='noopener noreferrer';
    documents.append(link);
  }
  form.append(node('p','Пилот для вымышленных имён, текстов и изображений.','story-muted'),documents,
    code.wrap,terms,node('p','Оба срока начинаются с публикации. Ссылка действует в пределах срока хранения.','story-muted publication-help'),
    downloads.wrap,synthetic.wrap,submitButton('Сохранить подарок в хранилище'),status);
  formResult(form,async()=>{
    const upload=await giftUpload(getContent,settings());
    const result=await call('/gifts',{token:code.input.value,method:'POST',body:upload});
    code.input.value='';
    synthetic.input.checked=false;
    output.replaceChildren(resultLinks(result));
    status.textContent='Тестовый подарок опубликован.';
  },status);
  if(available.paymentTest) {
    let orderToken='';
    const test=button('Подготовить тестовый счёт Robokassa',async()=>{
      if(!form.reportValidity())return;
      if(!orderToken) {
        const bytes=crypto.getRandomValues(new Uint8Array(32));
        orderToken=btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      }
      test.disabled=true;
      status.textContent='Подготавливаем вымышленный подарок…';
      try {
        const upload=await giftUpload(getContent,{...settings(),orderToken,terms:TEST_TERMS});
        await call('/payments/test/orders',{token:code.input.value,method:'POST',body:upload});
        const restore=new URL('/payment-return.html',location.origin);
        restore.hash='order='+orderToken;
        const detail=node('div');
        output.replaceChildren(copyField('Личная ссылка тестового заказа',restore.href),detail);
        code.input.value='';
        status.textContent='';
        await showTestOrder(detail,orderToken);
      } catch(error) {
        status.textContent=error.message;
      } finally {test.disabled=false;}
    });
    form.append(node('p','Тест Robokassa с вымышленными материалами. Списание и выдача чека отсутствуют.','story-muted'),test);
  }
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
      const [state,available]=await Promise.all([call('/manage',{token}),enabled()]);
      if(current!==sequence)return;
      dashboard(token,state,available,current);
    } catch(error) {
      if(current===sequence)statusPage(error.status===404?'missing':'unavailable');
    }
  }

  function dashboard(token,state,available,current,statusText='',recipientLink='') {
    if(current!==sequence)return;
    const block=message('Управление подарком','Личная ссылка открывает эту панель. Отправляй получателю только ссылку на подарок.');
    block.classList.add('publication-dashboard');
    if(!state.active) {
      const detail=state.state==='deleting'?'Доступ закрыт. Файлы удаляются из хранилища.':
        state.state==='removed'?'Подарок удалён.':'Срок хранения подарка закончился.';
      block.append(node('p',detail,'story-muted'),button('На главную',home));
      return;
    }
    const dates=node('dl','','publication-data');
    const deadlines=[
      ['Подарок хранится до',date(state.storageExpiresAt)],
      ['Доступ по ссылке',state.linkExpiresAt?'До '+date(state.linkExpiresAt):'Ссылка закрыта'],
    ];
    if(state.opensAt)deadlines.push(['Дата открытия',date(state.opensAt)]);
    for(const [label,value] of deadlines) {
      const item=node('div');
      item.append(node('dt',label),node('dd',value));
      dates.append(item);
    }
    block.append(dates);
    if(statusText) {
      const notice=statusLine();
      notice.classList.add('publication-notice');
      notice.textContent=statusText;
      notice.tabIndex=-1;
      block.append(notice);
      notice.focus();
    }

    async function update(action,body,success,status) {
      const controls=[...block.querySelectorAll('button:enabled,input:enabled,select:enabled')];
      for(const control of controls)control.disabled=true;
      status.textContent='Сохраняем изменения…';
      try {
        const next=await call('/manage/'+action,{token,method:'POST',body});
        dashboard(token,next,available,current,success,next.link||(action==='revoke'?'':recipientLink));
      } catch(error) {
        status.textContent=error.message;
      } finally {
        for(const control of controls)control.disabled=false;
      }
    }

    const limits=dayLimits(available);
    const panels=node('div','','publication-panels');
    const settings=node('form','','publication-card');
    const retention=dayField('Срок хранения',limits.storage,state.retentionDays);
    const downloads=field('Разрешить получателю скачивание','checkbox',state.downloads);
    const settingsStatus=statusLine();
    settings.append(node('h2','Хранение'),retention.wrap,
      node('p','Срок считается с даты публикации. Когда он истечёт, подарок и его файлы удалятся.','story-muted publication-help'),
      downloads.wrap,submitButton('Сохранить настройки'),settingsStatus);
    settings.addEventListener('submit',event=>{
      event.preventDefault();
      void update('settings',{retentionDays:Number(retention.input.value),downloads:downloads.input.checked},'Настройки сохранены.',settingsStatus);
    });

    const sharing=node('section','','publication-card');
    const days=dayField('Новый срок ссылки',Math.max(1,Math.min(limits.link,state.remainingStorageDays??state.retentionDays)));
    const linkStatus=statusLine();
    const linkBody=()=>({linkHours:Number(days.input.value)*HOURS_PER_DAY});
    const canUpdate=state.linkExpiresAt&&available?.canUpdateLink;
    sharing.append(node('h2','Ссылка получателя'),days.wrap,
      node('p','Срок начинается в момент сохранения или создания ссылки. Доступ закрывается не позднее окончания хранения.','story-muted publication-help'));
    if(canUpdate)sharing.append(button('Сохранить срок ссылки',()=>update('link',linkBody(),'Срок ссылки изменён. Получатель может открыть подарок по той же ссылке.',linkStatus),'story-button story-accent'));
    sharing.append(button('Создать новую ссылку',()=>{
      if(state.linkExpiresAt&&!window.confirm('Создать новую ссылку? Текущая сразу перестанет действовать.'))return;
      return update('rotate',linkBody(),state.linkExpiresAt?'Новая ссылка создана. Старая отозвана.':'Новая ссылка создана.',linkStatus);
    },canUpdate?'story-button':'story-button story-accent'));
    if(state.linkExpiresAt)sharing.append(button('Отозвать ссылку',()=>update('revoke',{},'Ссылка отозвана.',linkStatus)));
    if(recipientLink)sharing.append(copyField('Ссылка получателя',urlFor('published',recipientLink)));
    sharing.append(linkStatus);
    panels.append(settings,sharing);
    block.append(panels);

    const exports=node('section','','publication-card');
    exports.append(node('h2','Скачать подарок'));
    if(!state.opensAt||Date.parse(state.opensAt)<=Date.now())exports.append(exportButtons(token,true));
    else exports.append(node('p','Файлы для скачивания станут доступны после открытия подарка.','story-muted'));
    block.append(exports);
    const footer=node('div','','publication-footer');
    const deleteStatus=statusLine();
    footer.append(button('На главную',home),button('Удалить подарок',()=>{
      if(!window.confirm('Удалить подарок и связанные файлы из хранилища?'))return;
      return update('delete',{},'',deleteStatus);
    },'story-button publication-danger'),deleteStatus);
    block.append(footer);
  }

  return {recipient,manager,leave};
}

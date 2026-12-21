import {artSource, THEMES, matchesAnswer, safeLink, toUtc} from './scenarios.mjs';
import {motionTimeline,openCover,openEnvelope,revealDetail,revealPhoto,transitionScene} from './story-motion.mjs';

export function node(tag,text='',className='') {
  const element=document.createElement(tag);
  if(text) element.textContent=text;
  if(className) element.className=className;
  return element;
}

export function button(text,action,className='story-button') {
  const element=node('button',text,className);
  element.type='button';
  element.addEventListener('click',action);
  return element;
}

export function musicControl(src,volume=1) {
  const control=node('div','','story-music');
  const audio=node('audio');
  audio.controls=true;
  audio.preload='none';
  audio.src=src;
  audio.volume=Number.isFinite(volume)?Math.min(1,Math.max(0,volume)):1;
  audio.setAttribute('aria-label','Музыка подарка');
  const status=node('p','','story-music-status');
  status.setAttribute('role','status');
  const icon=node('span','','story-music-icon');
  icon.setAttribute('aria-hidden','true');
  icon.append(node('i'),node('i'),node('i'));
  const label=node('span','Включить музыку');
  const toggle=button('',async()=>{
    status.textContent='';
    if(!audio.paused) {audio.pause();return;}
    try {await audio.play();}
    catch(error) {
      if(error.name!=='AbortError'&&!audio.error)status.textContent='Не удалось включить музыку. Попробуй ещё раз.';
    }
  },'story-music-toggle');
  toggle.append(icon,label);
  const options=node('details','','story-music-options');
  const summary=node('summary','···');
  summary.setAttribute('aria-label','Настройки воспроизведения');
  options.append(summary,audio);
  const sync=()=>{
    control.dataset.playing=String(!audio.paused&&!audio.ended);
    label.textContent=control.dataset.playing==='true'?'Пауза музыки':'Включить музыку';
  };
  for(const event of ['play','pause','ended'])audio.addEventListener(event,sync);
  audio.addEventListener('error',()=>{
    sync();
    status.textContent='Музыка недоступна.';
    toggle.disabled=true;
    options.open=false;
  });
  control.append(toggle,options,status);
  return {control,audio};
}

export function artTile(art) {
  const element=node('img','','story-art');
  element.src=artSource(art);
  element.alt='';
  element.loading='lazy';
  element.decoding='async';
  return element;
}

const symbols={frame:'▧',ticket:'◇',book:'▤',flower:'✿',box:'🎁',letter:'✉',star:'✦',ball:'●'};
const addText=(host,text,className='story-text')=>{if(text) host.append(node('p',text,className));};
const count=(current,total)=>node('span',current+' / '+total,'story-count');

function visual(host,content,assetUrl,editing) {
  const pick=editing?.photo(content);
  if(!content.photo && !content.art && !content.caption && !pick) return;
  const figure=node('figure','','story-visual');
  const src=content.photo?assetUrl(content.photo):'';
  if(src) {
    const image=node('img');
    image.src=src;
    image.alt=content.caption?'':'Фото из подарка';
    image.addEventListener('error',()=>image.replaceWith(node('p','Фотография недоступна','story-muted')));
    figure.append(image);
  } else if(artSource(content.art)) figure.append(artTile(content.art));
  else if(content.photo) figure.append(node('p','Фотография недоступна','story-muted'));
  if(pick) {
    const control=button(figure.childNodes.length?'':'Добавить фотографию',pick,'studio-inline-photo');
    control.setAttribute('aria-label',content.photo?'Заменить фотографию в превью':'Добавить фотографию в превью');
    control.append(...figure.childNodes);
    figure.append(control);
  }
  if(content.caption||editing?.canText(content,'caption')) {
    const caption=node('figcaption',content.caption);
    editing?.text(caption,content,'caption');
    figure.append(caption);
  }
  if(figure.childNodes.length) host.append(figure);
}

function showArtwork(host,content,assetUrl) {
  if(content.photo || content.art) visual(host,content,assetUrl);
}

function envelopeArtwork(art) {
  const envelope=node('div','','story-envelope');
  envelope.setAttribute('aria-hidden','true');
  const letter=node('div','','story-envelope-letter');
  if(artSource(art))letter.append(artTile(art));
  envelope.append(
    node('div','','story-envelope-light'),
    node('div','','story-envelope-back'),
    letter,
    node('div','','story-envelope-pocket'),
    node('div','','story-envelope-flap'),
    node('span','✦','story-envelope-seal'),
  );
  return envelope;
}

export function motionEffect(host,type) {
  if(!['confetti','snow'].includes(type)) return;
  const backdrop=node('span','','story-particles story-particles-'+type);
  backdrop.setAttribute('aria-hidden','true');
  for(let i=0;i<16;i++) {
    const particle=node('i');
    particle.style.setProperty('--x',((i*37)%95+2)+'%');
    particle.style.setProperty('--d',(i%6)*.17+'s');
    particle.style.setProperty('--h',String((i*31+22)%360));
    backdrop.append(particle);
  }
  host.append(backdrop);
}

function formatDateTime(iso,zone) {
  return new Intl.DateTimeFormat('ru-RU',{dateStyle:'long',timeStyle:'short',timeZone:zone}).format(new Date(iso));
}

function saveCalendar(props,iso) {
  const escape=value=>String(value??'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[;,]/g,'\\$&');
  const utc=value=>value.replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
  const text=[
    'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//POSLANIE//Invite//RU','CALSCALE:GREGORIAN','BEGIN:VEVENT',
    'UID:'+crypto.randomUUID()+'@poslanie.store','DTSTAMP:'+utc(new Date().toISOString()),
    'DTSTART:'+utc(iso),'SUMMARY:'+escape(props.event),'LOCATION:'+escape(props.place),'DESCRIPTION:'+escape(props.text),
    'END:VEVENT','END:VCALENDAR','',
  ].join('\r\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/calendar;charset=utf-8'}));
  const link=node('a');
  link.href=url;
  link.download='poslanie.ics';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

function externalLink(label,value) {
  const href=safeLink(value);
  if(!href) return null;
  const link=node('a',label,'story-button');
  link.href=href;
  link.target='_blank';
  link.rel='noopener noreferrer';
  return link;
}

export function mountStoryPlayer(host,draft,{assetUrl=()=>'',demo=false,sceneId='',onExit=()=>{},onComplete=()=>{},exitLabel='',contextLabel='',openedGift=false,editing=null}={}) {
  const scenes=draft.scenes.filter(s=>(!s.hidden||editing) && (!openedGift || s.type!=='countdown')).filter(s=>!sceneId || s.id===sceneId);
  let index=0;
  let timer=0;
  const progress=editing?.progress??new Map();
  const shell=node('article','','story-player');
  const theme=THEMES.some(([id])=>id===draft.theme)?draft.theme:'ember';
  shell.classList.add('story-theme-'+theme);
  if(editing||draft.motion==='quiet' || (navigator.deviceMemory && navigator.deviceMemory<=2)) shell.classList.add('story-no-motion');
  const bar=node('div','','story-player-bar');
  bar.append(button(exitLabel||(demo?'← К шаблону':'← К редактору'),onExit),node('span',contextLabel||(demo?'Готовое демо':'Локальный предпросмотр'),'story-muted'));
  const stage=node('section','','story-stage');
  const nav=node('div','','story-controls');
  if(editing)shell.append(stage);
  else shell.append(bar,stage,nav);
  const track=editing?'':assetUrl(draft.musicAssetId);
  const music=track?musicControl(track,draft.musicVolume):null;
  const audio=music?.audio;
  if(music)bar.append(music.control);
  host.replaceChildren(shell);

  const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
  const detailMotions=new Set();
  let sceneMotion=null,openingMotion=null;
  const canAnimate=scene=>!motionPreference.matches&&!shell.classList.contains('story-no-motion')&&scene?.transition!=='none';

  function finishMotion(event) {
    if(!event.matches)return;
    for(const animation of detailMotions)animation.progress(1);
    sceneMotion?.progress(1);
    openingMotion?.progress(1);
  }
  motionPreference.addEventListener('change',finishMotion);

  function go(target) {
    sceneMotion?.progress(1);
    openingMotion?.kill();
    openingMotion=null;
    const previous=stage.querySelector('.story-scene-view');
    const transition=canAnimate(scenes[index])&&canAnimate(scenes[target])&&previous;
    const frame=transition?{left:previous.offsetLeft,top:previous.offsetTop,width:previous.offsetWidth}:null;
    const direction=Math.sign(target-index);
    index=target;
    const incoming=draw();
    if(frame&&incoming) {
      previous.classList.add('story-scene-outgoing');
      previous.inert=true;
      previous.setAttribute('aria-hidden','true');
      Object.assign(previous.style,{left:frame.left+'px',top:frame.top+'px',width:frame.width+'px'});
      const light=node('div','','story-scene-light');
      light.setAttribute('aria-hidden','true');
      stage.append(previous,light);
      const offset=scenes[index].transition==='slide'?direction*18:0;
      sceneMotion=transitionScene(motionTimeline(),{outgoing:previous,incoming,light,offset});
      sceneMotion.eventCallback('onComplete',()=>{
        previous.remove();
        light.remove();
        sceneMotion=null;
      }).play();
    }
    shell.scrollIntoView({block:'start',behavior:'instant'});
  }

  function replay() {
    progress.clear();
    if(audio) { audio.pause(); audio.currentTime=0; }
    go(0);
  }

  function draw(selector,photoDirection=0) {
    clearInterval(timer);
    timer=0;
    sceneMotion?.progress(1);
    for(const animation of detailMotions)animation.kill();
    detailMotions.clear();
    stage.replaceChildren();
    nav.replaceChildren();
    const scene=scenes[index];
    if(!scene) { stage.append(node('h3','Добавь сцену для просмотра.')); return; }
    if(!progress.has(scene.id)) progress.set(scene.id,{step:0,opened:new Set(),active:null,feedback:'',finished:false,before:true});
    const state=progress.get(scene.id);
    const props=scene.props;
    const heading=node('h2',scene.type==='opening'?draft.title:scene.title,'story-stage-heading');
    if(scene.type==='opening')editing?.text(heading,draft,'title');
    else editing?.text(heading,scene,'title');
    heading.tabIndex=-1;
    const body=node('div','','story-stage-body story-scene-'+scene.type);
    if(scene.transition==='none') body.classList.add('story-no-motion');
    const view=node('div','','story-scene-view');
    view.append(heading,body);
    stage.append(view);
    let next=true;
    let bypass='';
    function textField(parent,data,key,className='story-text',tag='p') {
      if(!data[key]&&!editing?.canText(data,key))return;
      const el=node(tag,data[key],className);
      editing?.text(el,data,key);
      parent.append(el);
    }
    const photo=(parent,data)=>visual(parent,data,assetUrl,editing);
    const hasMotion=()=>canAnimate(scene)&&view.isConnected&&!view.inert;
    function playDetail(animation) {
      detailMotions.add(animation);
      animation.eventCallback('onComplete',()=>detailMotions.delete(animation)).play();
    }
    function reveal(target,style) {
      if(hasMotion()&&target&&(!Array.isArray(target)||target.length)) {
        playDetail(revealDetail(motionTimeline(),target,style));
      }
    }

    function pager(items,render) {
      if(!items?.length) { addText(body,'Здесь пока нет содержимого.','story-muted'); return; }
      state.step=Math.min(state.step,items.length-1);
      const item=items[state.step];
      render(item);
      if(items.length>1) {
        const controls=node('div','','story-controls story-inner-controls');
        const prev=button('← Назад',()=>{state.step--;draw('.story-inner-controls button:first-child',-1);});
        const forward=button('Далее →',()=>{state.step++;draw('.story-inner-controls button:last-child',1);});
        prev.disabled=state.step===0;
        forward.disabled=state.step===items.length-1;
        controls.append(prev,count(state.step+1,items.length),forward);
        body.append(controls);
        next=forward.disabled || draft.navigation==='free';
      }
    }

    function revealItems(items,style,effect) {
      if(!items?.length) return;
      const group=node('div','','story-reveal-grid story-reveal-'+style);
      if(style==='tree' || style==='room') {
        const setting=node('div','','story-setting story-setting-'+style);
        setting.setAttribute('aria-hidden','true');
        setting.append(node('i'),node('i'),node('i'));
        body.append(setting);
      }
      for(const [i,item] of items.entries()) {
        const opened=state.opened.has(item.id);
        const symbol=symbols[item.symbol] || (style==='boxes'?'🎁':style==='awards'?'✦':'✧');
        const control=button(symbol+' '+(item.title||'Карточка '+(i+1)),()=>{
          state.opened.add(item.id);
          state.active=item.id;
          draw('.story-open-card');
        },'story-reveal-button');
        control.dataset.storyItem=item.id;
        control.setAttribute('aria-expanded',String(state.active===item.id));
        if(opened) control.classList.add('story-reveal-visited');
        if(THEMES.some(([id])=>id===item.color)) control.classList.add('story-theme-'+item.color);
        group.append(control);
      }
      body.append(group);
      if(!selector) {
        motionEffect(group,effect);
        reveal([...group.querySelectorAll('.story-reveal-button')],'cards');
      }
      const counter=node('p','Открыто '+state.opened.size+' из '+items.length,'story-muted');
      counter.setAttribute('role','status');
      body.append(counter);
      const active=items.find(item=>item.id===state.active);
      if(active) {
        const card=node('div','','story-inset story-open-card story-open-'+style);
        card.tabIndex=-1;
        textField(card,active,'title','','h3');
        photo(card,active);
        textField(card,active,'text');
        card.append(button('Закрыть карточку',()=>{state.active=null;draw('[data-story-item="'+active.id+'"]');}));
        body.append(card);
        const detail={boxes:'box',awards:'award',tree:'ornament',room:'ornament'};
        reveal(card,detail[style]||'paper');
      }
      next=state.opened.size>=items.length || draft.navigation==='free';
      if(!next) bypass='Пропустить к финалу';
    }

    function riddle(items) {
      if(!items?.length) return;
      state.step=Math.min(state.step,items.length-1);
      const item=items[state.step];
      body.append(count(state.step+1,items.length));
      textField(body,item.source||item,'question','','h3');
      if(state.finished) {
        const feedback=node('p','Ключ найден.','story-feedback');
        feedback.tabIndex=-1;
        body.append(feedback);
        reveal(feedback,'key');
        textField(body,item.source||item,'reward');
        photo(body,item);
      } else {
        const answer=value=>{
          state.finished=matchesAnswer(item,value);
          state.feedback=state.finished?'':item.hint||'Почти! Попробуй ещё раз.';
          draw(state.finished?'.story-feedback':'.story-answer-status');
        };
        if(item.mode==='text') {
          const form=node('form','','story-answer');
          const input=node('input');
          input.maxLength=100;
          input.setAttribute('aria-label','Напиши ответ');
          const submit=node('button','Проверить','story-button');
          form.append(input,submit);
          form.addEventListener('submit',event=>{event.preventDefault();answer(input.value);});
          body.append(form);
        } else {
          const choices=node('div','','story-controls story-choice');
          for(const option of item.options) choices.append(button(option.label,()=>answer(option.id)));
          body.append(choices);
        }
        const feedback=node('p',state.feedback,'story-answer-status story-muted');
        feedback.setAttribute('role','status');
        feedback.tabIndex=-1;
        body.append(feedback);
        if(state.feedback)reveal(feedback,'calm');
        if(item.hint && state.feedback!==item.hint) body.append(button('Подсказка',()=>{state.feedback=item.hint;draw('.story-answer-status');}));
      }
      const advance=()=>{state.step++;state.finished=false;state.feedback='';draw();};
      const last=state.step===items.length-1;
      if(!last && (state.finished || item.skip)) body.append(button(state.finished?'Следующая загадка':'Пропустить загадку',advance));
      next=last && state.finished;
      if(!next) bypass='Продолжить к подарку';
    }

    switch(scene.type) {
      case 'opening': {
        body.classList.add('story-opening','story-cover-'+props.style);
        if(editing)textField(body,draft,'recipient','story-dedication');
        else if(draft.recipient) addText(body,'Для '+draft.recipient,'story-dedication');
        if(props.style==='envelope') {
          body.append(envelopeArtwork(props.art));
          if(props.photo||editing)photo(body,props);
          else addText(body,props.caption,'story-muted');
        } else if(editing)photo(body,props);
        else showArtwork(body,props,assetUrl);
        textField(body,props,'text');
        if(props.createdOn) addText(body,'Создана '+props.createdOn.split('-').reverse().join('.'),'story-muted');
        if(editing)textField(body,draft,'sender','story-muted');
        else if(draft.sender) addText(body,'От '+draft.sender,'story-muted');
        break;
      }
      case 'chapter': {
        if(props.since) {
          const today=new Date().toLocaleDateString('sv-SE');
          const days=Math.round((Date.parse(today)-Date.parse(props.since))/86400000);
          if(Number.isFinite(days) && days>=0) addText(body,'Дней с первой встречи: '+days,'story-muted');
        }
        pager(props.items,item=>{textField(body,item,'title','','h3');photo(body,item);textField(body,item,'text');});
        break;
      }
      case 'letter':
        pager(props.items,item=>{textField(body,item,'text','story-text story-letter');photo(body,item);});
        reveal(body.querySelector('.story-letter'),props.tempo==='calm'?'calm':'paper');
        break;
      case 'gallery':
        pager(props.items,item=>photo(body,item));
        break;
      case 'cards':
        revealItems(props.items,props.style);
        break;
      case 'hotspots':
        revealItems(props.items,props.space,props.effect);
        break;
      case 'riddle':
        riddle(props.items);
        break;
      case 'candles': {
        const amount=props.count||5;
        const cake=node('div','','story-cake story-cake-'+props.cake+' story-theme-'+props.color);
        const row=node('div','','story-candle-row');
        const extinguish=(i)=>{
          const targets=i===null?Array.from({length:amount},(_,index)=>index):[i];
          state.justExtinguished=targets.filter(index=>!state.opened.has(index));
          if(!state.justExtinguished.length)return;
          for(const index of state.justExtinguished)state.opened.add(index);
          state.justFinished=state.opened.size===amount;
          draw(state.opened.size===amount?'.story-wishes':'[data-candle="'+((i+1)%amount)+'"]');
        };
        for(let i=0;i<amount;i++) {
          const flame=button('',()=>extinguish(i),'story-candle');
          flame.dataset.candle=String(i);
          flame.setAttribute('aria-label',(state.opened.has(i)?'Погашена свеча ':'Задуть свечу ')+(i+1));
          flame.setAttribute('aria-pressed',String(state.opened.has(i)));
          flame.append(node('i'));
          if(hasMotion()&&state.justExtinguished?.includes(i)) {
            const smoke=node('span','','story-candle-smoke');
            smoke.setAttribute('aria-hidden','true');
            flame.append(smoke);
          }
          row.append(flame);
        }
        state.justExtinguished=null;
        cake.append(row,node('div',props.age?String(props.age):''));
        body.append(cake);
        next=state.opened.size===amount;
        if(!next) body.append(button('Задуть все свечи',()=>extinguish(null),'story-button story-accent'));
        else {
          const wishes=node('div','','story-wishes');
          wishes.tabIndex=-1;
          if(state.justFinished) { motionEffect(wishes,'confetti');state.justFinished=false; }
          for(const item of props.items) textField(wishes,item,'text');
          body.append(wishes);
          reveal([...wishes.querySelectorAll('.story-text')],'finale');
        }
        break;
      }
      case 'scratch': {
        const wrapper=node('div','','story-window story-theme-'+props.color);
        if(state.finished)wrapper.classList.add('story-window-open');
        photo(wrapper,props);
        body.append(wrapper);
        const openWindow=()=>{state.finished=true;draw('.story-wishes');};
        if(!state.finished) {
          textField(body,props,'text','story-muted');
          const canvas=node('canvas');
          canvas.width=360;
          canvas.height=216;
          canvas.setAttribute('aria-hidden','true');
          wrapper.append(canvas);
          mountFrost(canvas,openWindow);
          body.append(button('Открыть окно',openWindow,'story-button story-accent'));
        } else {
          const wishes=node('div','','story-wishes');
          wishes.tabIndex=-1;
          for(const item of props.items) textField(wishes,item,'text');
          body.append(wishes,button('Повторить эффект',()=>{state.finished=false;draw();}));
          reveal([...wishes.querySelectorAll('.story-text')],'thaw');
        }
        next=state.finished;
        break;
      }
      case 'countdown': {
        addText(body,'Демонстрация отсчёта','story-muted');
        textField(body,props,'text');
        const date=toUtc(props.localTime,props.timeZone);
        if(date) {
          addText(body,formatDateTime(date,props.timeZone)+' · '+props.timeZone);
          const time=node('p','','story-timer');
          time.tabIndex=-1;
          body.append(time);
          const tick=()=>{
            const seconds=Math.max(0,Math.ceil((Date.parse(date)-Date.now())/1000));
            const parts=[Math.floor(seconds/86400),Math.floor(seconds%86400/3600),Math.floor(seconds%3600/60),seconds%60];
            time.textContent=state.before && seconds>0 ? parts[0]+' д · '+parts.slice(1).map(n=>String(n).padStart(2,'0')).join(':') : 'Можно открыть послание';
          };
          tick();
          if(!state.before||Date.parse(date)<=Date.now()) {
            time.classList.add('story-timer-ready');
            reveal(time,'key');
          }
          if(state.before && Date.parse(date)>Date.now()) timer=setInterval(()=>{
            if(Date.parse(date)<=Date.now()) draw();
            else tick();
          },1000);
        }
        body.append(button(state.before?'Показать момент открытия':'Показать ожидание',()=>{state.before=!state.before;draw('.story-timer');}));
        next=!state.before || !date || Date.parse(date)<=Date.now();
        if(!next) bypass='Открыть в деморежиме';
        break;
      }
      case 'invitation': {
        const ticket=node('section','','story-ticket');
        textField(ticket,props,'event','','h3');
        const iso=toUtc(props.localTime,props.timeZone);
        const date=iso?formatDateTime(iso,props.timeZone):'';
        addText(ticket,date);
        textField(ticket,props,'place');
        textField(ticket,props,'text');
        const link=externalLink('Открыть ссылку события',props.link);
        if(link) ticket.append(link);
        const status=node('p','','story-muted');
        status.setAttribute('role','status');
        if(props.copy) ticket.append(button('Копировать детали',async()=>{
          const details=[props.event,date,props.place,props.text,safeLink(props.link)].filter(Boolean).join('\n');
          try { await navigator.clipboard.writeText(details);status.textContent='Детали скопированы.'; }
          catch { status.textContent=details; }
        }));
        if(props.calendar && iso) ticket.append(button('Добавить в календарь',()=>saveCalendar(props,iso)));
        ticket.append(status);
        body.append(ticket);
        break;
      }
      case 'finale': {
        if(!editing)onComplete();
        body.classList.add('story-finale','story-effect-'+props.effect);
        if(draft.recipient) addText(body,draft.recipient,'story-dedication');
        photo(body,props);
        textField(body,props,'text','story-text story-letter');
        if(draft.sender) addText(body,'С теплом, '+draft.sender,'story-muted');
        if(props.credits) {
          const credits=node('details','','story-credits');
          credits.append(node('summary','Титры'),node('p',props.credits));
          body.append(credits);
        }
        const link=externalLink(props.action,props.link);
        if(link) body.append(link);
        if(!state.visited) { motionEffect(body,props.effect);state.visited=true; }
        reveal([...body.querySelectorAll('.story-dedication,.story-letter')],'finale');
        break;
      }
      case 'custom': {
        body.classList.add('story-effect-'+props.effect);
        if(props.layout==='gallery') pager(props.items,item=>photo(body,item));
        else if(props.layout==='question') riddle([{...props,mode:'choice',skip:true,source:props}]);
        else if(props.layout==='hidden' && !state.finished) {
          body.append(button('Раскрыть карточку',()=>{state.finished=true;draw();},'story-button story-accent'));
          next=false;
          bypass='Пропустить сцену';
        } else {
          if(props.layout==='photo') photo(body,props);
          textField(body,props,'text','story-text story-letter');
          reveal(body.querySelector('.story-letter'),props.layout==='hidden'?'box':'paper');
          motionEffect(body,props.effect);
        }
        break;
      }
    }

    if(index>0) nav.append(button('← К предыдущей сцене',()=>go(index-1)));
    if(scenes.length>1) nav.append(count(index+1,scenes.length));
    if(index<scenes.length-1) {
      if(next) nav.append(button(scene.button || (scene.type==='opening'?'Открыть подарок':'Следующая сцена →'),event=>{
        if(openingMotion)return;
        if(scene.type!=='opening'||!canAnimate(scene)) {go(index+1);return;}
        const artwork=body.querySelector(props.style==='poster'?'.story-visual':'.story-visual img');
        const envelope=body.querySelector('.story-envelope');
        if(!envelope&&!artwork) {go(index+1);return;}
        event.currentTarget.setAttribute('aria-disabled','true');
        const timeline=motionTimeline();
        openingMotion=envelope?openEnvelope(timeline,envelope):openCover(timeline,artwork,props.style);
        openingMotion.eventCallback('onComplete',()=>{
          openingMotion=null;
          go(index+1);
        }).play();
      },'story-button story-accent'));
      else if(bypass || scene.optional) nav.append(button(bypass || 'Пропустить сцену',()=>go(index+1)));
    } else {
      const label=draft.templateId==='birthday-candles'?'Зажечь свечи снова':'Посмотреть снова';
      nav.append(button(label,replay,'story-button story-accent'));
    }
    const focus=selector?body.querySelector(selector):null;
    if(focus&&!focus.disabled)focus.focus({preventScroll:true});
    else if(!editing)heading.focus({preventScroll:true});
    if(scene.type!=='opening'||props.style==='envelope') {
      for(const image of body.querySelectorAll('.story-visual img')) {
        const animate=()=>{
          if(!hasMotion()||!image.naturalWidth)return;
          playDetail(revealPhoto(motionTimeline(),image,photoDirection));
        };
        if(image.complete)animate();
        else image.addEventListener('load',animate,{once:true});
      }
    }
    return view;
  }
  draw();
  return ()=>{
    clearInterval(timer);
    motionPreference.removeEventListener('change',finishMotion);
    sceneMotion?.kill();
    openingMotion?.kill();
    for(const animation of detailMotions)animation.kill();
    detailMotions.clear();
    audio?.pause();
    host.replaceChildren();
  };
}

function mountFrost(canvas,reveal) {
  const ctx=canvas.getContext('2d');
  if(!ctx) {canvas.remove();return;}
  const width=canvas.width,height=canvas.height;
  const gradient=ctx.createLinearGradient(0,0,width,height);
  gradient.addColorStop(0,'#e4f0ff');
  gradient.addColorStop(.55,'#8da7bd');
  gradient.addColorStop(1,'#e1ebf2');
  ctx.fillStyle=gradient;
  ctx.fillRect(0,0,width,height);
  ctx.strokeStyle='#ffffff91';
  for(let i=0;i<36;i++) {
    const x=(i*67)%width,y=(i*39)%height;
    ctx.beginPath();ctx.moveTo(x-15,y-20);ctx.lineTo(x,y);ctx.lineTo(x+7,y-14);ctx.stroke();
  }
  ctx.globalCompositeOperation='destination-out';
  const cells=new Set();
  let active=null,last=null;
  function paint(event) {
    if(active!==event.pointerId) return;
    const bounds=canvas.getBoundingClientRect();
    const x=(event.clientX-bounds.left)*width/bounds.width;
    const y=(event.clientY-bounds.top)*height/bounds.height;
    const a=last||{x,y};
    const steps=Math.max(1,Math.ceil(Math.hypot(x-a.x,y-a.y)/12));
    for(let i=0;i<=steps;i++) {
      const px=a.x+(x-a.x)*i/steps,py=a.y+(y-a.y)*i/steps;
      ctx.beginPath();ctx.arc(px,py,21,0,Math.PI*2);ctx.fill();
      for(let col=0;col<18;col++) for(let row=0;row<11;row++) {
        if(Math.hypot(col*20+10-px,row*20+8-py)<21) cells.add(row*18+col);
      }
    }
    last={x,y};
    if(cells.size>=119) {active=null;reveal();}
  }
  canvas.addEventListener('pointerdown',event=>{
    active=event.pointerId;last=null;canvas.setPointerCapture(event.pointerId);paint(event);
  });
  canvas.addEventListener('pointermove',paint);
  for(const name of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(name,()=>{active=null;last=null;});
}

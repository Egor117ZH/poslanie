import {
  SCENARIOS,CATEGORIES,SCHEMES,SCENES,THEMES,LIMITS,entry,newScene,createDraft,sampleDraft,resolveArt,
  validateDraft,sceneFields,moveScene,duplicateScene,draftAssets,toUtc,
} from './scenarios.mjs';
import {node,button,artTile,mountStoryPlayer,musicControl} from './story-player.mjs';
import {readStory,saveStory,prepareAsset,fileHints} from './story-storage.mjs';
import {offerPublication} from './publication.mjs';

const settings=[
  {key:'title',label:'Название подарка',max:100},
  {key:'recipient',label:'Имя получателя',max:80},
  {key:'sender',label:'Имя отправителя',max:80},
  {key:'theme',label:'Тема оформления',kind:'select',options:THEMES},
  {key:'motion',label:'Анимации',kind:'select',options:[['normal','Плавные переходы'],['quiet','Спокойный режим']]},
  {key:'navigation',label:'Темп истории',kind:'select',options:[['guided','По порядку'],['free','Можно продолжить раньше']]},
  {key:'musicAssetId',label:'Музыка',kind:'audio'},
];
const advancedKeys=new Set(['style','tempo','createdOn','since','space','effect','color','symbol','correct','skip','cake','timeZone','copy','calendar','art','credits']);
const basicScene=[{key:'title',label:'Название сцены',max:100}];
const volumeOf=draft=>Number.isFinite(draft.musicVolume)?Math.min(1,Math.max(0,draft.musicVolume)):1;
const listActions=(name)=>{
  const group=node('div','','story-mini-actions');
  group.setAttribute('aria-label',name);
  return group;
};

export function mountStoryStudio(catalog,workspace,{show,home}) {
  let draft=null,assets=new Map(),revision=0,stopped=null,liveStop=null,editorAudio=null;
  let activeId='',structure=false,confirmed=false,advancedOpen=false,returnScroll=0,comingBack=false;
  let refreshPreview=null,refreshChrome=null,bindings=new WeakMap(),inlineFields=new WeakMap();
  const progress=new Map();
  const pendingMedia=new WeakMap();
  let queue=Promise.resolve(), saveTimer=0, saveGeneration=0, draftGeneration=0;
  let statusText='', statusElement=null, dragIndex=null;
  const urls=new Map();
  const restored=readStory().then(saved=>{
    revision=saved.revision;
    if(saved.draft?.version===1 && Array.isArray(saved.draft.scenes) && saved.draft.scenes.every(s=>s && Object.hasOwn(SCENES,s.type) && s.props)) {
      draft=saved.draft;
      assets=saved.assets;
      structure=draft.templateId==='custom'||draft.structure===true;
      resume.hidden=false;
    }
  }).catch(()=>{statusText='Локальное хранилище недоступно. Черновик можно редактировать в этой вкладке.';});

  function focusHeader() {
    const title=workspace.querySelector('h2');
    if(title) {title.tabIndex=-1;title.focus({preventScroll:true});}
  }

  function showStatus(text) {
    statusText=text;
    if(statusElement?.isConnected) statusElement.textContent=text;
  }

  function persist(immediate=false) {
    if(!draft) return;
    clearTimeout(saveTimer);
    if(immediate) showStatus('Сохраняю черновик…');
    const generation=++saveGeneration;
    const run=()=>{
      saveTimer=0;
      const snapshot=structuredClone(draft);
      const gate=snapshot.scenes.find(scene=>scene.type==='countdown'&&!scene.hidden);
      snapshot.openAtUtc=gate?toUtc(gate.props.localTime,gate.props.timeZone):null;
      snapshot.timeZone=gate?.props.timeZone??null;
      const media=new Map(assets);
      queue=queue.then(async()=>{
        revision=await saveStory(snapshot,media,revision);
        if(generation===saveGeneration) showStatus('Черновик сохранён в этом браузере.');
      }).catch(error=>{
        if(generation===saveGeneration) showStatus(error?.name==='QuotaExceededError'?'В браузере закончилось место для черновика.':error?.message?.startsWith('Черновик менялся')?error.message:'Не удалось сохранить черновик в браузере.');
      });
    };
    if(immediate) run();else saveTimer=setTimeout(run,180);
  }

  function changed(refresh=false) {
    confirmed=false;
    draft.confirmed=false;
    draft.previewed=false;
    showStatus('Черновик сохраняется…');
    persist();
    if(refresh) editor(false);
    else refreshChrome?.();
  }

  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden' && draft && saveTimer) persist(true);
  });

  function leave() {
    stopped?.();
    stopped=null;
    liveStop?.();
    liveStop=null;
    editorAudio?.pause();
    editorAudio=null;
    refreshPreview=null;
    refreshChrome=null;
    statusElement=null;
  }

  function assetUrl(id) {
    if(!assets.has(id)) return '';
    if(!urls.has(id)) urls.set(id,URL.createObjectURL(assets.get(id).blob));
    return urls.get(id);
  }

  function pruneAssets() {
    const ids=draftAssets(draft);
    for(const id of assets.keys()) if(!ids.has(id)) {
      if(urls.has(id)) URL.revokeObjectURL(urls.get(id));
      urls.delete(id);
      assets.delete(id);
    }
  }

  function activate() {
    leave();
    show();
    workspace.replaceChildren();
  }

  function banner(title,description) {
    const header=node('header','','story-workspace-header');
    const copy=node('div');
    copy.append(node('h2',title));
    if(description) copy.append(node('p',description,'story-muted'));
    header.append(copy);
    workspace.append(header);
    return header;
  }

  function renderCatalog() {
    const header=node('div','','story-catalog-header');
    header.append(node('h2','Выбери историю'));
    const tabs=node('div','','story-controls story-category-tabs');
    for(const category of CATEGORIES) tabs.append(button(category.name,()=>{
      const group=document.getElementById('story-category-'+category.id);
      group.scrollIntoView({block:'start'});
      group.querySelector('h3').focus({preventScroll:true});
    }));
    header.append(tabs);
    catalog.replaceChildren(header);
    for(const category of CATEGORIES) {
      const group=node('section','','story-category');
      group.id='story-category-'+category.id;
      const title=node('h3',category.name);
      title.tabIndex=-1;
      const cards=node('div','','story-card-grid');
      for(const preset of Object.values(SCENARIOS).filter(s=>s.category===category.id)) {
        const card=button('',()=>openDemo(preset.id),'story-template story-theme-'+preset.theme);
        card.dataset.scenario=preset.id;
        card.append(artTile(preset.art));
        const text=node('span','','story-template-text');
        text.append(node('strong',preset.name),node('span',preset.description),node('small','Открыть демо ↗'));
        card.append(text);
        cards.append(card);
      }
      group.append(title,cards);
      catalog.append(group);
    }
    const custom=node('div','','story-catalog-custom');
    const text=node('div');
    text.append(node('h3','Свой сценарий'),node('p','Собери подарок из глав, писем, загадок и других сцен.'));
    custom.append(text,button('Создать свой сценарий',schemes,'story-button story-accent'),resume);
    catalog.append(custom);
  }

  const resume=button('Продолжить черновик',async()=>{
    await restored;
    if(draft) editor(true);
  });
  resume.hidden=true;

  function openDemo(id,play=true) {
    const preset=Object.hasOwn(SCENARIOS,id)?SCENARIOS[id]:null;
    if(!preset) return false;
    activate();
    if(location.hash!=='#demo='+id)history.pushState(null,'','#demo='+id);
    const header=banner(preset.name,preset.description);
    const actions=node('div','','story-controls');
    actions.append(button('← К каталогу',home),button('Создать такой',()=>begin(id),'story-button story-accent'));
    if(!play) actions.append(button('Смотреть демо',()=>openDemo(id)));
    header.append(actions);
    if(play) {
      const player=node('div');
      workspace.append(player);
      stopped=mountStoryPlayer(player,sampleDraft(id),{demo:true,onExit:()=>openDemo(id,false)});
    } else focusHeader();
    return true;
  }

  function schemes() {
    activate();
    const header=banner('Свой сценарий','Выбери основу. Потом сцены можно редактировать и менять местами.');
    header.append(button('← К каталогу',home));
    const grid=node('div','','story-scheme-grid');
    for(const scheme of SCHEMES) {
      const card=button('',()=>begin('custom',scheme.id),'story-scheme');
      card.dataset.scheme=scheme.id;
      card.append(node('strong',scheme.name),node('span',scheme.id==='blank'?'Пустая сцена и финал':scheme.sources.map(type=>SCENES[type].name).join(' → ')));
      grid.append(card);
    }
    workspace.append(grid);
    focusHeader();
  }

  async function begin(id,scheme) {
    await restored;
    if(draft && !window.confirm('Начать новый черновик вместо сохранённого?')) return;
    clearTimeout(saveTimer);
    draftGeneration++;
    draft=createDraft(id,scheme);
    confirmed=false;
    structure=id==='custom';
    activeId='';
    advancedOpen=false;
    progress.clear();
    resume.hidden=false;
    pruneAssets();
    persist(true);
    editor(true);
  }

  function mediaField(field,data,container) {
    const input=node('input');
    input.type='file';
    input.accept=field.kind==='image'?'image/jpeg,image/png,image/webp':'audio/mpeg,audio/wav,audio/ogg';
    const label=node('div','','story-field story-media');
    input.hidden=true;
    input.setAttribute('aria-label',field.label);
    const previous=data[field.key];
    const noun=field.kind==='image'?'фотографию':'музыку';
    const picker=button((previous?'Заменить ':'Добавить ')+noun,()=>input.click());
    label.append(node('span',field.label),input,picker,node('small',fileHints[field.kind]));
    bind(data,field.key,{field,input,picker});
    picker.dataset.editorField='pick-'+input.dataset.editorField;
    const status=node('p','','story-muted');
    status.setAttribute('role','status');
    container.append(label,status);
    if(previous) {
      const preview=node('div','','story-field-preview');
      const asset=assets.get(previous);
      if(field.kind==='image' && asset) {
        const img=node('img');
        img.alt='Фото в черновике';
        img.src=assetUrl(previous);
        preview.append(img);
      }
      preview.append(node('span',asset?.name||'Файл недоступен'),button('Убрать файл',()=>{
        pendingMedia.delete(data);
        data[field.key]='';
        pruneAssets();
        changed(true);
      }));
      container.append(preview);
    }
    input.addEventListener('change',async()=>{
      const file=input.files[0];
      if(!file) return;
      const active=draftGeneration;
      const request=Symbol();
      pendingMedia.set(data,request);
      input.disabled=true;
      picker.disabled=true;
      status.textContent='Проверяю файл…';
      try {
        const asset=await prepareAsset(file,field.kind);
        if(active!==draftGeneration||pendingMedia.get(data)!==request||!refreshChrome||!containsData(draft,data))return;
        const replaced=data[field.key];
        const used=[...draftAssets(draft)].reduce((bytes,id)=>bytes+(id===replaced?0:assets.get(id)?.blob.size||0),0);
        if(used+asset.blob.size>LIMITS.mediaBytes) throw new Error('В подарке уже 36 МБ медиа. Удали один из файлов.');
        const id=crypto.randomUUID();
        assets.set(id,asset);
        data[field.key]=id;
        pruneAssets();
        changed(true);
        showStatus('Файл добавлен. Черновик сохраняется…');
      } catch(error) {
        status.textContent=error.message||'Не удалось обработать файл.';
      } finally {
        if(pendingMedia.get(data)===request)pendingMedia.delete(data);
        input.disabled=false;picker.disabled=false;input.value='';
      }
    });
  }

  function containsData(value,target) {
    if(value===target)return true;
    return value!==null&&typeof value==='object'&&Object.values(value).some(child=>containsData(child,target));
  }

  function itemList(field,data,container) {
    const group=node('fieldset','','story-item-list');
    const items=data[field.key]??(data[field.key]=[]);
    group.append(node('legend',field.label+' · '+items.length+' из '+field.max));
    for(const [i,item] of items.entries()) {
      const fieldset=node('fieldset','','story-item');
      fieldset.append(node('legend',field.label+' '+(i+1)));
      const actions=listActions('Порядок элемента');
      const up=button('↑ Выше',()=>moveItem(-1));
      const down=button('↓ Ниже',()=>moveItem(1));
      up.disabled=i===0;
      down.disabled=i===items.length-1;
      actions.append(up,down,button('Удалить',()=>{
        const filled=Object.entries(item).some(([key,value])=>!['id','kind','symbol','correct','mode','skip','color'].includes(key) && typeof value==='string' && value.trim());
        if(filled && !window.confirm('Удалить этот элемент и его содержимое?')) return;
        items.splice(i,1);
        pruneAssets();
        changed(true);
      }));
      fieldset.append(actions);
      buildFields(fieldset,field.fields,item);
      group.append(fieldset);
      function moveItem(delta) {
        if(!items[i+delta]) return;
        [items[i],items[i+delta]]=[items[i+delta],items[i]];
        changed(true);
      }
    }
    const add=button('Добавить: '+field.label,()=>{
      if(items.length>=field.max) return;
      items.push(entry(field.create(items.length)));
      changed(true);
    });
    add.disabled=items.length>=field.max;
    group.append(add);
    container.append(group);
  }

  function bind(data,key,record) {
    if(!bindings.has(data))bindings.set(data,new Map());
    bindings.get(data).set(key,record);
    record.input.dataset.editorField=(data.id||((data===draft)?'gift':'props'))+'-'+key;
  }

  function buildFields(container,fields,data,mode='basic') {
    for(const field of fields) {
      if(field.when && !field.when(data)) continue;
      if(field.kind==='list') {
        if(mode==='basic')itemList(field,data,container);
        else for(const [index,item] of (data[field.key]||[]).entries()) {
          const subset=node('fieldset','','story-item');
          buildFields(subset,field.fields,item,'advanced');
          if(subset.childElementCount) {
            subset.prepend(node('legend',field.label+' '+(index+1)));
            container.append(subset);
          }
        }
        continue;
      }
      if(mode==='basic'&&advancedKeys.has(field.key)||mode==='advanced'&&!advancedKeys.has(field.key))continue;
      if(['image','audio'].includes(field.kind)) {mediaField(field,data,container);continue;}
      const label=node('label','','story-field');
      label.append(node('span',field.label));
      const control=node(field.kind==='textarea'?'textarea':field.kind==='select'?'select':'input');
      if(field.kind==='textarea') {
        control.rows=3;
      } else if(field.kind==='select') {
        control.setAttribute('aria-label',field.label);
        for(const [value,name] of field.options) {
          const option=node('option',name);
          option.value=value;
          control.append(option);
        }
      } else {
        control.type=field.kind||'text';
      }
      if(field.kind==='checkbox') {
        label.classList.add('story-check');
        control.checked=data[field.key]===true;
      } else {
        if(field.kind==='number') {control.min=String(field.min);control.max=String(field.max);}
        else if(field.max) control.maxLength=field.max;
        control.value=field.key==='art'?resolveArt(data[field.key]):data[field.key]??'';
      }
      control.addEventListener(['select','checkbox'].includes(field.kind)?'change':'input',()=>{
        if(field.kind==='checkbox') data[field.key]=control.checked;
        else if(field.kind==='number') data[field.key]=control.value===''?0:Number(control.value);
        else data[field.key]=control.value;
        if(field.key==='optional'&&!data.optional)data.hidden=false;
        const conditional=(field.kind==='select'&&fields.some(candidate=>candidate.when))||field.key==='optional';
        const inline=inlineFields.get(data)?.get(field.key);
        changed(conditional);
        if(!conditional) {
          if(inline?.isConnected) {
            inline.value=control.value;
            inline.dispatchEvent(new Event('studio-fit'));
          }
          else refreshPreview?.();
        }
      });
      bind(data,field.key,{field,input:control});
      label.append(control);
      container.append(label);
    }
  }

  function showPlayer(id='') {
    persist(true);
    returnScroll=window.scrollY;
    activate();
    banner(draft.title||'Мой подарок',id?'Предпросмотр отдельной сцены':'Как увидит получатель');
    const player=node('div');
    workspace.append(player);
    stopped=mountStoryPlayer(player,draft,{
      assetUrl,sceneId:id,onExit:()=>{
        comingBack=true;
        editor(false);
        workspace.querySelector('.studio-watch').focus({preventScroll:true});
        window.scrollTo({top:returnScroll,behavior:'instant'});
      },
      onComplete:()=>{if(!id&&!draft.previewed){draft.previewed=true;persist(true);}},
    });
  }

  function selectedScene() {
    return draft.scenes.find(scene=>scene.id===activeId)||draft.scenes[0];
  }

  function selectScene(scene,focus=false) {
    if(!scene)return;
    activeId=scene.id;
    editor(false);
    if(focus)workspace.querySelector('.studio-card[aria-current="true"]')?.focus({preventScroll:true});
  }

  function sceneLabel(scene) {return scene.title||SCENES[scene.type].name;}

  function editor(focus) {
    if(!draft)return;
    const former=comingBack?null:document.activeElement?.dataset.editorField;
    const scroll=window.scrollY;
    comingBack=false;
    activate();
    bindings=new WeakMap();
    inlineFields=new WeakMap();
    if(location.hash.startsWith('#demo='))history.replaceState(null,'',location.pathname+location.search);
    const scene=selectedScene();
    if(scene)activeId=scene.id;
    const index=draft.scenes.indexOf(scene);

    const studio=node('div','','studio-shell');
    const top=node('header','','studio-top');
    const heading=node('h2','Конструктор подарка');
    const topActions=node('div','','story-controls');
    const watch=button('Смотреть подарок',()=>showPlayer(),'story-button story-accent studio-watch');
    topActions.append(button('← К каталогу',()=>{persist(true);home();}),watch);
    top.append(heading,topActions);

    const layout=node('div','','studio-workspace');
    const pages=node('aside','','studio-pages');
    const sidebarTitle=node('h3','Страницы');
    const pageList=node('div','','studio-page-list');
    const addBlock=node('div','','studio-add');
    const add=button('Добавить слайд',()=>{
      menu.hidden=!menu.hidden;
      add.setAttribute('aria-expanded',String(!menu.hidden));
      if(!menu.hidden)menu.querySelector('button')?.focus({preventScroll:true});
    });
    add.setAttribute('aria-expanded','false');
    add.disabled=draft.scenes.length>=LIMITS.scenes;
    const menu=node('div','','studio-add-menu');
    menu.hidden=true;
    for(const [type,definition] of Object.entries(SCENES)) {
      if(['opening','finale','countdown'].includes(type)&&draft.scenes.some(s=>s.type===type))continue;
      menu.append(button(definition.name,()=>{
        if(draft.scenes.length>=LIMITS.scenes)return;
        const next=newScene(type);
        const length=draft.scenes.length;
        const end=draft.scenes.at(-1)?.type==='finale'?length-1:length;
        const at=type==='opening'?0:type==='finale'?length:type==='countdown'?Number(draft.scenes[0]?.type==='opening'):end;
        draft.scenes.splice(at,0,next);
        structure=draft.structure=true;
        activeId=next.id;
        changed(true);
        workspace.querySelector('.studio-card[aria-current="true"]')?.focus({preventScroll:true});
      }));
    }
    addBlock.append(add,menu);
    pages.append(sidebarTitle,pageList,addBlock);

    const music=node('section','','studio-music');
    mediaField(settings.at(-1),draft,music);
    const track=assetUrl(draft.musicAssetId);
    if(track) {
      const playback=musicControl(track,volumeOf(draft));
      editorAudio=playback.audio;
      const label=node('label','','story-field');
      label.append(node('span','Громкость музыки'));
      const level=node('input');
      level.type='range';level.min='0';level.max='100';level.value=String(Math.round(volumeOf(draft)*100));
      level.addEventListener('input',()=>{
        draft.musicVolume=Number(level.value)/100;
        try {playback.audio.volume=draft.musicVolume;} catch {}
        changed();
      });
      playback.audio.addEventListener('volumechange',()=>{
        if(!playback.audio.muted&&volumeOf(draft)!==playback.audio.volume) {
          draft.musicVolume=playback.audio.volume;
          level.value=String(Math.round(draft.musicVolume*100));
          changed();
        }
      });
      label.append(level);
      music.append(playback.control,label);
    }
    pages.append(music);

    const center=node('section','','studio-center');
    center.append(node('h3','Живой предпросмотр'));
    const live=node('div','','studio-live');
    center.append(live);
    const controls=node('div','','story-controls studio-preview-nav');
    const previous=button('← Назад',()=>selectScene(draft.scenes[index-1]));
    const next=button('Далее →',()=>selectScene(draft.scenes[index+1]));
    previous.disabled=index<=0;
    next.disabled=index<0||index>=draft.scenes.length-1;
    controls.append(previous,node('span',scene?String(index+1)+' / '+draft.scenes.length:'0 / 0','story-count'),next);
    center.append(controls);

    const inspector=node('aside','','studio-inspector');
    const inspectorTitle=node('h3',scene?sceneLabel(scene):'Настройки подарка');
    inspector.append(inspectorTitle);
    if(scene?.hidden)inspector.append(node('p','Эта сцена скрыта от получателя.','story-muted'));
    if(scene?.type==='opening'||!scene)buildFields(inspector,settings.slice(0,3),draft);
    if(scene) {
      buildFields(inspector,basicScene,scene);
      buildFields(inspector,sceneFields(draft,scene),scene.props);
    }
    const advanced=node('section','','studio-advanced');
    const toggle=button('Дополнительные настройки',()=>{
      advancedOpen=!advancedOpen;
      advanced.hidden=!advancedOpen;
      toggle.setAttribute('aria-expanded',String(advancedOpen));
    });
    toggle.setAttribute('aria-expanded',String(advancedOpen));
    toggle.setAttribute('aria-controls','studio-advanced');
    advanced.id='studio-advanced';
    advanced.hidden=!advancedOpen;
    if(scene&&scene.type!=='opening')buildFields(advanced,settings.slice(0,3),draft,'all');
    buildFields(advanced,settings.slice(3,6),draft,'all');
    if(scene) {
      buildFields(advanced,[
        {key:'button',label:'Надпись кнопки перехода',max:45},
        {key:'transition',label:'Переход',kind:'select',options:[['fade','Плавное появление'],['slide','Мягкое смещение'],['none','Без перехода']]},
        ...(structure&&!['opening','finale'].includes(scene.type)?[{key:'optional',label:'Необязательная сцена',kind:'checkbox'}]:[]),
        ...(scene.optional?[{key:'hidden',label:'Скрыть в подарке',kind:'checkbox'}]:[]),
      ],scene,'all');
      buildFields(advanced,sceneFields(draft,scene),scene.props,'advanced');
    }
    inspector.append(toggle,advanced);

    if(scene) {
      const actions=listActions('Действия со сценой');
      const required=['opening','finale'].includes(scene.type);
      if(!structure&&!required)actions.append(button('Редактировать структуру',()=>{structure=draft.structure=true;changed(true);}));
      if(structure&&!required) {
        const move=(delta)=>{
          if(moveScene(draft.scenes,index,index+delta)) {
            changed(true);
            workspace.querySelector('.studio-card[aria-current="true"]')?.focus({preventScroll:true});
          }
        };
        const up=button('↑ Выше',()=>move(-1));
        const down=button('↓ Ниже',()=>move(1));
        up.disabled=index===0||draft.scenes[index-1]?.type==='opening';
        down.disabled=index===draft.scenes.length-1||draft.scenes[index+1]?.type==='finale';
        actions.append(up,down);
        if(scene.type!=='countdown') {
          const clone=button('Дублировать',()=>{
            if(draft.scenes.length>=LIMITS.scenes)return;
            const copy=duplicateScene(scene);
            draft.scenes.splice(index+1,0,copy);
            activeId=copy.id;
            changed(true);
          });
          clone.disabled=draft.scenes.length>=LIMITS.scenes;
          actions.append(clone);
        }
        const remove=button('Удалить сцену',()=>{
          if(draft.scenes.length<=LIMITS.minScenes||!window.confirm('Удалить сцену «'+sceneLabel(scene)+'» вместе с её содержимым?'))return;
          draft.scenes.splice(index,1);
          progress.delete(scene.id);
          activeId=draft.scenes[Math.min(index,draft.scenes.length-1)]?.id;
          pruneAssets();
          changed(true);
        });
        remove.disabled=draft.scenes.length<=LIMITS.minScenes;
        actions.append(remove);
      }
      if(actions.childElementCount)inspector.append(actions);
    }

    const cards=[];
    for(const [position,item] of draft.scenes.entries()){
      const card=button('',()=>selectScene(item,true),'studio-card story-button');
      card.dataset.sceneId=item.id;
      card.setAttribute('aria-current',item===scene?'true':'false');
      const source=item.props.photo||item.props.items?.find(fragment=>fragment.photo)?.photo;
      const artwork=item.props.art||item.props.items?.find(fragment=>fragment.art)?.art;
      const thumb=node('span','','studio-thumb');
      if(source&&assetUrl(source)) {
        const img=node('img');
        img.src=assetUrl(source);
        img.alt='';
        thumb.append(img);
      } else if(resolveArt(artwork))thumb.append(artTile(artwork));
      else thumb.append(node('span',String(position+1)));
      const title=node('span',sceneLabel(item),'studio-card-title');
      const descriptor=node('small',SCENES[item.type].name+(item.hidden?' · скрыта':''),'story-muted');
      const label=node('span','','studio-card-label');
      label.append(title,descriptor);
      card.append(thumb,label);
      cards.push([item,title]);
      if(structure&&!['opening','finale'].includes(item.type)) {
        card.draggable=true;
        card.addEventListener('dragstart',event=>{
          dragIndex=position;
          event.dataTransfer.effectAllowed='move';
          event.dataTransfer.setData('text/plain',item.id);
        });
      }
      card.addEventListener('dragend',()=>{dragIndex=null;});
      card.addEventListener('dragover',event=>{if(dragIndex!==null)event.preventDefault();});
      card.addEventListener('drop',event=>{
        if(dragIndex===null)return;
        event.preventDefault();
        const from=dragIndex;
        dragIndex=null;
        if(moveScene(draft.scenes,from,position)) {
          activeId=draft.scenes[position].id;
          changed(true);
        }
      });
      pageList.append(card);
    }

    const bottom=node('section','','studio-bottom');
    const validation=node('div');
    const actions=node('div','','story-controls');
    const confirmResult=button('Подтвердить результат',()=>{
      if(validateDraft(draft,assets).length||!draft.previewed)return;
      confirmed=draft.confirmed=true;
      persist(true);
      editor(false);
    },'story-button story-accent');
    actions.append(confirmResult,button('Сохранить черновик',()=>persist(true)));
    statusElement=node('p',statusText,'story-muted');
    statusElement.setAttribute('role','status');
    bottom.append(validation,actions,statusElement);
    const publish=node('div');
    bottom.append(publish);
    if(confirmed||draft.confirmed) {
      bottom.append(node('p','Результат сохранён как локальный черновик.','story-muted'));
      queueMicrotask(()=>offerPublication(publish,()=>({draft:structuredClone(draft),assets:new Map(assets)})));
    }
    layout.append(pages,center,inspector);
    studio.append(top,layout,bottom);
    workspace.append(studio);

    refreshChrome=()=>{
      for(const [item,title] of cards)title.textContent=sceneLabel(item);
      if(scene)inspectorTitle.textContent=sceneLabel(scene);
      const issues=validateDraft(draft,assets);
      watch.disabled=issues.length>0;
      confirmResult.disabled=issues.length>0||!draft.previewed||confirmed||draft.confirmed===true;
      publish.hidden=!confirmed&&!draft.confirmed;
      validation.replaceChildren();
      if(issues.length) {
        const list=node('ul','','story-errors');
        for(const issue of issues) {
          const li=node('li',issue.text);
          const affected=draft.scenes.find(item=>item.id===issue.sceneId);
          if(affected)li.append(button('К сцене',()=>selectScene(affected,true)));
          list.append(li);
        }
        validation.append(list);
      } else if(!draft.previewed)validation.append(node('p','Пройди подарок до финала, чтобы подтвердить результат.','story-muted'));
    };

    refreshPreview=()=>{
      liveStop?.();
      inlineFields=new WeakMap();
      if(!scene){live.replaceChildren(node('p','Добавь слайд, чтобы увидеть его здесь.','story-muted'));return;}
      liveStop=mountStoryPlayer(live,draft,{assetUrl,sceneId:scene.id,editing:{
        progress,
        canText:(data,key)=>Boolean(bindings.get(data)?.get(key)),
        photo:data=>{
          const binding=bindings.get(data)?.get('photo');
          return binding?()=>binding.picker.click():null;
        },
        text:(element,data,key)=>{
          const binding=bindings.get(data)?.get(key);
          if(!binding)return;
          const inline=node('textarea','','studio-inline');
          inline.value=data[key]??'';
          inline.rows=1;
          inline.placeholder=binding.field.label;
          inline.maxLength=binding.field.max||1800;
          inline.setAttribute('aria-label',binding.field.label+' в превью');
          if(!inlineFields.has(data))inlineFields.set(data,new Map());
          inlineFields.get(data).set(key,inline);
          function fit(){
            if(CSS.supports('field-sizing','content'))return;
            inline.style.height='auto';
            inline.style.height=inline.scrollHeight+'px';
          }
          inline.addEventListener('studio-fit',fit);
          inline.addEventListener('input',()=>{
            data[key]=inline.value;
            binding.input.value=inline.value;
            fit();
            changed();
          });
          element.replaceChildren(inline);
          requestAnimationFrame(()=>{if(inline.isConnected)fit();});
        },
      }});
    };
    refreshPreview();
    refreshChrome();
    if(former) {
      const control=[...workspace.querySelectorAll('[data-editor-field]')].find(el=>el.dataset.editorField===former);
      if(control&&!control.closest('[hidden]'))control.focus({preventScroll:true});
    }
    if(focus)focusHeader();
    else window.scrollTo({top:scroll,behavior:'instant'});
  }

  renderCatalog();
  return {openDemo,leave};
}

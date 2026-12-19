import {
  SCENARIOS,CATEGORIES,SCHEMES,SCENES,THEMES,LIMITS,entry,newScene,createDraft,sampleDraft,resolveArt,
  validateDraft,sceneFields,moveScene,duplicateScene,draftAssets,toUtc,
} from './scenarios.mjs';
import {node,button,artTile,mountStoryPlayer} from './story-player.mjs';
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
const helpText='Черновик и медиа доступны в этом браузере. Для проб используй вымышленные данные.';
const listActions=(name)=>{
  const group=node('div','','story-mini-actions');
  group.setAttribute('aria-label',name);
  return group;
};

export function mountStoryStudio(catalog,workspace,{show,home}) {
  let draft=null,assets=new Map(),revision=0,stopped=null,step=0,expanded='',structure=false,confirmed=false;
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
  }

  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden' && draft && saveTimer) persist(true);
  });

  function leave() {
    stopped?.();
    stopped=null;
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
    if(draft) {step=0;editor(true);}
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
    step=0;
    expanded='';
    resume.hidden=false;
    pruneAssets();
    persist(true);
    editor(true);
  }

  function mediaField(field,data,container) {
    const input=node('input');
    input.type='file';
    input.accept=field.kind==='image'?'image/jpeg,image/png,image/webp':'audio/mpeg,audio/wav,audio/ogg';
    const label=node('label','','story-field story-media');
    label.append(node('span',field.label),input,node('small',fileHints[field.kind]));
    const status=node('p','','story-muted');
    status.setAttribute('role','status');
    container.append(label,status);
    const previous=data[field.key];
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
      input.disabled=true;
      status.textContent='Проверяю файл…';
      try {
        const asset=await prepareAsset(file,field.kind);
        if(active!==draftGeneration || !input.isConnected) return;
        const used=[...draftAssets(draft)].reduce((bytes,id)=>bytes+(id===previous?0:assets.get(id)?.blob.size||0),0);
        if(used+asset.blob.size>LIMITS.mediaBytes) throw new Error('В подарке уже 36 МБ медиа. Удали один из файлов.');
        const id=crypto.randomUUID();
        assets.set(id,asset);
        data[field.key]=id;
        pruneAssets();
        changed(true);
        showStatus('Файл добавлен. Черновик сохраняется…');
      } catch(error) {
        status.textContent=error.message||'Не удалось обработать файл.';
      } finally {input.disabled=false;input.value='';}
    });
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

  function buildFields(container,fields,data) {
    for(const field of fields) {
      if(field.when && !field.when(data)) continue;
      if(field.kind==='list') {itemList(field,data,container);continue;}
      if(['image','audio'].includes(field.kind)) {mediaField(field,data,container);continue;}
      const label=node('label','','story-field');
      label.append(node('span',field.label));
      const control=node(field.kind==='textarea'?'textarea':field.kind==='select'?'select':'input');
      if(field.kind==='textarea') {
        control.rows=3;
      } else if(field.kind==='select') {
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
        changed(field.kind==='select' && fields.some(candidate=>candidate.when));
      });
      label.append(control);
      container.append(label);
    }
  }

  function showPlayer(id='') {
    persist(true);
    activate();
    banner(draft.title||'Мой подарок',id?'Предпросмотр отдельной сцены':'Предпросмотр подарка');
    const player=node('div');
    workspace.append(player);
    stopped=mountStoryPlayer(player,draft,{
      assetUrl,sceneId:id,onExit:()=>editor(true),
      onComplete:()=>{if(!id && !draft.previewed) {draft.previewed=true;persist(true);}},
    });
  }

  function renderScenes(panel,issues) {
    const timeline=node('div','','story-timeline');
    if(!structure) panel.append(button('Редактировать структуру',()=>{
      structure=true;
      draft.structure=true;
      changed(true);
    }));
    for(const [i,scene] of draft.scenes.entries()) {
      const card=node('article','','story-editor-scene');
      card.dataset.sceneId=scene.id;
      const details=node('details');
      details.open=expanded===scene.id;
      details.addEventListener('toggle',()=>{if(details.open) expanded=scene.id;else if(expanded===scene.id) expanded='';});
      const summary=node('summary',(i+1)+'. '+(scene.title||SCENES[scene.type].name)+(scene.hidden?' · скрыта':''));
      details.append(summary);
      const content=node('div','','story-scene-fields');
      buildFields(content,[
        {key:'title',label:'Название сцены',max:100},
        {key:'button',label:'Надпись кнопки перехода',max:45},
        {key:'transition',label:'Переход',kind:'select',options:[['fade','Плавное появление'],['slide','Мягкое смещение'],['none','Без перехода']]},
        ...(scene.type!=='finale' && scene.type!=='opening' && structure?[{key:'optional',label:'Необязательная сцена',kind:'checkbox'}]:[]),
        ...(scene.optional?[{key:'hidden',label:'Скрыть в подарке',kind:'checkbox'}]:[]),
      ],scene);
      for(const control of content.querySelectorAll('input,select')) control.addEventListener('change',()=>{
        if(!scene.optional) scene.hidden=false;
        summary.textContent=(i+1)+'. '+(scene.title||SCENES[scene.type].name)+(scene.hidden?' · скрыта':'');
        if(control.type==='checkbox') {persist(true);editor(false);}
      });
      if(!scene.hidden) buildFields(content,sceneFields(draft,scene),scene.props);
      const sceneIssues=issues.filter(issue=>issue.sceneId===scene.id);
      if(sceneIssues.length) {
        summary.classList.add('story-scene-invalid');
        const list=node('ul','','story-errors');
        for(const issue of new Set(sceneIssues.map(item=>item.text))) list.append(node('li',issue));
        content.append(list);
      }
      const actions=listActions('Действия со сценой');
      if(!scene.hidden) actions.append(button('Посмотреть сцену',()=>showPlayer(scene.id)));
      if(structure && !['opening','finale'].includes(scene.type)) {
        const up=button('↑ Выше',()=>reorder(i,i-1));
        const down=button('↓ Ниже',()=>reorder(i,i+1));
        up.disabled=i===0 || draft.scenes[i-1].type==='opening';
        down.disabled=i===draft.scenes.length-1 || draft.scenes[i+1].type==='finale';
        actions.append(up,down);
        if(scene.type!=='countdown') {
          const clone=button('Дублировать',()=>{
            if(draft.scenes.length>=LIMITS.scenes) return;
            const copy=duplicateScene(scene);
            draft.scenes.splice(i+1,0,copy);
            expanded=copy.id;
            changed(true);
          });
          clone.disabled=draft.scenes.length>=LIMITS.scenes;
          actions.append(clone);
        }
      }
      if(structure) actions.append(button('Удалить сцену',()=>{
        if(!window.confirm('Удалить сцену «'+scene.title+'» вместе с её содержимым?')) return;
        draft.scenes.splice(i,1);
        expanded='';
        pruneAssets();
        changed(true);
      }));
      if(structure && !['opening','finale'].includes(scene.type)) {
        const handle=button('↕ Перетащи сцену',()=>{},'story-drag story-button');
        handle.tabIndex=-1;
        handle.draggable=true;
        handle.addEventListener('dragstart',event=>{
          dragIndex=i;
          event.dataTransfer.effectAllowed='move';
          event.dataTransfer.setData('text/plain',scene.id);
        });
        handle.addEventListener('dragend',()=>{dragIndex=null;});
        card.addEventListener('dragover',event=>{if(dragIndex!==null)event.preventDefault();});
        card.addEventListener('drop',event=>{
          if(dragIndex===null) return;
          event.preventDefault();
          reorder(dragIndex,i);
          dragIndex=null;
        });
        actions.append(handle);
      }
      content.append(actions);
      details.append(content);
      card.append(details);
      timeline.append(card);
    }
    panel.append(timeline);
    if(structure) {
      const selector=node('select');
      selector.setAttribute('aria-label','Тип новой сцены');
      for(const [id,type] of Object.entries(SCENES)) {
        if(['opening','finale','countdown'].includes(id) && draft.scenes.some(scene=>scene.type===id)) continue;
        const option=node('option',type.name);
        option.value=id;
        selector.append(option);
      }
      const add=button('Добавить сцену',()=>{
        if(draft.scenes.length>=LIMITS.scenes) return;
        const scene=newScene(selector.value);
        const length=draft.scenes.length;
        const end=draft.scenes.at(-1)?.type==='finale'?length-1:length;
        const index=scene.type==='opening'?0:scene.type==='finale'?length:scene.type==='countdown'?(draft.scenes[0]?.type==='opening'?1:0):end;
        draft.scenes.splice(index,0,scene);
        expanded=scene.id;
        changed(true);
      },'story-button story-accent');
      add.disabled=draft.scenes.length>=LIMITS.scenes;
      const controls=node('div','','story-add-scene');
      controls.append(selector,add);
      panel.append(controls);
    }
  }

  function reorder(from,to) {
    const id=draft.scenes[from]?.id;
    if(moveScene(draft.scenes,from,to)) {
      changed(true);
      workspace.querySelector('[data-scene-id="'+id+'"] summary')?.focus({preventScroll:true});
    }
  }

  function editor(focus) {
    if(!draft) return;
    activate();
    if(location.hash.startsWith('#demo='))history.replaceState(null,'',location.pathname+location.search);
    const header=banner('Конструктор подарка',helpText);
    header.append(button('← К каталогу',()=>{
      persist(true);
      home();
    }));
    const tabs=node('div','','story-controls story-editor-steps');
    for(const [i,label] of ['Настройки','Сцены','Проверка'].entries()) {
      const control=button(label,()=>{step=i;editor(true);});
      control.setAttribute('aria-current',step===i?'step':'false');
      tabs.append(control);
    }
    workspace.append(tabs);
    const panel=node('section','','story-form');
    if(step===0) {
      panel.append(node('h3','О подарке'));
      buildFields(panel,settings,draft);
    } else {
      const issues=validateDraft(draft,assets);
      if(step===1) {
        panel.append(node('h3','Сцены подарка'));
        renderScenes(panel,issues);
      } else {
        panel.append(node('h3','Проверка подарка'));
        const gate=draft.scenes.find(scene=>scene.type==='countdown'&&!scene.hidden);
        const scheduled=gate?toUtc(gate.props.localTime,gate.props.timeZone):null;
        if(scheduled) panel.append(node('p','Отсчёт настроен на '+gate.props.localTime.replace('T',' ')+' · '+gate.props.timeZone+'. В предпросмотре время можно переключать.','story-muted'));
        if(issues.length) {
          const list=node('ul','','story-errors');
          for(const issue of issues) {
            const scene=draft.scenes.find(s=>s.id===issue.sceneId);
            const li=node('li',issue.text);
            if(scene) li.append(button('К сцене «'+scene.title+'»',()=>{step=1;expanded=scene.id;editor(true);}));
            list.append(li);
          }
          panel.append(list);
        }
        const controls=node('div','','story-controls');
        const preview=button('Полный предпросмотр',()=>showPlayer(),'story-button story-accent');
        preview.disabled=issues.length>0;
        const done=button('Подтвердить результат',()=>{
          confirmed=true;
          draft.confirmed=true;
          persist(true);
          editor(false);
        });
        done.disabled=issues.length>0 || !draft.previewed || confirmed || draft.confirmed===true;
        if(!issues.length && !draft.previewed) panel.append(node('p','Пройди предпросмотр до финала, чтобы подтвердить результат.','story-muted'));
        controls.append(preview,done);
        panel.append(controls);
        if(confirmed || draft.confirmed) {
          panel.append(node('p','Результат сохранён как локальный черновик.','story-muted'));
          const publish=node('div');
          panel.append(publish);
          queueMicrotask(()=>offerPublication(publish,()=>({draft:structuredClone(draft),assets:new Map(assets)})));
        }
      }
    }
    const actions=node('div','','story-controls story-editor-footer');
    if(step>0) actions.append(button('Назад',()=>{step--;editor(true);}));
    if(step<2) actions.append(button('Далее',()=>{step++;editor(true);},'story-button story-accent'));
    actions.append(button('Сохранить черновик',()=>persist(true)));
    statusElement=node('p',statusText,'story-muted');
    statusElement.setAttribute('role','status');
    panel.append(actions,statusElement);
    workspace.append(panel);
    if(focus) focusHeader();
  }

  renderCatalog();
  return {openDemo,leave};
}

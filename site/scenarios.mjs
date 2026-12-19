export const LIMITS = Object.freeze({scenes:12, minScenes:2, mediaBytes:36 * 1024 * 1024});
export const CATEGORIES = [
  {id:'love', name:'Любимому человеку'},
  {id:'birthday', name:'День рождения'},
  {id:'newyear', name:'Новый год'},
  {id:'universal', name:'Универсальные поводы'},
];
export const THEMES = [
  ['ember','Тёплый кинозал'], ['violet','Сумерки'], ['aurora','Северное сияние'],
  ['gold','Золотой свет'], ['rose','Розовое свечение'], ['blue','Ночное небо'],
  ['coral','Коралловый свет'], ['berry','Ягодный вечер'], ['olive','Еловые ветви'],
  ['ice','Морозное утро'], ['plum','Сливовые сумерки'], ['pearl','Жемчужный свет'],
];
const ART_NAMES = {
  'love-film':'Киноплёнка','love-room':'Комната','love-quest':'Ключ на лабиринте',
  'birthday-candles':'Торт со свечами','birthday-hero':'Сцена и награда','birthday-boxes':'Три коробки',
  'newyear-tree':'Бумажная ёлка','newyear-window':'Морозное окно','newyear-countdown':'Часы и звёзды',
  'universal-words':'Письмо с веточкой','universal-invite':'Билет','universal-capsule':'Латунная капсула',
  'quick-love':'Керамические ласточки','quick-winter':'Снежинка','quick-birthday':'Праздничный веер',
  'film-umbrellas':'Два зонта','film-tea':'Чай у окна','hero-toast':'Праздничный стол',
  'hero-ribbon':'Золотая лента','window-landscape':'Зимний пейзаж',
  'tree-notes':'Бумажные записки','keepsake-frames':'Рамки для воспоминаний',
};
const LEGACY_ART = {
  love:'quick-love',winter:'quick-winter',birthday:'quick-birthday',
  rose:'universal-words',lantern:'newyear-window',present:'birthday-boxes',
};

export function resolveArt(id) {
  if(Object.hasOwn(ART_NAMES,id)) return id;
  return Object.hasOwn(LEGACY_ART,id)?LEGACY_ART[id]:'';
}

export function artSource(id) {
  const name=resolveArt(id);
  return name?(globalThis.__POSLANIE_OFFLINE_ART__?.[name]||'assets/art/'+name+'.webp'):'';
}

const field = (key, label, kind = 'text', rules = {}) => ({key, label, kind, ...rules});
const copy = (key, label, max = 600, required = false) => field(key, label, 'textarea', {max, required});
const short = (key, label, required = false) => field(key, label, 'text', {max:100, required});
const photo = (label = 'Фотография') => field('photo', label, 'image');
const select = (key, label, options) => field(key, label, 'select', {options});
const list = (key, label, min, max, fields, create) => field(key,label,'list',{min,max,fields,create});
const check = (key, label) => field(key,label,'checkbox');
const storyArt = select('art','Иллюстрация', [['','Без иллюстрации'], ...Object.entries(ART_NAMES)]);
const chapterFields = [short('title','Название',true), photo(), short('caption','Подпись к фото'), copy('text','Текст',600,true)];
const fragmentFields = [copy('text','Текст',1200,true), photo(), short('caption','Подпись к фото')];
const itemFields = [short('title','Название',true), select('kind','Тип содержимого',[['text','Текст'],['image','Фото'],['compliment','Комплимент'],['invite','Приглашение'],['promise','Пожелание или обещание']]), photo(), short('caption','Подпись к фото'), copy('text','Текст',700)];
const symbols = [['frame','Рамка'],['ticket','Билет'],['book','Книга'],['flower','Цветок'],['box','Подарок'],['letter','Письмо'],['star','Звезда'],['ball','Игрушка']];
const hotspotFields = [...itemFields, select('symbol','Предмет',symbols)];
const optionFields = [short('label','Ответ',true), check('correct','Правильный ответ')];

export const SCENES = {
  opening:{
    name:'Открытие', defaults:{style:'envelope',text:'Для тебя кое-что есть.',art:'',photo:'',caption:'',createdOn:''},
    fields:[select('style','Форма обложки',[['envelope','Конверт'],['poster','Афиша'],['door','Дверь'],['box','Коробка'],['window','Окно'],['capsule','Капсула']]), copy('text','Вступление'),{...field('createdOn','Дата создания капсулы','date'),when:p=>p.style==='capsule'}, photo('Обложка'),short('caption','Подпись к фото'),storyArt],
  },
  chapter:{
    name:'Главы истории', defaults:{since:'',items:[]},
    fields:[field('since','Дата первой встречи','date'),list('items','Глава',2,6,chapterFields,i=>({title:'Глава '+(i+1),text:'',photo:'',caption:''}))],
  },
  letter:{
    name:'Письмо', defaults:{items:[],tempo:'calm'},
    fields:[select('tempo','Темп раскрытия',[['calm','Спокойный'],['cinematic','Кинематографичный']]),list('items','Фрагмент',1,6,fragmentFields,()=>({text:'',photo:'',caption:''}))],
  },
  gallery:{
    name:'Галерея', defaults:{items:[]},
    fields:[list('items','Кадр',1,6,[photo(),short('caption','Подпись к фото'),storyArt],()=>({photo:'',caption:'',art:''}))],
  },
  cards:{
    name:'Карточки и коробки', defaults:{style:'cards',items:[]},
    fields:[select('style','Вид карточек',[['cards','Карточки'],['boxes','Коробки'],['awards','Номинации']]),list('items','Карточка',1,8,[...itemFields,select('color','Цвет',[['','Цвет темы'],...THEMES])],i=>({title:'Карточка '+(i+1),kind:'text',photo:'',caption:'',text:'',color:''}))],
  },
  hotspots:{
    name:'Интерактивные предметы', defaults:{space:'room',effect:'none',items:[]},
    fields:[select('space','Пространство',[['room','Комната'],['tree','Ёлка'],['path','Путешествие']]),select('effect','Фон',[['none','Спокойный'],['snow','Снег']]),list('items','Предмет',3,8,hotspotFields,i=>({title:'Предмет '+(i+1),kind:'text',photo:'',caption:'',text:'',symbol:symbols[i%symbols.length][0]}))],
  },
  riddle:{
    name:'Загадки', defaults:{items:[]},
    fields:[list('items','Загадка',1,5,[
      short('question','Вопрос',true),select('mode','Тип ответа',[['choice','Варианты ответа'],['text','Короткий ответ']]),
      {...list('options','Вариант',2,4,optionFields,i=>({label:'',correct:i===0})),when:item=>item.mode==='choice'},
      {...short('answers','Ответы через /',true),when:item=>item.mode==='text'},
      copy('hint','Подсказка'),copy('reward','Послание после ответа'),photo('Фото после ответа'),check('skip','Разрешить пропуск загадки'),
    ],()=>({question:'',mode:'choice',options:[entry({label:'',correct:true}),entry({label:'',correct:false})],answers:'',hint:'',reward:'',photo:'',skip:true}))],
  },
  candles:{
    name:'Свечи', defaults:{count:5,age:0,color:'gold',cake:'cream',items:[]},
    fields:[field('count','Число свечей','number',{min:0,max:12}),field('age','Возраст, если хочешь указать','number',{min:0,max:120}),select('color','Цвет свечей',THEMES),select('cake','Торт',[['cream','Сливочный'],['berry','Ягодный'],['cocoa','Шоколадный']]),list('items','Пожелание',1,5,[copy('text','Пожелание',400,true)],()=>({text:''}))],
  },
  scratch:{
    name:'Стирание слоя', defaults:{text:'Проведи пальцем по стеклу',photo:'',art:'window-landscape',color:'aurora',items:[]},
    fields:[copy('text','Подсказка'),photo('Фото за стеклом'),storyArt,select('color','Цвет свечения',THEMES),list('items','Пожелание',1,3,[copy('text','Пожелание',400,true)],()=>({text:''}))],
  },
  countdown:{
    name:'Обратный отсчёт', defaults:{localTime:'',timeZone:'Europe/Samara',text:'Открой в назначенное время.'},
    fields:[field('localTime','Дата и время открытия','datetime-local',{required:true}),short('timeZone','Часовой пояс (например, Europe/Samara)',true),copy('text','Текст до открытия')],
  },
  invitation:{
    name:'Приглашение', defaults:{event:'',localTime:'',timeZone:'Europe/Samara',place:'',link:'',text:'',copy:true,calendar:true},
    fields:[short('event','Название события',true),field('localTime','Дата и время события','datetime-local'),short('timeZone','Часовой пояс (например, Europe/Samara)'),short('place','Место'),field('link','Ссылка (HTTPS или HTTP)','url',{max:500}),copy('text','Сообщение'),check('copy','Разрешить копирование деталей'),check('calendar','Показать кнопку календаря при указанной дате')],
  },
  finale:{
    name:'Финал', defaults:{text:'Спасибо, что ты есть.',photo:'',caption:'',art:'',effect:'glow',credits:'',action:'',link:''},
    fields:[copy('text','Главное послание',1800,true),photo(),short('caption','Подпись к фото'),storyArt,select('effect','Эффект',[['none','Без эффекта'],['glow','Свечение'],['confetti','Конфетти']]),copy('credits','Титры или личная фраза'),short('action','Надпись кнопки действия'),field('link','Ссылка действия (HTTPS или HTTP)','url',{max:500})],
  },
  custom:{
    name:'Своя сцена', defaults:{layout:'text',text:'',photo:'',caption:'',art:'',items:[],question:'',options:[],hint:'',reward:'',effect:'none'},
    fields:[select('layout','Компоновка',[['text','Текст'],['photo','Фото и текст'],['gallery','Галерея'],['question','Вопрос и варианты'],['hidden','Скрытая карточка']]),
      {...copy('text','Текст',1200,true),when:p=>['text','photo','hidden'].includes(p.layout)},
      ...[photo(),short('caption','Подпись к фото'),storyArt].map(f=>({...f,when:p=>p.layout==='photo'})),
      {...list('items','Кадр',1,6,[photo(),short('caption','Подпись к фото'),storyArt],()=>({photo:'',caption:'',art:''})),when:p=>p.layout==='gallery'},
      ...[short('question','Вопрос',true),list('options','Вариант',2,4,optionFields,i=>({label:'',correct:i===0})),copy('hint','Подсказка'),copy('reward','Послание после ответа')].map(f=>({...f,when:p=>p.layout==='question'})),
      select('effect','Эффект',[['none','Без эффекта'],['glow','Свечение'],['confetti','Конфетти']])],
  },
};

const uid = () => globalThis.crypto.randomUUID();
export const entry = props => ({...props,id:uid()});
const story = (type,title,props={},extra={}) => ({type,title,props,...extra});
const opening = (title,style,text) => story('opening',title,{style,text});
const finish = (title,text,props={}) => story('finale',title,{text,...props});
const letter = (title,...texts) => story('letter',title,{items:texts.map(text=>({text}))});
const dated = (title,text) => story('countdown',title,{localTime:'2027-01-01T00:00',timeZone:'Europe/Samara',text});
const card = (title,text,extra={}) => ({title,text,kind:'text',...extra});
const picture = (art,caption) => ({art,caption});
const words = (...texts) => texts.map(text=>({text}));
const question = (prompt, labels, correct, hint, reward) => ({
  question:prompt,mode:'choice',options:labels.map((label,i)=>({label,correct:i===correct})),hint,reward,skip:true,
});
const scenario = (category,name,description,theme,scenes) => ({category,name,description,theme,scenes});
const definitions = {
  'love-film':scenario('love','Фильм о нас','Собери свои кадры и воспоминания в короткую историю.', 'ember',[
    {...opening('Фильм о нас','poster','Некоторые моменты хочется пересмотреть.'),button:'Начать историю'},
    story('chapter','Наши кадры',{items:[
      {title:'Первый кадр',art:'film-umbrellas',caption:'Когда всё только начиналось',text:'В тот день мы много гуляли и забыли посмотреть на часы.'},
      {title:'Самый тёплый кадр',art:'film-tea',caption:'Маленькие радости',text:'Теперь рядом с тобой даже обычный вечер становится особенным.'},
    ]}),
    finish('Главное','Я хочу, чтобы у нас было ещё много таких кадров.',{credits:'Спасибо за каждый день рядом.'}),
  ]),
  'love-room':scenario('love','Комната воспоминаний','Открой дверь и найди послание среди знакомых вещей.', 'rose',[
    {...opening('Комната воспоминаний','door','В этой комнате кое-что осталось для тебя.'),button:'Войти'},
    story('hotspots','Знакомые вещи',{space:'room',items:[card('Рамка','Улыбка с нашей первой фотографии.',{symbol:'frame'}),card('Билет','Тот вечер, который мы хотели продлить.',{symbol:'ticket'}),card('Цветок','Тот самый цветок, который ты сохранил.',{symbol:'flower'})]}),
    finish('Письмо в шкатулке','Мне дороги наши маленькие истории. Спасибо, что они у нас есть.'),
  ]),
  'love-quest':scenario('love','Секретное послание','Разгадай пару загадок, чтобы открыть подарок.', 'plum',[
    opening('Секретное послание','box','В коробке спрятано письмо. Попробуй вспомнить пару деталей.'),
    story('riddle','Ключи от коробки',{items:[
      question('Что мы обычно берём на прогулку?',['Чай','Торт','Настольную лампу'],0,'Это можно налить в термос.','Первый ключ найден.'),
      question('Где лучше слушать дождь?',['В парке','У окна'],1,'Там тепло и видно капли.','Коробка почти открыта.'),
    ]}),
    finish('Письмо внутри','Даже если забудутся детали, я всегда буду помнить, как хорошо мне рядом.'),
  ]),
  'birthday-candles':scenario('birthday','Загадай желание','Задуй свечи и открой поздравление.', 'gold',[
    opening('Загадай желание','poster','Сегодня пусть всё начнётся с желания.'),
    story('candles','Свечи уже горят',{count:5,items:words('Больше поводов смеяться.','Больше дней, которые хочется запомнить.')}),
    finish('С днём рождения!','Пусть у тебя получится то, о чём ты сегодня загадаешь.',{effect:'confetti'}),
  ]),
  'birthday-hero':scenario('birthday','Главный герой дня','Церемония в честь именинника с личными номинациями.', 'berry',[
    {...opening('Главный герой дня','poster','Сегодня все прожекторы на тебе.'),button:'На сцену'},
    story('cards','Личные номинации',{style:'awards',items:[card('За лучшее чувство юмора','Ты умеешь рассмешить в нужный момент.'),card('За заботу','Ты замечаешь, когда кому-то нужно тепло.'),card('За смелые идеи','С тобой всегда есть куда отправиться.')]}),
    story('gallery','Любимые моменты',{items:[picture('hero-toast','Один из тех вечеров, когда время летело.'),picture('hero-ribbon','И ещё один повод улыбнуться.')]},{optional:true}),
    finish('Твой новый год жизни','Пусть он принесёт всё, чего ты ждёшь, и пару приятных неожиданностей.'),
  ]),
  'birthday-boxes':scenario('birthday','Коробки с сюрпризами','Открой коробки в любом порядке и найди главное пожелание.', 'coral',[
    opening('Коробки с сюрпризами','box','На этот раз в каждой коробке что-то своё.'),
    story('cards','Выбери коробку',{style:'boxes',items:[card('Первая коробка','Ты умеешь делать будни ярче.',{color:'rose'}),card('Вторая коробка','Обещаю прогулку с горячим какао.',{color:'violet',kind:'promise'}),card('Третья коробка','Пусть сегодня будет место неожиданностям.',{color:'gold'})]}),
    finish('Главная коробка','Пусть рядом всегда будут люди, которые рады тебе.',{effect:'confetti'}),
  ]),
  'newyear-tree':scenario('newyear','Ёлка воспоминаний','Каждая игрушка хранит момент уходящего года.', 'aurora',[
    opening('Ёлка воспоминаний','door','На ёлке остались истории, которые стоит взять с собой.'),
    story('hotspots','Игрушки на ёлке',{space:'tree',effect:'snow',items:[card('Золотая звезда','За вечера, когда собирались вместе.',{symbol:'star'}),card('Зимний шар','За первый снег и долгие прогулки.',{symbol:'ball'}),card('Подарок','За всё хорошее, чего мы не ожидали.',{symbol:'box'})]}),
    finish('Пожелание под звездой','Пусть в новом году будет больше тепла, света и счастливых встреч.',{art:'tree-notes'}),
  ]),
  'newyear-window':scenario('newyear','Волшебное окно','Сотри иней и посмотри, что за стеклом.', 'ice',[
    opening('Волшебное окно','window','Пока в комнате тихо, за окном уже случилось маленькое чудо.'),
    story('scratch','Иней на стекле',{art:'window-landscape',text:'Сотри иней пальцем или открой окно кнопкой.',items:words('Пусть чудесные вещи замечаются чаще.')}),
    finish('С Новым годом!','Желаю уюта в доме и снегопада в самый подходящий момент.'),
  ]),
  'newyear-countdown':scenario('newyear','Послание в новый год','Поздравление открывается к назначенному времени.', 'olive',[
    opening('Послание в новый год','envelope','Тёплые слова для первых минут нового года.'),
    dated('До открытия','Эти слова предназначены для особенного момента.'),
    finish('С Новым годом!','Пусть этот год будет добрым. Сохрани этот момент.',{effect:'confetti'}),
  ]),
  'universal-words':scenario('universal','Слова, которые не успел сказать','Спокойное письмо, в котором можно читать в своём темпе.', 'pearl',[
    opening('Слова, которые не успел сказать','envelope','Есть несколько слов, которые давно хотелось сказать.'),
    letter('Моё письмо','Спасибо, что однажды остановился и выслушал.','Мне запомнилась эта простая доброта.','Хочу, чтобы ты знал: это было важно.'),
    finish('С теплом','Пусть тебе тоже встретится тот, кто вовремя окажется рядом.'),
  ]),
  'universal-invite':scenario('universal','Таинственное приглашение','Открой подсказки и получи личный билет.', 'violet',[
    opening('Есть предложение','envelope','В это путешествие можно отправиться без чемодана.'),
    letter('Подсказки','Там удобно говорить обо всём на свете.','Главная часть плана — повод увидеться.'),
    story('invitation','Твой билет',{event:'Вечерняя прогулка',place:'Место выберем вместе',text:'Возьми тёплую одежду и хорошее настроение.'}),
    finish('До встречи','Мне уже хочется увидеться.'),
  ]),
  'universal-capsule':scenario('universal','Капсула времени','Собери воспоминания и письмо для будущего.', 'blue',[
    opening('Капсула времени','capsule','Небольшой архив для тебя из прошлого.'),
    dated('Капсула закрыта','Внутри моменты, которые хочется сохранить.'),
    story('cards','Из прошлого',{items:[card('Что радовало','Музыка по дороге домой.'),card('Что хотелось запомнить','Первый вечер без спешки.')]}),
    finish('Письмо в будущее','Надеюсь, ты сохранил любопытство и нашёл время на то, что любишь.',{art:'keepsake-frames'}),
  ]),
};

export const SCENARIOS = Object.fromEntries(Object.entries(definitions).map(([id,value])=>[id,{id,art:id,...value}]));
export const SCHEMES = [
  {id:'story',name:'История',sources:['opening','chapter','letter','finale']},
  {id:'surprise',name:'Сюрприз',sources:['opening','cards','finale']},
  {id:'quest',name:'Квест',sources:['opening','riddle','finale']},
  {id:'journey',name:'Путешествие',sources:['opening','hotspots','letter','finale']},
  {id:'moment',name:'К определённому моменту',sources:['opening','countdown','chapter','finale']},
  {id:'letter',name:'Письмо',sources:['opening','letter','finale']},
  {id:'blank',name:'С нуля',sources:['custom','finale']},
];

const presetListLimits = {
  'love-room':{hotspots:[3,6]},
  'love-quest':{riddle:[2,5]},
  'birthday-hero':{cards:[3,6],gallery:[1,3]},
  'birthday-boxes':{cards:[3,6]},
  'universal-words':{letter:[2,6]},
  'universal-invite':{letter:[1,3]},
  'universal-capsule':{cards:[1,6]},
};

export function sceneFields(draft,scene) {
  const limits = draft.structure ? null : presetListLimits[draft.templateId]?.[scene.type];
  return SCENES[scene.type].fields.map(f=>f.key==='items' && limits?{...f,min:limits[0],max:limits[1]}:f);
}

function assignItemIds(value) {
  if (Array.isArray(value)) return value.map(item=>entry(assignItemIds(item)));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,assignItemIds(item)]));
}

export function newScene(type, config={}) {
  if (!Object.hasOwn(SCENES,type)) throw new TypeError('Неизвестная сцена');
  const definition = SCENES[type];
  const props = assignItemIds({...definition.defaults,...config.props});
  for (const f of definition.fields) {
    if (f.kind==='list' && (!f.when || f.when(props)) && !props[f.key].length) {
      props[f.key] = Array.from({length:f.min}, (_,i)=>entry(f.create(i)));
    }
  }
  return {id:uid(),type,title:config.title||definition.name, button:config.button||'', optional:config.optional===true, hidden:false,transition:config.transition||'fade',props};
}

export function duplicateScene(scene) {
  return {...scene,id:uid(),props:assignItemIds(scene.props)};
}

function makeDraft(templateId,title,theme,scenes) {
  return {version:1,templateId,title,recipient:'',sender:'',theme,musicAssetId:'',motion:'normal',navigation:'guided',status:'draft',scenes};
}

export function sampleDraft(id) {
  if (!Object.hasOwn(SCENARIOS,id)) return null;
  const preset = SCENARIOS[id];
  const scenes=preset.scenes.map(scene=>newScene(scene.type,scene.type==='opening'
    ? {...scene,props:{...scene.props,art:id}}
    : scene));
  return makeDraft(id,preset.name,preset.theme,scenes);
}

export function createDraft(id,scheme='story') {
  if (id!=='custom') return sampleDraft(id);
  const preset = SCHEMES.find(item=>item.id===scheme) || SCHEMES[0];
  return makeDraft(id,'Свой сценарий','ember',preset.sources.map(type=>newScene(type)));
}

export function moveScene(scenes,from,to) {
  if (from===to || !scenes[from] || !scenes[to]) return false;
  const fixed = scene => scene.type==='opening' || scene.type==='finale';
  if (fixed(scenes[from]) || fixed(scenes[to])) return false;
  const [scene] = scenes.splice(from,1);
  scenes.splice(to,0,scene);
  return true;
}

export function toUtc(local,zone) {
  if (typeof local!=='string' || typeof zone!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) return null;
  const base = Date.parse(local+':00Z');
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0,16)!==local) return null;
  let format;
  try {
    format = new Intl.DateTimeFormat('sv-SE',{
      timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
    });
  } catch { return null; }
  const timestampAt = ms => {
    const parts = Object.fromEntries(format.formatToParts(ms).map(p=>[p.type,p.value]));
    return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
  };
  const options = new Set();
  for (const days of [-2,-1,0,1,2]) {
    const nearby = base + days * 86400000;
    const shifted = Date.parse(timestampAt(nearby)+':00Z');
    const candidate = base - (shifted-nearby);
    if (timestampAt(candidate)===local) options.add(candidate);
  }
  return options.size===1 ? new Date([...options][0]).toISOString() : null;
}

export function safeLink(text) {
  try {
    const url = new URL(text);
    return ['http:','https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

const mediaId = value => typeof value==='string' && /^[a-z0-9-]{1,60}$/i.test(value);
const normalized = text => String(text??'').normalize('NFC').trim().toLocaleLowerCase('ru').replace(/\s+/g,' ');

export function matchesAnswer(puzzle,answer) {
  return puzzle.mode==='text'
    ? puzzle.answers?.split('/').map(normalized).filter(Boolean).includes(normalized(answer)) ?? false
    : Boolean(puzzle.options?.find(option=>option.id===answer && option.correct));
}

function validateFields(fields, props, report, assets) {
  if (!props || typeof props!=='object' || Array.isArray(props)) { report('Содержимое сцены повреждено.'); return; }
  for (const f of fields) {
    if (f.when && !f.when(props)) continue;
    const value = props[f.key];
    if (f.kind==='list') {
      if (!Array.isArray(value) || value.length<f.min || value.length>f.max) { report(f.label+' — от '+f.min+' до '+f.max+'.'); continue; }
      const ids = new Set();
      for (const item of value) {
        if (!item || !mediaId(item.id) || ids.has(item.id)) { report('Повторяется или повреждён элемент: '+f.label+'.'); continue; }
        ids.add(item.id);
        validateFields(f.fields,item,report,assets);
        if (f.key==='options' && typeof item.correct!=='boolean') report('Отметь правильный вариант.');
      }
      if (f.key==='options' && value.filter(item=>item?.correct===true).length!==1) report('Отметь один правильный ответ.');
      continue;
    }
    if (f.required && (typeof value!=='string' || !value.trim())) { report('Заполни поле «'+f.label+'».'); continue; }
    if (value==null || value==='') continue;
    if (f.max && typeof value==='string' && value.length>f.max) report('Слишком длинное поле «'+f.label+'».');
    if (['image','audio'].includes(f.kind) && (!mediaId(value) || (assets && !assets.has(value)))) report('Файл недоступен. Добавь его заново или убери.');
    if (f.kind==='url' && !safeLink(value)) report('Проверь URL: нужен HTTP или HTTPS.');
    if (f.kind==='number' && (!Number.isInteger(value) || value<f.min || value>f.max)) report('Проверь число в поле «'+f.label+'».');
    if (f.kind==='select' && !f.options.some(([option])=>option===(f.key==='art'?resolveArt(value):value))) report('Проверь вариант в поле «'+f.label+'».');
    if (f.kind==='date' && (!/^\d{4}-\d\d-\d\d$/.test(value) || !toUtc(value+'T12:00','UTC'))) report('Проверь календарную дату.');
  }
}

export function validateDraft(draft, assets) {
  const issues = [];
  const global = text=>issues.push({sceneId:null,text});
  if (!draft || draft.version!==1 || !Array.isArray(draft.scenes)) { global('Не удалось прочитать черновик.'); return issues; }
  if (typeof draft.title!=='string' || !draft.title.trim() || draft.title.length>100) global('Введи название подарка до 100 символов.');
  if (draft.scenes.length<LIMITS.minScenes || draft.scenes.length>LIMITS.scenes) global('В сценарии должно быть от 2 до 12 сцен.');
  if (draft.scenes.filter(s=>s?.type==='finale').length!==1 || draft.scenes.at(-1)?.type!=='finale' || draft.scenes.at(-1)?.hidden) global('Добавь один видимый финал в конце сценария.');
  if (draft.scenes.filter(s=>s?.type==='opening').length>1 || draft.scenes.some((s,i)=>s?.type==='opening' && i!==0)) global('Обложка может быть только первой.');
  if (draft.scenes.filter(s=>s?.type==='countdown').length>1) global('Можно добавить только один обратный отсчёт.');
  if (draft.scenes.filter(s=>!s?.hidden).length<2) global('Оставь видимыми хотя бы две сцены.');
  if (draft.musicAssetId && (!mediaId(draft.musicAssetId) || (assets && !assets.has(draft.musicAssetId)))) global('Файл музыки недоступен. Добавь его заново или убери.');
  const ids = new Set();
  for (const scene of draft.scenes) {
    if (!scene || !mediaId(scene.id) || ids.has(scene.id) || !Object.hasOwn(SCENES,scene.type)) { global('Сцена повреждена или повторяется.'); continue; }
    ids.add(scene.id);
    if (scene.hidden && scene.optional) continue;
    const report = text=>issues.push({sceneId:scene.id,text});
    validateFields(sceneFields(draft,scene),scene.props,report,assets);
    const props = scene.props;
    if (!props || typeof props!=='object') continue;
    if (['countdown','invitation'].includes(scene.type) && props.localTime && !toUtc(props.localTime,props.timeZone)) report('Проверь дату и часовой пояс. Для перехода на летнее или зимнее время выбери однозначный час.');
    if (scene.type==='opening' && props.style==='capsule' && props.createdOn) {
      const gate=draft.scenes.find(s=>s?.type==='countdown'&&!s.hidden);
      if(gate?.props?.localTime && props.createdOn>gate.props.localTime.slice(0,10)) report('Дата создания капсулы позже даты её открытия.');
    }
    if (scene.type==='finale' && Boolean(props.action)!==Boolean(props.link)) report('Для кнопки финала укажи и надпись, и ссылку.');
    if (scene.type==='chapter' && props.since && props.since>new Date().toLocaleDateString('sv-SE')) report('Дата первой встречи ещё не наступила.');
    if (['cards','hotspots'].includes(scene.type) && Array.isArray(props.items) && props.items.some(item=>item && !((typeof item.text==='string' && item.text.trim()) || item.photo))) report('Добавь текст или фото для каждого предмета.');
  }
  return issues;
}

export function draftAssets(draft) {
  const ids = new Set();
  if (mediaId(draft.musicAssetId)) ids.add(draft.musicAssetId);
  function visit(value) {
    if (Array.isArray(value)) for (const item of value) visit(item);
    else if (value && typeof value==='object') {
      if (mediaId(value.photo)) ids.add(value.photo);
      for (const child of Object.values(value)) if (child && typeof child==='object') visit(child);
    }
  }
  visit(draft.scenes);
  return ids;
}

import {mountStoryPlayer} from '../site/story-player.mjs';

const data=JSON.parse(document.getElementById('poslanie-data').textContent);
globalThis.__POSLANIE_OFFLINE_ART__=data.art;
mountStoryPlayer(document.getElementById('portable-gift'),data.draft,{
  assetUrl:id=>data.media[id]||'',
  exitLabel:'Вернуться к началу',contextLabel:'Автономная копия',openedGift:true,
  onExit:()=>window.location.reload(),
});

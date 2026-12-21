import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {join} from 'node:path';
import {SCENARIOS} from '../site/scenarios.mjs';
import {encodeGift} from '../site/gift.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const target=process.env.POSLANIE_TEST_URL;
const base=target||'http://127.0.0.1:8020/';
const server=target?null:spawn('python',['-m','http.server','8020','--bind','127.0.0.1','-d','site'],{stdio:'ignore'});
let browser;

async function horizontalFit(page,context) {
  const size=await page.evaluate(()=>({
    documentWidth:document.documentElement.scrollWidth,
    viewportWidth:document.documentElement.clientWidth,
  }));
  assert.ok(size.documentWidth<=size.viewportWidth,context+' overflows: '+JSON.stringify(size));
}

async function checkMobileMotion() {
  const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
  const player=phone.locator('.story-player');
  const images=process.env.POSLANIE_MOTION_SNAPSHOTS;
  const capture=async name=>{
    if(images)await player.screenshot({path:join(images,name+'.png')});
  };
  try {
    await phone.goto(new URL('#demo=universal-words',base).href);
    const flap=player.locator('.story-envelope-flap');
    await flap.waitFor();
    assert.equal(await flap.evaluate(el=>getComputedStyle(el).transform),'none');
    await player.locator('.story-envelope-letter img').evaluate(image=>image.decode());
    await capture('poslanie-envelope-mobile');
    await player.getByRole('button',{name:'Открыть подарок',exact:true}).tap();
    await phone.waitForFunction(()=>{
      const flap=document.querySelector('.story-envelope-flap');
      return flap&&getComputedStyle(flap).transform!=='none';
    });
    await phone.waitForFunction(()=>{
      const letter=document.querySelector('.story-envelope-letter');
      return letter&&getComputedStyle(letter).transform!=='none';
    });
    if(images) {
      await player.evaluate(async shell=>{
        const {gsap}=await import('/assets/gsap.min.mjs');
        const [letter]=gsap.getTweensOf(shell.querySelector('.story-envelope-letter'));
        letter.parent.pause().seek(.75);
      });
      await capture('poslanie-opening-mobile');
      await player.evaluate(async shell=>{
        const {gsap}=await import('/assets/gsap.min.mjs');
        const [letter]=gsap.getTweensOf(shell.querySelector('.story-envelope-letter'));
        letter.parent.play();
      });
    }
    const outgoing=player.locator('.story-scene-outgoing');
    await outgoing.waitFor({state:'attached'});
    assert.equal(await outgoing.getAttribute('aria-hidden'),'true');
    await outgoing.waitFor({state:'detached'});
    assert.equal(await player.locator('.story-envelope').count(),0);
    await horizontalFit(phone,'opening a letter at 390px');

    await phone.goto(new URL('#demo=love-film',base).href);
    await player.getByRole('button',{name:'Начать историю',exact:true}).tap();
    await phone.waitForFunction(()=>{
      const photo=document.querySelector('.story-scene-view:not(.story-scene-outgoing) .story-visual img');
      return photo?.naturalWidth&&Number(photo.style.opacity)>0&&Number(photo.style.opacity)<.95;
    });
    await outgoing.waitFor({state:'detached'});
    const photo=player.locator('.story-visual img');
    await photo.evaluate(image=>image.decode());
    await phone.waitForFunction(()=>document.querySelector('.story-visual img')?.style.opacity==='');
    await capture('poslanie-photo-mobile');
    await phone.setViewportSize({width:320,height:740});
    await horizontalFit(phone,'photo scene at 320px');

    await phone.emulateMedia({reducedMotion:'reduce'});
    await phone.goto(new URL('#demo=universal-words',base).href);
    await player.getByRole('button',{name:'Открыть подарок',exact:true}).tap();
    assert.equal(await outgoing.count(),0);
    assert.equal(await player.locator('.story-envelope').count(),0);
    await horizontalFit(phone,'reduced motion at 320px');
  } finally {await phone.close();}
}

async function playDemo(page,id) {
  await page.goto(new URL('#demo='+id,base).href);
  const player=page.locator('.story-player');
  const stage=player.locator('.story-stage');
  const footer=player.locator(':scope > .story-controls');
  await player.waitFor();
  await horizontalFit(page,id+' cover');
  const replay=footer.getByRole('button',{name:/Посмотреть снова|Зажечь свечи снова/});
  const outgoing=stage.locator('.story-scene-outgoing');
  for(let i=0;i<15 && !(await replay.count());i++) {
    if(await stage.locator('.story-reveal-button').count()) {
      const cards=stage.locator('.story-reveal-button');
      const first=cards.first();
      await first.tap();
      if(id==='birthday-boxes')assert.equal(await stage.locator('.story-open-boxes').count(),1);
      if(id==='birthday-hero')assert.equal(await stage.locator('.story-open-awards').count(),1);
      await stage.getByRole('button',{name:'Закрыть карточку'}).tap();
      await first.tap();
      assert.match(await stage.getByRole('status').textContent(),/Открыто 1 из/);
      await stage.getByRole('button',{name:'Закрыть карточку'}).tap();
      for(let index=1;index<await cards.count();index++) {
        await cards.nth(index).tap();
        await stage.getByRole('button',{name:'Закрыть карточку'}).tap();
      }
    }
    const group=stage.locator('.story-inner-controls');
    if(await group.count()) {
      const forward=group.getByRole('button',{name:'Далее →',exact:true});
      const back=group.getByRole('button',{name:'← Назад',exact:true});
      if(await forward.isEnabled()) {await forward.tap();await back.tap();}
      while(await forward.isEnabled()) await forward.tap();
    }
    const candles=stage.getByRole('button',{name:'Задуть все свечи'});
    if(await candles.count()) {
      await stage.getByRole('button',{name:'Задуть свечу 1',exact:true}).tap();
      assert.equal(await stage.getByRole('button',{name:'Погашена свеча 1',exact:true}).count(),1);
      assert.equal(await stage.locator('.story-candle-smoke').evaluate(el=>getComputedStyle(el).animationName),'story-smoke');
      await candles.focus();
      await page.keyboard.press('Enter');
      await stage.locator('.story-wishes').waitFor();
    }
    const scratch=stage.getByRole('button',{name:'Открыть окно'});
    if(await scratch.count()) {
      const pane=stage.locator('canvas');
      const bounds=await pane.boundingBox();
      assert.ok(bounds);
      await page.mouse.move(bounds.x+12,bounds.y+12);
      await page.mouse.down();
      for(let row=0;row<8 && await pane.count();row++) {
        const y=bounds.y+12+row*(bounds.height-24)/7;
        await page.mouse.move(bounds.x+(row%2?bounds.width-12:12),y);
        await page.mouse.move(bounds.x+(row%2?12:bounds.width-12),y,{steps:10});
      }
      await page.mouse.up();
      await stage.locator('.story-wishes').waitFor();
      await stage.getByRole('button',{name:'Повторить эффект'}).tap();
      await scratch.tap();
      await stage.locator('.story-wishes').waitFor();
      assert.equal(await stage.locator('.story-window-open').evaluate(el=>getComputedStyle(el,'::after').animationName),'story-thaw');
    }
    const wrong=stage.getByRole('button',{name:'Торт',exact:true});
    if(await wrong.count()) {
      await wrong.tap();
      await stage.getByText('Это можно налить в термос.',{exact:true}).waitFor();
      await stage.getByRole('button',{name:'Чай',exact:true}).tap();
      await stage.getByText('Ключ найден.',{exact:true}).waitFor();
      await stage.getByRole('button',{name:'Следующая загадка'}).tap();
      await stage.getByRole('button',{name:'У окна',exact:true}).tap();
    }
    const timer=stage.getByRole('button',{name:'Показать момент открытия'});
    if(await timer.count()) {
      await stage.getByText('Демонстрация отсчёта',{exact:true}).waitFor();
      await timer.tap();
      await stage.getByText('Можно открыть послание',{exact:true}).waitFor();
      assert.equal(await stage.locator('.story-timer-ready').count(),1);
    }
    if(id==='universal-invite' && await stage.locator('.story-ticket').count()) {
      await stage.getByRole('heading',{name:'Вечерняя прогулка'}).waitFor();
      assert.equal(await stage.getByRole('button',{name:'Добавить в календарь'}).count(),0);
    }
    await horizontalFit(page,id+' scene '+String(i));
    const previous=await stage.locator('.story-scene-view:not(.story-scene-outgoing)').elementHandle();
    await footer.locator('.story-accent').tap();
    await page.waitForFunction(view=>!view.isConnected||view.inert,previous);
    await previous.dispose();
    await outgoing.waitFor({state:'detached'});
  }
  await replay.waitFor();
  await stage.locator('.story-finale').waitFor();
  if(id==='love-film') {
    await stage.getByText('Титры',{exact:true}).tap();
    await stage.getByText('Спасибо за каждый день рядом.',{exact:true}).waitFor();
  }
  await replay.tap();
  assert.equal(await footer.getByText('1 / '+SCENARIOS[id].scenes.length,{exact:true}).count(),1);
}

async function testEditor(page) {
  const workspace=page.locator('#stories');
  await page.goto(base);
  await page.locator('#story-start').tap();
  await page.getByRole('button',{name:'Создать свой сценарий'}).tap();
  await page.locator('[data-scheme="blank"]').tap();
  const inspector=workspace.locator('.studio-inspector');
  const scenes=workspace.locator('.studio-card');
  const extra=inspector.getByRole('button',{name:'Дополнительные настройки'});
  assert.equal(await extra.getAttribute('aria-expanded'),'false');
  await extra.tap();
  await inspector.getByLabel('Название подарка').fill('Локальная история');
  await inspector.getByLabel('Имя получателя').fill('Саша');
  await inspector.getByLabel('Тема оформления').selectOption('violet');
  await inspector.getByLabel('Анимации').selectOption('quiet');
  await inspector.getByLabel('Переход',{exact:true}).selectOption('slide');
  assert.equal(await extra.getAttribute('aria-expanded'),'true');
  await inspector.getByLabel('Название сцены').fill('Первый кадр');
  await inspector.getByLabel('Компоновка').selectOption('photo');
  assert.equal(await extra.getAttribute('aria-expanded'),'true');
  const text=inspector.getByLabel('Текст',{exact:true});
  const inline=workspace.getByLabel('Текст в превью',{exact:true});
  await text.fill('Первое воспоминание');
  assert.equal(await inline.inputValue(),'Первое воспоминание');
  await inline.fill('Первое воспоминание о лете');
  await inline.press('End');
  await page.keyboard.insertText('!');
  assert.equal(await text.inputValue(),'Первое воспоминание о лете!');
  assert.equal(await inline.evaluate(el=>document.activeElement===el),true);
  const title=workspace.getByLabel('Название сцены в превью',{exact:true});
  await title.fill('Первый кадр');
  assert.match(await scenes.first().textContent(),/Первый кадр/);
  const file=inspector.locator('input[type=file]');
  await file.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('plain text')});
  await inspector.getByText(/Не удалось прочитать файл/).waitFor();
  const chooser=page.waitForEvent('filechooser');
  await workspace.getByRole('button',{name:'Добавить фотографию в превью'}).tap();
  await (await chooser).setFiles('site/assets/occasions.webp');
  await inspector.getByText('occasions.webp',{exact:true}).waitFor();
  assert.equal(await extra.getAttribute('aria-expanded'),'true');
  const replacement=page.waitForEvent('filechooser');
  await workspace.getByRole('button',{name:'Заменить фотографию в превью'}).tap();
  await (await replacement).setFiles('site/assets/art/quick-winter.webp');
  await inspector.getByText('quick-winter.webp',{exact:true}).waitFor();
  await inspector.getByRole('button',{name:'Дублировать',exact:true}).tap();
  await inspector.getByLabel('Название сцены').fill('Второй кадр');
  await inspector.getByLabel('Текст',{exact:true}).fill('Второе воспоминание');
  await inspector.getByRole('button',{name:'↑ Выше',exact:true}).tap();
  assert.match(await scenes.first().textContent(),/Второй кадр/);
  await workspace.getByRole('button',{name:'Добавить слайд',exact:true}).tap();
  await workspace.locator('.studio-add-menu').getByRole('button',{name:'Галерея',exact:true}).tap();
  await inspector.getByRole('button',{name:'Удалить сцену',exact:true}).tap();
  assert.equal(await scenes.count(),3);
  assert.equal(await extra.getAttribute('aria-expanded'),'true');
  await scenes.first().tap();
  for(const width of [320,375,430]) {
    await page.setViewportSize({width,height:820});
    await horizontalFit(page,'editor at '+width);
  }
  await workspace.getByRole('button',{name:'Смотреть подарок'}).tap();
  await workspace.getByText('Второе воспоминание',{exact:true}).waitFor();
  assert.equal(await workspace.locator('.studio-inline').count(),0);
  await workspace.getByRole('img',{name:'Фото из подарка'}).waitFor();
  await workspace.getByRole('button',{name:'Следующая сцена →',exact:true}).tap();
  await workspace.getByText('Первое воспоминание о лете!',{exact:true}).waitFor();
  await workspace.getByRole('button',{name:'Следующая сцена →',exact:true}).tap();
  await workspace.locator('.story-finale').waitFor();
  await workspace.getByRole('button',{name:'← К редактору',exact:true}).tap();
  assert.equal(await extra.getAttribute('aria-expanded'),'true');
  assert.match(await workspace.locator('.studio-card[aria-current=true]').textContent(),/Второй кадр/);
  await workspace.getByRole('button',{name:'Подтвердить результат'}).tap();
  await workspace.getByText('Результат сохранён как локальный черновик.',{exact:true}).waitFor();
  await extra.tap();
  await inspector.getByLabel('Текст',{exact:true}).fill('Последняя редакция');
  assert.equal(await extra.getAttribute('aria-expanded'),'false');
  await workspace.getByRole('button',{name:'Сохранить черновик'}).tap();
  await workspace.getByText('Черновик сохранён в этом браузере.',{exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button',{name:'Продолжить черновик'}).tap();
  assert.equal(await inspector.getByLabel('Текст',{exact:true}).inputValue(),'Последняя редакция');
  assert.match(await scenes.nth(1).textContent(),/Первый кадр/);
  assert.equal(await extra.getAttribute('aria-expanded'),'false');
}


try {
  if(server) {
    for(let i=0;i<30;i++) {
      if((await fetch(base).catch(()=>null))?.ok) break;
      await delay(200);
    }
  }
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
  const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(7500);
  if(target)page.setDefaultNavigationTimeout(30000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(base);
  assert.equal(await page.locator('#landing button').count(),2);
  assert.equal(await page.locator('#landing img').count(),1);
  assert.equal(await page.locator('#story-catalog').isHidden(),true);
  assert.equal(await page.locator('#builder').isHidden(),true);
  await page.locator('.landing-art img').evaluate(image=>image.decode());
  for(const width of [320,375,430]) {
    await page.setViewportSize({width,height:820});
    await horizontalFit(page,'landing at '+width);
  }
  await page.locator('#start').tap();
  assert.equal(await page.locator('#landing').isHidden(),true);
  assert.equal(await page.locator('#builder [data-select]').count(),3);
  assert.equal(await page.locator('#story-catalog').isHidden(),true);
  await page.locator('#builder [data-home]').tap();
  await page.locator('#story-start').tap();
  assert.equal(await page.locator('#landing').isHidden(),true);
  assert.equal(await page.locator('#story-catalog').isVisible(),true);
  const covers=await page.locator('[data-scenario] img').evaluateAll(async images=>{
    await Promise.all(images.map(image=>{image.loading='eager';return image.decode();}));
    return images.map(image=>({src:image.getAttribute('src'),width:image.naturalWidth,height:image.naturalHeight,fit:getComputedStyle(image).objectFit}));
  });
  assert.equal(covers.length,12);
  assert.equal(new Set(covers.map(cover=>cover.src)).size,12);
  for(const cover of covers) {
    assert.match(cover.src,/\.webp$/);
    assert.ok(Math.abs(cover.width/cover.height-1.5)<.02);
    assert.equal(cover.fit,'cover');
  }
  for(const width of [320,375,430]) {
    await page.setViewportSize({width,height:820});
    await horizontalFit(page,'catalog at '+width);
  }
  await page.setViewportSize({width:375,height:812});
  await page.locator('[data-scenario="love-film"]').tap();
  await page.getByRole('button',{name:'Создать такой',exact:true}).waitFor();
  await page.emulateMedia({reducedMotion:'no-preference'});
  for(const id of Object.keys(SCENARIOS)) {
    await playDemo(page,id);
    const workspace=page.locator('#stories');
    await workspace.getByRole('button',{name:'Создать такой',exact:true}).tap();
    assert.equal(await workspace.getByLabel('Название подарка',{exact:true}).inputValue(),SCENARIOS[id].name);
    assert.equal(await workspace.locator('.studio-card').count(),SCENARIOS[id].scenes.length);
    await workspace.getByRole('button',{name:'Смотреть подарок'}).tap();
    await workspace.locator('.story-stage-heading').waitFor();
    await workspace.getByRole('button',{name:'← К редактору',exact:true}).tap();
    console.log('PASS demo and editor '+id);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await testEditor(page);
  console.log('PASS restore order, local photo, file validation, duplicate, delete and full preview');
  await checkMobileMotion();
  console.log('PASS mobile envelope, scene dissolve, photo reveal and reduced motion');
  const legacy=await browser.newPage({viewport:{width:1440,height:1000}});
  await legacy.goto(base);
  await horizontalFit(legacy,'desktop catalog');
  await legacy.goto(new URL('#gift='+encodeGift({template:'winter',message:'Старая ссылка работает.'}),base).href);
  await legacy.getByRole('button',{name:'Открыть подарок',exact:true}).click();
  await legacy.getByText('Старая ссылка работает.',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS desktop and legacy link');
} finally {
  await browser?.close();
  server?.kill();
}

import {createRequire} from 'node:module'; const {chromium}=createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const server=spawn('python',['-m','http.server','8019','--bind','127.0.0.1','-d','site'],{stdio:'ignore'});
await new Promise(r=>setTimeout(r,500));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true,args:['--no-sandbox']});
async function assertFitsMobileWidth(page,screen){
 const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth);
 assert.equal(fits,true,`${screen} should fit the mobile viewport`);
}
try {
 const page=await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
 page.on('pageerror',err=>{throw err});
 await page.goto('http://127.0.0.1:8019');
 await page.getByRole('heading',{name:'Подарок, созданный для близкого'}).waitFor({timeout:3000});
 await assertFitsMobileWidth(page,'Landing');
 await page.locator('#start').tap();
 await page.locator('[data-select="winter"]').tap();
 await assertFitsMobileWidth(page,'Editor');
 await page.locator('#recipient').fill('Маша');
 await page.locator('#sender').fill('Егор');
 await page.locator('#message').fill('Счастья и тепла!');
 await page.getByRole('button',{name:'Предпросмотр'}).tap();
 await page.getByRole('button',{name:'Открыть подарок'}).tap();
 await page.locator('#gift-stage').getByText('Счастья и тепла!',{exact:true}).waitFor();
 await page.locator('#gift-stage .story-particles-snow').waitFor({state:'attached'});
 await page.getByRole('button',{name:'Демо-ссылка'}).tap();
 await assertFitsMobileWidth(page,'Share controls');
 const url=await page.locator('#share-url').inputValue();
 const other=await browser.newPage({viewport:{width:1440,height:1000}});
 await other.goto(url);
 await other.getByRole('button',{name:'Открыть подарок'}).click();
 await other.getByText('Счастья и тепла!',{exact:true}).waitFor();

 await page.locator('#back-edit').click();
 await page.locator('#message').fill('Новый черновик');
 await page.locator('#photos').setInputFiles(['site/assets/occasions.webp','site/assets/art/quick-winter.webp']);
 await page.locator('#music').setInputFiles({
  name:'preview.wav',
  mimeType:'audio/wav',
  buffer:Buffer.from('UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==','base64'),
 });
 await page.getByRole('button',{name:'Предпросмотр'}).tap();
 await page.getByRole('button',{name:'Открыть подарок'}).tap();
 await page.getByRole('button',{name:'Следующая фотография'}).tap();
 assert.equal(await page.locator('#gift-stage .gallery-controls span').textContent(),'2 / 2');
 await page.locator('#gift-stage .photo-wrap img').evaluate(image=>image.decode());
 await assertFitsMobileWidth(page,'Quick slideshow');
 await page.goto(url);
 await page.getByRole('button',{name:'Открыть подарок'}).click();
 await page.locator('#gift-stage').getByText('Счастья и тепла!',{exact:true}).waitFor();
 await assertFitsMobileWidth(page,'Received gift');
 assert.equal(await page.locator('#gift-stage img[src^="blob:"], #gift-stage audio').count(),0);
 await page.locator('#received-home').click();
 await page.locator('#start').click();
 await page.locator('[data-select="winter"]').click();
 assert.equal(await page.locator('#message').inputValue(),'Новый черновик');
 assert.equal(await page.locator('#photo-list img').count(),2);
 assert.match(await page.locator('#music-name').textContent(),/preview\.wav/);

 await page.goto('http://127.0.0.1:8019');
 await other.goto('http://127.0.0.1:8019');
 await other.screenshot({path:join(tmpdir(),'poslanie-desktop.png'),fullPage:true});
 await page.screenshot({path:join(tmpdir(),'poslanie-mobile.png'),fullPage:true});
 await page.setViewportSize({width:320,height:740});
 await assertFitsMobileWidth(page,'Landing at 320px');
 await page.goto('http://127.0.0.1:8019/#gift=bad!');
 await page.getByText('Демо-ссылка недействительна.').waitFor();
 console.log('PASS: desktop, editor, interactive gift, demo share, draft preservation, mobile width and malformed link');
} finally {await browser.close();server.kill();}

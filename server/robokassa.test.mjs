import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {createApi} from './api.mjs';
import {openIndex} from './index-store.mjs';
import {sampleDraft} from '../site/scenarios.mjs';
import {TEST_TERMS} from '../site/payment-products.mjs';
import {DAY} from './config.mjs';

test('test checkout reserves the gift before payment and fulfills once from a verified callback',async()=>{
  const index=openIndex(':memory:');
  const data=new Map();
  const storage={
    put:(key,value)=>data.set(key,value),
    data:key=>data.get(key),
    removeGift:id=>{for(const key of data.keys())if(key.includes(id))data.delete(key);},
  };
  const config={origin:'https://poslanie.store',pilotToken:'pilot-test',mediaSecret:'synthetic-media-secret',
    paymentTest:{login:'synthetic-shop',password1:'only-test-checkout',password2:'only-test-callback'}};
  let now=Date.now();
  const {server,sweep}=createApi({config,index,storage,clock:()=>now,log:{warn(){},error(){}}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/api/storage';
  const request=(path,body,token)=>fetch(base+path,{
    method:body?'POST':'GET',body,headers:token?{Authorization:'Bearer '+token}:{},
  });
  const start=(draft,orderToken)=> {
    const form=new FormData();
    form.set('document',JSON.stringify({draft,orderToken,testOnly:true,terms:TEST_TERMS,retentionDays:3,linkHours:24,downloads:true}));
    return request('/payments/test/orders',form,config.pilotToken);
  };
  const state=token=>request('/payments/test/status',undefined,token).then(r=>r.json());
  const callback=(id,amount,password=config.paymentTest.password2,mode='poslanie-test')=>{
    const signature=createHash('sha256').update([amount,id,password,'Shp_mode='+mode].join(':')).digest('hex');
    return request('/payments/robokassa/result',new URLSearchParams({InvId:id,OutSum:amount,SignatureValue:signature,Shp_mode:mode}));
  };
  try {
    for (const [product,amount] of [['postcard',4900],['template',9900],['custom',14900]]) {
      const draft=sampleDraft('love-film');
      if(product!=='template')draft.templateId='custom';
      if(product==='postcard')draft.scenes[0].props.art='quick-love';
      const orderToken=randomBytes(32).toString('base64url');
      const response=await start(draft,orderToken);
      assert.equal(response.status,201,await response.clone().text());
      const pending=await response.json();
      assert.equal(pending.amount,amount);
      assert.equal(pending.product,product);
      const checkout=new URL(pending.checkout).searchParams;
      assert.equal(checkout.get('IsTest'),'1');
      assert.equal(checkout.get('OutSum'),(amount/100).toFixed(2));
      assert.equal((await start(draft,orderToken).then(r=>r.json())).invoice,pending.invoice);
      assert.equal((await state(orderToken)).link,undefined);
      assert.equal((await state(orderToken)).status,'pending');
      assert.equal((await callback(pending.invoice,'1.00')).status,400);
      assert.equal((await callback(pending.invoice,checkout.get('OutSum'),'bad')).status,403);
      assert.equal((await callback(pending.invoice,checkout.get('OutSum'),undefined,'live')).status,400);
      if(product==='custom') {
        now+=DAY;
        await sweep();
        assert.equal(await (await callback(pending.invoice,'149.000000')).text(),'OK'+pending.invoice);
        assert.equal((await state(orderToken)).status,'review');
        continue;
      }
      const signals=await Promise.all([callback(pending.invoice,checkout.get('OutSum')),callback(pending.invoice,checkout.get('OutSum'))]);
      for(const signal of signals)assert.equal(await signal.text(),'OK'+pending.invoice);
      const gift=await state(orderToken);
      assert.equal(gift.status,'fulfilled');
      assert.equal((await state(orderToken)).link,gift.link);
      assert.equal((await request('/view',undefined,gift.link)).status,200);
      assert.equal((await request('/manage',undefined,gift.owner)).status,200);
    }
    assert.equal((await request('/payments/test/status',undefined,'1')).status,404);
    config.paymentTest=null;
    assert.equal((await callback(1,'49.00','only-test-callback')).status,404);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    index.close();
  }
});

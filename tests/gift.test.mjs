import test from 'node:test';
import assert from 'node:assert/strict';
test('the three approved templates exist', async () => {
  const {TEMPLATES}=await import('../site/gift.mjs');
  assert.deepEqual(Object.keys(TEMPLATES), ['love','winter','birthday']);
});
test('text gift round trips without carrying media', async () => {
  const {encodeGift,decodeGift}=await import('../site/gift.mjs');
  const draft={template:'winter',recipient:'Маша ❤️',sender:'Егор',message:'Счастья! <script>',photos:['secret'],music:'local'};
  assert.deepEqual(decodeGift(encodeGift(draft)),{template:'winter',recipient:'Маша ❤️',sender:'Егор',message:'Счастья! <script>'});
});
test('malformed, oversize and unknown template links are rejected',async()=>{
  const {decodeGift,normalizeDraft}=await import('../site/gift.mjs');
  assert.equal(decodeGift('bad!'),null);
  assert.equal(decodeGift('x'.repeat(50000)),null);
  assert.equal(normalizeDraft({template:'unknown'}),null);
});
test('text inputs are trimmed and bounded',async()=>{
  const {normalizeDraft}=await import('../site/gift.mjs');
  const d=normalizeDraft({template:'love',recipient:'  Лена  ',sender:'s'.repeat(100),message:'Я'.repeat(1500)});
  assert.equal(d.recipient,'Лена');assert.equal(d.sender.length,80);assert.equal(d.message.length,1000);
});

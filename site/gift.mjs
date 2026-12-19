export const TEMPLATES=Object.freeze({
 love:{name:'Любимому человеку',title:'Для тебя',symbol:'♡',intro:'Маленькое признание для самого важного человека.',defaultMessage:'Спасибо, что ты есть. Каждый момент с тобой — особенный.'},
 winter:{name:'Новый год',title:'С Новым годом!',symbol:'✧',intro:'Немного волшебства в самый сказочный вечер.',defaultMessage:'Пусть новый год будет полон светлых моментов и счастливых встреч!'},
 birthday:{name:'День рождения',title:'С днём рождения!',symbol:'✦',intro:'Твой день, твои мечты и самые тёплые пожелания.',defaultMessage:'Пусть каждый день приносит радость, а мечты становятся реальностью!'}
});
const clean=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
export function normalizeDraft(value){
 if(!value||typeof value!=='object'||!Object.hasOwn(TEMPLATES,value.template))return null;
 return {template:value.template,recipient:clean(value.recipient,80),sender:clean(value.sender,80),message:clean(value.message,1000)};
}
export function encodeGift(value){
 const draft=normalizeDraft(value);
 if(!draft)throw new TypeError('Unknown template');
 const bytes=new TextEncoder().encode(JSON.stringify(draft));
 return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
export function decodeGift(value){
 if(typeof value!=='string'||value.length>15000||!/^[A-Za-z0-9_-]+$/.test(value))return null;
 try{
  const bytes=Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
  return normalizeDraft(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
 }catch{return null;}
}

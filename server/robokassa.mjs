import {createHash,timingSafeEqual} from 'node:crypto';
import {ApiError} from './config.mjs';
import {body} from './content.mjs';

const marker='poslanie-test';
const signed='Shp_mode='+marker;
const signature=parts=>createHash('sha256').update(parts.join(':'),'utf8').digest('hex');
const invalid=()=>new ApiError(400,'payment_callback','Некорректное тестовое уведомление.');

export function checkout(config,order,name) {
  const sum=(order.amount/100).toFixed(2);
  const url=new URL('https://auth.robokassa.ru/Merchant/Index.aspx');
  url.search=new URLSearchParams({
    MerchantLogin:config.login, OutSum:sum, InvId:String(order.id), Description:name,
    SignatureValue:signature([config.login,sum,order.id,config.password1,signed]),
    IsTest:'1', Culture:'ru', Encoding:'utf-8', Shp_mode:marker,
  });
  return url.href;
}

function one(form,name) {
  const values=form.getAll(name);
  if(values.length!==1||!values[0])throw invalid();
  return values[0];
}

export async function receiveResult(request,config) {
  if(!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers['content-type']||'')) {
    throw new ApiError(415,'payment_callback','Ожидаются данные формы.');
  }
  const form=new URLSearchParams((await body(request,4096)).toString('utf8'));
  if([...form.keys()].some(key=>/^shp_/i.test(key)&&key!=='Shp_mode')||one(form,'Shp_mode')!==marker)throw invalid();
  const id=one(form,'InvId'),sum=one(form,'OutSum'),received=one(form,'SignatureValue');
  const match=/^(0|[1-9]\d{0,7})(?:\.(\d{1,2})0{0,4})?$/.exec(sum);
  if(!match||!/^[1-9]\d{0,9}$/.test(id)||Number(id)>2147483647||!/^[a-f0-9]{64}$/i.test(received))throw invalid();
  const expected=signature([sum,id,config.password2,signed]);
  if(!timingSafeEqual(Buffer.from(received,'hex'),Buffer.from(expected,'hex'))) {
    throw new ApiError(403,'payment_signature','Подпись уведомления не совпала.');
  }
  return {id:Number(id),amount:Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'))};
}

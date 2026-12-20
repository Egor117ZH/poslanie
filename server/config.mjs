const MAX_GIFT_DAYS=30;

export const LIMITS=Object.freeze({
  request:28*1024*1024, document:96*1024, image:8*1024*1024, audio:15*1024*1024,
  assets:18, total:24*1024*1024, pixels:24000000,
  retentionDays:MAX_GIFT_DAYS, linkHours:MAX_GIFT_DAYS*24, maxPilotGifts:40,
});
export const HOUR=3600000;
export const DAY=24*HOUR;

export class ApiError extends Error {
  constructor(status,code,message) {super(message);this.status=status;this.code=code;}
}

function getSecret(env,key) {
  const value=env[key];
  if(typeof value!=='string' || value.trim()!==value || !value) throw new Error('Missing or invalid server environment variable '+key);
  return value;
}

export function configuration(env=process.env) {
  if(env.POSLANIE_STORAGE_MODE!=='pilot') throw new Error('Set POSLANIE_STORAGE_MODE=pilot for synthetic tests only.');
  const origin=new URL(env.POSLANIE_ORIGIN||'https://poslanie.store');
  if(origin.protocol!=='https:' || origin.href!==origin.origin+'/' || origin.username || origin.password) throw new Error('Invalid HTTPS POSLANIE_ORIGIN');
  if((env.POSLANIE_S3_ENDPOINT||'https://s3.twcstorage.ru')!=='https://s3.twcstorage.ru') throw new Error('Invalid Timeweb S3 endpoint.');
  const bucket=env.POSLANIE_S3_BUCKET||'poslanie-gifts';
  if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('Invalid S3 bucket.');
  const pilotToken=getSecret(env,'POSLANIE_PILOT_TOKEN');
  const mediaSecret=getSecret(env,'POSLANIE_MEDIA_SECRET');
  if(!/^[a-f0-9]{64}$/i.test(pilotToken)||!/^[a-f0-9]{64}$/i.test(mediaSecret)||pilotToken===mediaSecret) throw new Error('Provide two distinct 32-byte random hexadecimal application secrets.');
  const port=Number(env.POSLANIE_PORT||8788);
  if(!Number.isInteger(port)||port<1024||port>65535) throw new Error('Invalid POSLANIE_PORT');
  const flag=env.POSLANIE_ROBOKASSA_TEST||'0';
  if(!['0','1'].includes(flag))throw new Error('Missing or invalid server environment variable POSLANIE_ROBOKASSA_TEST');
  let paymentTest=null;
  if(flag==='1') {
    const login=getSecret(env,'ROBOKASSA_TEST_MERCHANT_LOGIN');
    const password1=getSecret(env,'ROBOKASSA_TEST_PASSWORD_1'),password2=getSecret(env,'ROBOKASSA_TEST_PASSWORD_2');
    if(!/^[a-z0-9._-]{1,80}$/i.test(login))throw new Error('Missing or invalid server environment variable ROBOKASSA_TEST_MERCHANT_LOGIN');
    if(password1===password2)throw new Error('Provide two distinct Robokassa test passwords.');
    paymentTest={login,password1,password2};
  }
  return {
    origin:origin.origin,pilotToken,mediaSecret,port,paymentTest,
    database:env.POSLANIE_DB||'/var/lib/poslanie-storage/index.sqlite',
    font:env.POSLANIE_PDF_FONT||'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    endpoint:'https://s3.twcstorage.ru',bucket,region:'ru-1',
    credentials:{accessKeyId:getSecret(env,'AWS_ACCESS_KEY_ID'),secretAccessKey:getSecret(env,'AWS_SECRET_ACCESS_KEY')},
  };
}

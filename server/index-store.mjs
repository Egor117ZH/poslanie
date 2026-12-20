import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {ApiError,DAY,HOUR,LIMITS} from './config.mjs';

export const randomToken=()=>randomBytes(32).toString('base64url');
export const validToken=value=>typeof value==='string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const validId=value=>typeof value==='string' && /^[a-z0-9-]{1,60}$/i.test(value);
export const digest=value=>createHash('sha256').update(value).digest('hex');
export const equal=(left,right)=>timingSafeEqual(Buffer.from(digest(left),'hex'),Buffer.from(digest(right),'hex'));
export const missing=()=>new ApiError(404,'unknown','Подарок не найден.');
export const expired=()=>new ApiError(410,'expired','Эта ссылка больше не действует.');

export function life(input,now,expires=null) {
  const days=input.retentionDays;
  const hours=input.linkHours;
  if(expires===null && (!Number.isInteger(days)||days<1||days>LIMITS.retentionDays)) throw new ApiError(422,'retention','Укажи срок хранения от 1 до 30 дней.');
  if(!Number.isInteger(hours)||hours<1||hours>LIMITS.linkHours) throw new ApiError(422,'link_ttl','Укажи срок ссылки от 1 до '+LIMITS.linkHours+' часов.');
  const until=expires??(now+days*DAY);
  if(until<=now) throw expired();
  return {until,linkUntil:Math.min(now+hours*HOUR,until)};
}

export function openIndex(path) {
  const db=new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;');
  db.exec('CREATE TABLE IF NOT EXISTS gifts (id TEXT PRIMARY KEY, owner_hash TEXT UNIQUE, state TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, opens INTEGER, downloads INTEGER NOT NULL, removed INTEGER);');
  db.exec('CREATE TABLE IF NOT EXISTS links (hash TEXT PRIMARY KEY, gift_id TEXT NOT NULL, expires INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);');
  db.exec('CREATE INDEX IF NOT EXISTS gift_lifetime ON gifts (state, expires); CREATE INDEX IF NOT EXISTS gift_links ON links (gift_id);');
  db.exec('CREATE TABLE IF NOT EXISTS rk_test (id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT UNIQUE NOT NULL, gift_id TEXT UNIQUE NOT NULL, product TEXT NOT NULL, amount INTEGER NOT NULL, terms TEXT NOT NULL, days INTEGER NOT NULL, hours INTEGER NOT NULL, created INTEGER NOT NULL, paid INTEGER, state TEXT NOT NULL);');
  const sql=(q,...args)=>db.prepare(q).run(...args);
  const row=(q,...args)=>db.prepare(q).get(...args);
  const transaction=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try {const value=fn();db.exec('COMMIT');return value;}
    catch(error) {db.exec('ROLLBACK');throw error;}
  };

  function reserveGift({until,opens,downloads,now},owner) {
      const {count}=row("SELECT COUNT(*) AS count FROM gifts WHERE state <> 'removed'");
      if(count>=LIMITS.maxPilotGifts) throw new ApiError(429,'pilot_capacity','Достигнут технический лимит тестового хранилища.');
      const id=randomUUID();
      sql("INSERT INTO gifts VALUES (?,?,'writing',?,?,?,?,NULL)",id,digest(owner),now,until,opens,Number(downloads));
      return id;
  }

  function reserve(settings) {
    return transaction(()=>{
      const owner=randomToken();
      return {id:reserveGift(settings,owner),owner};
    });
  }

  function testOrder(token) {
    if(!validToken(token))throw missing();
    return row('SELECT rk_test.*, gifts.state AS gift_state, gifts.expires AS gift_expires FROM rk_test LEFT JOIN gifts ON gifts.id=rk_test.gift_id WHERE rk_test.token_hash=?',digest(token));
  }

  function reserveTest(settings,{token,owner,product,amount,terms,days,hours}) {
    return transaction(()=>{
      const existing=testOrder(token);
      if(existing)return {order:existing,created:false};
      const id=reserveGift({...settings,until:settings.now+DAY},owner);
      const result=sql("INSERT INTO rk_test (token_hash,gift_id,product,amount,terms,days,hours,created,state) VALUES (?,?,?,?,?,?,?,?,'preparing')",
        digest(token),id,product,amount,terms,days,hours,settings.now);
      if(result.lastInsertRowid>2147483647)throw new Error('Test invoice sequence exhausted');
      return {order:testOrder(token),created:true};
    });
  }

  function testPrepared(id) {
    return transaction(()=>{
      const test=row("SELECT gift_id FROM rk_test WHERE id=? AND state='preparing'",id);
      if(!test||sql("UPDATE gifts SET state='awaiting_payment' WHERE id=? AND state='writing'",test.gift_id).changes!==1)throw expired();
      sql("UPDATE rk_test SET state='pending' WHERE id=?",id);
    });
  }

  function acceptTest(id,amount,now,linkFor) {
    return transaction(()=>{
      const test=row('SELECT * FROM rk_test WHERE id=? AND amount=?',id,amount);
      if(!test||test.state==='preparing')return false;
      if(test.paid!==null)return true;
      if(test.created+DAY<=now||test.state!=='pending') {
        sql("UPDATE rk_test SET state='review',paid=? WHERE id=?",now,id);
        return true;
      }
      const expires=now+test.days*DAY;
      const changed=sql("UPDATE gifts SET state='ready',created=?,expires=? WHERE id=? AND state='awaiting_payment'",now,expires,test.gift_id).changes;
      if(changed)sql('INSERT INTO links (hash,gift_id,expires) VALUES (?,?,?)',
        digest(linkFor(test.token_hash)),test.gift_id,Math.min(expires,now+test.hours*HOUR));
      sql('UPDATE rk_test SET state=?,paid=? WHERE id=?',changed?'fulfilled':'review',now,id);
      return true;
    });
  }

  function publish(id,linkUntil) {
    return transaction(()=>{
      if(sql("UPDATE gifts SET state='ready' WHERE id=? AND state='writing'",id).changes!==1) throw new Error('Invalid publish state');
      return newLink(id,linkUntil);
    });
  }

  function newLink(id,until) {
    const link=randomToken();
    sql('UPDATE links SET revoked=1 WHERE gift_id=? AND revoked=0',id);
    sql('INSERT INTO links (hash,gift_id,expires) VALUES (?,?,?)',digest(link),id,until);
    return link;
  }

  function owner(token) {
    if(!validToken(token)) throw missing();
    const gift=row('SELECT * FROM gifts WHERE owner_hash=?',digest(token));
    if(!gift) throw missing();
    return gift;
  }

  function viewer(hash,now) {
    const gift=row('SELECT gifts.*, links.expires AS link_expires, links.revoked FROM links JOIN gifts ON gifts.id=links.gift_id WHERE links.hash=?',hash);
    if(!gift) throw missing();
    if(gift.state!=='ready'||gift.revoked||gift.expires<=now||gift.link_expires<=now) throw expired();
    return gift;
  }

  function manage(token,action,input,now) {
    return transaction(()=>{
      const gift=owner(token);
      if(action==='delete') {
        if(gift.state!=='removed') tombstone(gift.id);
        return {...gift,state:gift.state==='removed'?'removed':'deleting'};
      }
      if(gift.state!=='ready'||gift.expires<=now) throw expired();
      if(action==='settings') {
        const downloads=input.downloads;
        if(typeof downloads!=='boolean') throw new ApiError(422,'downloads','Укажи, доступны ли скачивания.');
        const days=input.retentionDays;
        if(!Number.isInteger(days)||days<1||days>LIMITS.retentionDays) throw new ApiError(422,'retention','Укажи срок хранения от 1 до 30 дней с момента публикации.');
        const until=gift.created+days*DAY;
        if(gift.opens && gift.opens>=until) throw new ApiError(422,'opens_after_delete','Подарок должен храниться до даты открытия.');
        if(until<=now) throw new ApiError(422,'retention_past','Выбранный срок уже прошёл. Для остановки хранения удали подарок.');
        sql('UPDATE gifts SET downloads=?, expires=? WHERE id=?',Number(downloads),until,gift.id);
        sql('UPDATE links SET expires=MIN(expires,?) WHERE gift_id=?',until,gift.id);
      }
      if(action==='revoke') sql('UPDATE links SET revoked=1 WHERE gift_id=?',gift.id);
      let link=null;
      if(action==='link'||action==='rotate') {
        const {linkUntil}=life(input,now,gift.expires);
        if(gift.opens!==null&&gift.opens>=linkUntil) throw new ApiError(422,'link_before_open','Ссылка должна действовать после открытия подарка.');
        if(action==='rotate') link=newLink(gift.id,linkUntil);
        else if(sql('UPDATE links SET expires=? WHERE gift_id=? AND revoked=0 AND expires>?',linkUntil,gift.id,now).changes!==1) {
          throw new ApiError(410,'expired','Эта ссылка больше не действует. Создай новую ссылку.');
        }
      }
      return {...owner(token),link};
    });
  }

  function tombstone(id) {
    sql("UPDATE gifts SET state='deleting' WHERE id=? AND state<>'removed'",id);
    sql('UPDATE links SET revoked=1 WHERE gift_id=?',id);
  }

  function beginCleanup(now) {
    return transaction(()=>{
      sql("UPDATE gifts SET state='deleting' WHERE (state IN ('ready','awaiting_payment') AND expires<=?) OR (state='writing' AND created<=?)",now,now-30*60000);
      return db.prepare("SELECT id FROM gifts WHERE state='deleting' ORDER BY created LIMIT 40").all().map(row=>row.id);
    });
  }

  return {
    reserve,publish,owner,viewer,manage,beginCleanup,tombstone,reserveTest,testOrder,testPrepared,acceptTest,
    linkInfo:id=>row('SELECT expires FROM links WHERE gift_id=? AND revoked=0',id),
    removed:(id,now)=>sql("UPDATE gifts SET state='removed', removed=? WHERE id=?",now,id),
    trim:now=>transaction(()=>{
      sql("DELETE FROM links WHERE gift_id IN (SELECT id FROM gifts WHERE state='removed' AND removed<?)",now-30*DAY);
      sql("DELETE FROM gifts WHERE state='removed' AND removed<?",now-30*DAY);
      sql('DELETE FROM links WHERE (revoked=1 OR expires<?) AND expires<?',now,now-30*DAY);
    }),
    close:()=>db.close(),
  };
}

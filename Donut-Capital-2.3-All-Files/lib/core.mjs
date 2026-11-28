import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';
import { answerQuestion } from './assistant.mjs';
const defaultTeamName='The Big Leagues';
const validTeamName=n=>typeof n==='string'&&n.trim().length>=1&&n.trim().length<=40&&!/[\x00-\x1f\x7f]/.test(n);
export const hash = x => createHash('sha256').update(x).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const eq = (a,b) => typeof b==='string' && /^[a-f0-9]{64}$/.test(b) && timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(b,'hex'));
const validName = n => typeof n==='string' && /^[A-Za-z0-9_]{1,16}$/.test(n) && !['constructor','prototype','__proto__'].includes(n.toLowerCase());
const bad = k => ['constructor','prototype','__proto__'].includes(k);
const obj = x => x!==null && typeof x==='object' && !Array.isArray(x);
const response = (status,data) => Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const error=(status,msg)=>response(status,{error:msg});
const auth=req=>{let a=req.headers.get('authorization')||'';return a.startsWith('Bearer ')&&a.length<200?a.slice(7):''};
async function body(req){let raw=await req.text();if(Buffer.byteLength(raw)>65536)throw Error('Request too large');let d=JSON.parse(raw);if(!obj(d))throw Error('Invalid body');return d;}
function items(d){if(!obj(d)||Object.keys(d).length>1024)throw Error('Invalid items');let out=Object.create(null);for(let [k,v] of Object.entries(d)){if(!/^(?:[a-z0-9_]+:)?[a-z0-9_./-]{1,120}$/.test(k)||bad(k)||!Number.isSafeInteger(v)||v<1||v>1000000)throw Error('Invalid item');k=k.replace(/^minecraft:/,'');if(bad(k))throw Error('Invalid item');out[k]=(out[k]||0)+v;}return out;}
function notices(d,now){if(!Array.isArray(d)||d.length>50)throw Error('Invalid notices');return d.map(e=>{if(!obj(e)||Object.keys(e).sort().join(',')!=='amount,at,id,item,kind,quantity'||typeof e.id!=='string'||!/^[0-9a-f-]{36}$/.test(e.id)||!['purchase','sale'].includes(e.kind)||typeof e.item!=='string'||!/^[A-Za-z0-9][A-Za-z0-9 _'().:-]{0,79}$/.test(e.item)||!Number.isSafeInteger(e.quantity)||e.quantity<1||e.quantity>1000000||!Number.isSafeInteger(e.at)||e.at<=0||e.at>now+60000||typeof e.amount!=='string'||!/^\d{1,16}(?:\.\d{1,2})?$/.test(e.amount)||+e.amount<=0||+e.amount>1e15)throw Error('Invalid trade notice');return {...e,source:'client_notice_unverified'};});}
export async function read(store,key){return await store.get(key,{type:'json'});}
// Conditional writes protect concurrent snapshots. No cross-player monetary transfers are stored here.
async function mutate(store,key,fn){for(let i=0;i<6;i++){let previous=await store.getWithMetadata(key,{type:'json'});let result=fn(previous?.data??null);if(result.reply)return result.reply;let written=await store.setJSON(key,result.data,previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true});if(written.modified)return result.done;}return error(409,'Concurrent update; retry');}
export function makeHandler(store,env=process.env,clock=Date.now){return async req=>{try{const path=new URL(req.url).pathname,key=auth(req),now=clock();if(!['/api/team','/api/snapshot','/api/admin','/api/assistant'].includes(path))return error(404,'Not found');if(path==='/api/admin'){
  if(typeof env.CAPITAL_ADMIN_KEY!=='string'||!env.CAPITAL_ADMIN_KEY)return error(503,'Missing Worker secret CAPITAL_ADMIN_KEY. Add it in Cloudflare Settings → Variables and Secrets.');
  if(env.CAPITAL_ADMIN_KEY.length<32)return error(503,'CAPITAL_ADMIN_KEY must be at least 32 characters.');
  if(!eq(key,hash(env.CAPITAL_ADMIN_KEY)))return error(401,'Admin key required');
  if(req.method==='GET'){let roster=await read(store,'roster');return response(200,{initialized:!!roster?.read_hash,teamName:roster?.team_name||defaultTeamName,players:Object.values(roster?.players||{}).map(p=>p.name)});}
  if(req.method!=='POST')return error(405,'Method not allowed');let d;try{d=await body(req)}catch{return error(400,'Invalid request');}
  if(d.action==='rotate-read'){let newKey=token();return mutate(store,'roster',old=>({data:{...old,team_name:old?.team_name||defaultTeamName,players:old?.players||{},read_hash:hash(newKey)},done:response(200,{teamKey:newKey})}));}
  if(d.action==='rename-team'&&validTeamName(d.name))return mutate(store,'roster',old=>({data:{...old,players:old?.players||{},team_name:d.name.trim()},done:response(200,{teamName:d.name.trim()})}));
  if(d.action==='add-player'&&validName(d.name)){let newKey=token(),n=d.name.toLowerCase();return mutate(store,'roster',old=>{if(!old?.read_hash)return {reply:error(409,'Generate team key first')};if(!Object.hasOwn(old.players,n)&&Object.keys(old.players).length>=12)return {reply:error(400,'Maximum 12 players')};return {data:{...old,players:{...old.players,[n]:{name:d.name,write_hash:hash(newKey)}}},done:response(200,{player:d.name,playerKey:newKey})};});}
  return error(400,'Invalid action or Minecraft username');
}
if(path==='/api/team'&&req.method!=='GET'||path==='/api/snapshot'&&req.method!=='POST')return error(405,'Method not allowed');
let roster=await read(store,'roster');if(!roster?.read_hash)return error(503,'Team not initialized');
if(path==='/api/assistant'){
 if(req.method!=='POST')return error(405,'Method not allowed');
 if(!eq(key,roster.read_hash))return error(401,'Team read key required');
 let d;try{d=await body(req)}catch{return error(400,'Invalid request');}
 return answerQuestion(store,env,roster,d,now);
}
if(path==='/api/team'){
 if(!eq(key,roster.read_hash))return error(401,'Team read key required');
 let market=await read(store,'market')||{players:{},quotes:{}};
 let players=await Promise.all(Object.entries(roster.players).map(async ([n,p])=>({name:p.name,...await read(store,'player/'+n),...market.players?.[n]})));
 return response(200,{teamName:roster.team_name||defaultTeamName,players,quotes:market.quotes||{},market:{movers:market.movers||null,catalog:market.catalog||null,status:market.status||null,configured:!!env.DONUTSTATS_API_KEY},aiConfigured:!!env.AI});
}
let d,updates,events;try{d=await body(req);if(!validName(d.player)||!Object.hasOwn(d,'inventory')||Object.keys(d).some(k=>!['player','inventory','ender_chest','trade_notices'].includes(k)))throw Error('Invalid player or fields');updates={inventory:items(d.inventory)};if(Object.hasOwn(d,'ender_chest'))updates.ender_chest=items(d.ender_chest);events=notices(d.trade_notices??[],now);}catch{return error(400,'Invalid snapshot');}
let n=d.player.toLowerCase(),p=Object.hasOwn(roster.players,n)?roster.players[n]:null;if(!p||!eq(key,p.write_hash))return error(401,'Invalid player key');
return mutate(store,'player/'+n,old=>{let data=old||{};if(now-(data.inventory?.at??0)<900)return {reply:error(429,'Too frequent')};for(let [loc,values] of Object.entries(updates)){let prev=data[loc]?.items;if(prev){let changes=Object.create(null);for(let k of new Set([...Object.keys(prev),...Object.keys(values)])){let v=(Object.hasOwn(values,k)?values[k]:0)-(Object.hasOwn(prev,k)?prev[k]:0);if(v)changes[k]=v;}if(Object.keys(changes).length)data.activity=[...(data.activity||[]),{at:now,location:loc,changes}].slice(-100);}data[loc]={at:now,items:values};}let ledger=data.trade_notices||[],seen=new Set(ledger.map(e=>e.id));for(let e of events)if(!seen.has(e.id)){ledger.push(e);seen.add(e.id);}if(ledger.length>20000||Buffer.byteLength(JSON.stringify({...data,trade_notices:ledger}))>1800000)return {reply:error(507,'Trade history limit reached; administrator must archive')};data.trade_notices=ledger;return {data,done:response(200,{ok:true,at:now})};});
}catch(e){console.error('Donut Capital request failed:',e?.name||'Error');return error(500,'Backend unavailable');}};}

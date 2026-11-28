import {read} from './core.mjs';
const root='https://api.donutstats.io/v1/';
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const stamp=(v,now)=>typeof v==='number'&&v>0&&v<=now+60000?v:null;
const validKey=k=>typeof k==='string'&&k.length<=160&&/^[a-z0-9_./-]+(?:\[[a-z0-9_,:./-]+\])?$/.test(k)&&!['__proto__','constructor','prototype'].includes(k);
function quote(item,now){if(!item||!validKey(item.key))return null;const p=item.prices||{},at=stamp(p.updatedAt,now);if(!at)return null;const nonneg=v=>num(v)!==null&&v>=0?v:null;return {key:item.key,name:String(item.name||item.key).slice(0,100),price:nonneg(p.price),bid:nonneg(p.bid),listings:nonneg(p.listings),demand:nonneg(p.demand),quantity:nonneg(p.quantity),change1d:num(item.change1d),change7d:num(item.change7d),spark:Array.isArray(item.spark)?item.spark.slice(-30).map(nonneg):Array.isArray(item.daily)?item.daily.slice(-30).map(x=>nonneg(x?.price)):[],at,checked:now};}
export default async function refreshEconomy(s,env,clock=Date.now,fetcher=fetch){
 const now=clock(),key=env.DONUTSTATS_API_KEY;
 if(!key)return new Response('Economy provider not configured');
 let roster=await read(s,'roster');if(!roster?.read_hash)return new Response('No team');
 // Reserve one 15-minute time slot (max four calls per slot, 16 per UTC hour).
 let slot=Math.floor(now/900000),old=await s.getWithMetadata('economy_slot',{type:'json'});
 if(old?.data?.slot>=slot)return new Response('Already attempted this interval');
 let lock=await s.setJSON('economy_slot',{slot},old?{onlyIfMatch:old.etag}:{onlyIfNew:true});if(!lock.modified)return new Response('Refresh already reserved');
 let market=await read(s,'market')||{players:{},quotes:{}};market.players??={};market.quotes??={};let state=market.status||{},errors=[],success=0,stopped=false;
 async function get(path){if(stopped)return null;try{let r=await fetcher(root+path,{headers:{'x-api-key':key,'User-Agent':'DonutCapital/Cloudflare'},signal:AbortSignal.timeout(18000)});if(!r.ok){errors.push({endpoint:path.split('?')[0].split('/')[0],code:r.status});if([401,403,429].includes(r.status))stopped=true;return null;}let d=await r.json();success++;return d;}catch{errors.push({endpoint:path.split('/')[0].split('?')[0],code:'network'});return null;}}
 let names=Object.entries(roster.players||{}),inventories=await Promise.all(names.map(([n])=>read(s,'player/'+n)));
 let ids=[...new Set(inventories.flatMap(p=>['inventory','ender_chest'].flatMap(k=>Object.keys(p?.[k]?.items||{}))))].filter(validKey);
 // 1 movers request, 1 catalog/held item request, up to 2 balance requests.
 let m=await get('items/movers?limit=10');
 if(Array.isArray(m?.gainers)&&Array.isArray(m?.losers)){market.movers={gainers:m.gainers.map(x=>quote(x,now)).filter(Boolean).slice(0,10),losers:m.losers.map(x=>quote(x,now)).filter(Boolean).slice(0,10),at:now};}
 let held=ids.sort((a,b)=>(market.quotes[a]?.checked||0)-(market.quotes[b]?.checked||0));
 if(slot%2===0||!held.length){let page=state.nextPage||1;let d=await get('items?limit=200&page='+page);if(Array.isArray(d?.entries)){let entries=d.entries.map(x=>quote(x,now)).filter(Boolean);market.catalog={entries:entries.slice(0,200),page,at:now,total:num(d.total)};for(let q of entries)if(ids.includes(q.key))market.quotes[q.key]=q;state.nextPage=page>=Math.max(1,Math.ceil((d.total||200)/200))?1:page+1;}}
 else {let k=held[0],d=await get('items/'+encodeURIComponent(k));let q=quote(d?.item,now);if(q&&q.key===k)market.quotes[k]=q;else market.quotes[k]={...(market.quotes[k]||{}),checked:now};}
 for(let [n,p] of names.sort((a,b)=>(market.players[a[0]]?.checked||0)-(market.players[b[0]]?.checked||0)).slice(0,2)){
 let d=await get('players/'+encodeURIComponent(p.name)+'?lookup=auto'),v=num(d?.player?.stats?.money),at=stamp(d?.player?.statsUpdatedAt,now);let prev=market.players[n]||{};market.players[n]={...prev,checked:now};if(v!==null&&v>=0&&at&&at>(prev.balance?.at||0)){let b={value:v,at};market.players[n]={...prev,checked:now,balance:b,balance_history:[...(prev.balance_history||[]),b].slice(-300)};}}
 // Retain genuine, distinct quote observations across rotating catalog pages.
 // No additional provider calls. Cap total history and keep only recent points.
 let history=market.quoteHistory||{};
 let visible=[...Object.values(market.quotes),...(market.catalog?.entries||[]),...(market.movers?.gainers||[]),...(market.movers?.losers||[])].filter(q=>q&&validKey(q.key)&&typeof q.price==='number'&&Number.isFinite(q.price)&&q.price>=0&&Number.isFinite(q.at)&&q.at>0&&q.at<=now);
 for(let q of visible){let old=history[q.key]||[],byTime=new Map(old.map(p=>[p.at,p.value]));byTime.set(q.at,q.price);history[q.key]=[...byTime].sort((a,b)=>a[0]-b[0]).slice(-16).map(([at,value])=>({at,value}));}
 market.quoteHistory=Object.fromEntries(Object.entries(history).sort((a,b)=>(ids.includes(b[0])?1:0)-(ids.includes(a[0])?1:0)||(b[1].at(-1)?.at||0)-(a[1].at(-1)?.at||0)).slice(0,300));
 for(let q of visible){delete q.observedQuotes;if(market.quoteHistory[q.key])q.observedQuotes=market.quoteHistory[q.key];}
 // Keep currently held quotes and old held quotes up to a bounded cache size.
 market.quotes=Object.fromEntries(Object.entries(market.quotes).sort((a,b)=>(ids.includes(b[0])?1:0)-(ids.includes(a[0])?1:0)||(b[1].checked||0)-(a[1].checked||0)).slice(0,1000));
 market.status={...state,lastAttempt:now,lastSuccess:success?now:state.lastSuccess||null,success,errors,configured:true};
 await s.setJSON('market',market);return new Response(success?'Refresh attempted':'No successful API response');
}

// Original, deterministic statistical models. No third-party services, no fabricated observations.
const valid=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const median=a=>{let b=[...a].sort((x,y)=>x-y),n=b.length;return n?(b[(n-1)>>1]+b[n>>1])/2:null};
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const DAY=86400000;
function linear(points){let x0=points[0].at,x=points.map(p=>(p.at-x0)/DAY),y=points.map(p=>p.value),mx=mean(x),my=mean(y),den=x.reduce((s,v)=>s+(v-mx)**2,0);if(!den)return null;let slope=x.reduce((s,v,i)=>s+(v-mx)*(y[i]-my),0)/den;return t=>Math.max(0,my+slope*((t-x0)/DAY-mx));}
// Walk-forward model selection: fit only earlier observations, evaluate on later points.
// The historical error envelope is descriptive, NOT a calibrated prediction interval.
export function forecast(raw,{now=Date.now(),maxAge=3*DAY,maxGap=7*DAY,initialIntervalMs=null}={}){
 let byTime=new Map();for(const p of raw||[])if(valid(p?.value)&&Number.isFinite(p.at)&&p.at>0&&p.at<=now)byTime.set(p.at,p.value);
 let a=[...byTime].sort((x,y)=>x[0]-y[0]).slice(-30).map(([at,value])=>({at,value}));
 let base={samples:a.length,lastAt:a.at(-1)?.at??null,last:a.at(-1)?.value??null};
 if(!a.length)return {...base,status:'insufficient',reason:'Waiting for first valid observation'};
 if(now-base.lastAt>maxAge)return {...base,status:'stale',reason:'Latest observation is too old'};
 let gaps=a.slice(1).map((p,i)=>p.at-a[i].at),gap=median(gaps)??(Number.isFinite(initialIntervalMs)&&initialIntervalMs>0?initialIntervalMs:null);
 if(gaps.some(g=>g>maxGap||g>gap*5))return {...base,status:'irregular',reason:'Observation gaps are too irregular for a short-term forecast'};
 let targetAt=gap===null?null:base.lastAt+gap;
 if(targetAt!==null&&targetAt<=now&&now-targetAt>gap)return {...base,status:'stale',reason:'Next observation is overdue'};
 let observedChange=a.length>=2?base.last-a.at(-2).value:null;
 let early={...base,status:'ready',stage:a.length===1?'initial':'provisional',model:'baseline',targetAt,intervalMs:gap,prediction:base.last,low:null,high:null,mae:null,baselineMae:null,linearMae:null,holdout:0,direction:'undetermined',observedChange,reason:a.length===1?'First observation carried forward; no trend or error estimate yet':'Provisional baseline; not enough independent tests to establish a trend'};
 if(a.length===1)return early;
 let start=Math.max(2,a.length-8),errors={linear:[],baseline:[]};
 for(let i=start;i<a.length;i++){let train=a.slice(0,i),predict=linear(train);if(!predict)return early;let le=Math.abs(a[i].value-predict(a[i].at)),be=Math.abs(a[i].value-train.at(-1).value);if(!Number.isFinite(le)||!Number.isFinite(be))return early;errors.linear.push(le);errors.baseline.push(be);}
 let holdout=errors.baseline.length;
 if(!holdout)return early;
 let lm=mean(errors.linear),bm=mean(errors.baseline),evaluated=holdout>=3;
 // Prefer a trend only after at least three held-out predictions and a meaningful improvement.
 let model=evaluated&&lm<bm*.95?'linear':'baseline';
 let prediction=model==='linear'?linear(a)(targetAt):base.last,spread=Math.max(...errors[model]);
 if(![prediction,spread,lm,bm,prediction+spread].every(Number.isFinite))return early;
 return {...early,stage:evaluated?'evaluated':'provisional',model,prediction,low:evaluated?Math.max(0,prediction-spread):null,high:evaluated?prediction+spread:null,mae:mean(errors[model]),baselineMae:bm,linearMae:lm,holdout,direction:model==='linear'?(prediction>base.last*1.01?'rising':prediction<base.last*.99?'falling':'flat'):'undetermined',reason:evaluated?(model==='linear'?'Fitted trend outperformed the baseline in historical tests':'Last-value baseline selected; no supported directional forecast'):'Early historical errors only; no supported directional forecast yet'};
}
export function marketSignal(q,now=Date.now()){
 // The current provider represents its sparkline as daily observations without individual timestamps.
 // Use the last contiguous run and explicitly assume one-day spacing; do not invent missing prices.
 let series=Array.isArray(q?.spark)?q.spark.slice(-30):[],tail=[];
 for(const v of series){if(!valid(v))tail=[];else tail.push(v);}
 let lastAt=q?.at;let points=Number.isFinite(lastAt)?tail.map((value,i)=>({value,at:lastAt-(tail.length-1-i)*DAY})):[];
 let source='sparkline';
 if(points.length<2){let actual=(Array.isArray(q?.observedQuotes)?q.observedQuotes:[]).filter(p=>valid(p?.value)&&Number.isFinite(p.at)&&p.at>0&&p.at<=now&&p.at<=lastAt);if(Number.isFinite(lastAt)&&valid(q?.price))actual.push({value:q.price,at:lastAt});if(actual.length){points=actual;source='observed';}}
 let f=forecast(points,{now,maxAge:3*DAY,maxGap:source==='sparkline'?DAY*2:DAY*7,initialIntervalMs:source==='sparkline'?DAY:null});
 let returns=tail.slice(1).map((v,i)=>tail[i]>0?v/tail[i]-1:null).filter(Number.isFinite);
 let volatility=returns.length>=5?Math.sqrt(mean(returns.map(v=>(v-mean(returns))**2))):null;
 let spread=valid(q?.price)&&q.price>0&&valid(q?.bid)?(q.price-q.bid)/q.price:null;
 return {...f,volatility,spread,quoteAt:lastAt??null,spacing:source==='observed'?'Actual timestamped offer observations; next interval estimated from history':'Assumed daily sparkline spacing; individual dates unavailable'};
}
export function unusualChange(raw){let a=[...new Map((raw||[]).filter(p=>valid(p?.value)&&Number.isFinite(p.at)&&p.at>0).map(p=>[p.at,p.value])).entries()].sort((x,y)=>x[0]-y[0]).slice(-30);if(a.length<10)return null;let rates=a.slice(1).map((p,i)=>(p[1]-a[i][1])/((p[0]-a[i][0])/DAY));let recent=rates.pop(),m=median(rates),mad=median(rates.map(v=>Math.abs(v-m)));if(!Number.isFinite(recent)||!Number.isFinite(mad)||mad<=0)return null;let score=(recent-m)/(1.4826*mad);return Math.abs(score)>=4?{direction:score>0?'increase':'decrease',score,at:a.at(-1)[0],change:a.at(-1)[1]-a.at(-2)[1],note:'Unusual relative to prior balance-change rates; not evidence of profit or wrongdoing'}:null;}
export function portfolioSignals(players,quotes,now=Date.now()){
 let items=new Map(),observed=0,totalTypes=0,pricedTypes=0,subtotal=0,staleTypes=0;
 for(const p of players||[]){if(!p.inventory)continue;observed++;for(const [k,count] of Object.entries(p.inventory.items||{})){if(!valid(count)||!count)continue;totalTypes++;let q=quotes.get(k),v=q?.price;if(!valid(v))continue;if(!Number.isFinite(q.at)||now-q.at>3*DAY||q.at>now){staleTypes++;continue;}pricedTypes++;subtotal+=v*count;items.set(k,(items.get(k)||0)+v*count);}}
 let sorted=[...items].sort((a,b)=>b[1]-a[1]);return {observed,players:players.length,pricedTypes,totalTypes,staleTypes,subtotal:observed&&pricedTypes?subtotal:null,topItem:subtotal>0?sorted[0]?.[0]:null,concentration:subtotal>0?sorted[0][1]/subtotal:null};
}
export function scenario({cost,revenue,expenses,cycles}){if(![cost,revenue,expenses,cycles].every(valid)||!Number.isSafeInteger(cycles)||cycles<1)return null;let calc=f=>{let net=(revenue*f-expenses)*cycles-cost;return Number.isFinite(net)?net:null};return {downside:calc(.75),base:calc(1),upside:calc(1.25),breakEvenRevenue:expenses+cost/cycles};}

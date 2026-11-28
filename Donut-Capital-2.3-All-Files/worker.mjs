import { DurableObject } from 'cloudflare:workers';
import { makeHandler } from './lib/core.mjs';
import { SqlStore } from './lib/store.mjs';
import refreshEconomy from './lib/economy.mjs';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export class CapitalStore extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.store=new SqlStore(ctx.storage);this.env=env;}
  async fetch(request){
    if(new URL(request.url).pathname==='/internal/economy')return refreshEconomy(this.store,this.env);
    return makeHandler(this.store,this.env)(request);
  }
}
const database=env=>env.CAPITAL_STORE.get(env.CAPITAL_STORE.idFromName('team-production-v1'));
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path==='/api/health'){
      return json({service:'donut-capital-cloudflare',adminConfigured:typeof env.CAPITAL_ADMIN_KEY==='string'&&env.CAPITAL_ADMIN_KEY.length>=32,storageBound:!!env.CAPITAL_STORE,economyConfigured:!!env.DONUTSTATS_API_KEY,aiConfigured:!!env.AI,version:'2.3',liveSync:true,statisticalIntelligence:true,onDemandUI:true});
    }
    if(['/api/admin','/api/team','/api/snapshot','/api/assistant'].includes(path)){
      try{return await database(env).fetch(request);}catch(e){console.error('Storage request failed',e?.name);return json({error:'Cloudflare storage unavailable'},503);}
    }
    if(path.startsWith('/api/'))return json({error:'Not found'},404);
    return env.ASSETS.fetch(request);
  },
  async scheduled(event,env,ctx){ctx.waitUntil(database(env).fetch('https://internal.invalid/internal/economy',{method:'POST'}).then(r=>{if(!r.ok)throw Error('Economy refresh failed')}));}
};

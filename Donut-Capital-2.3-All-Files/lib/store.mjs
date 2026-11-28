import { randomUUID } from 'node:crypto';
// Each compare-and-set runs inside one SQLite transaction. The adapter preserves
// the original backend's conditional-write semantics without Netlify Blobs.
export class SqlStore {
  constructor(storage) {
    this.storage=storage;
    this.sql=storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS capital_store (key TEXT PRIMARY KEY, data TEXT NOT NULL, etag TEXT NOT NULL)');
  }
  row(key) { return this.sql.exec('SELECT data, etag FROM capital_store WHERE key = ?',key).toArray()[0]??null; }
  async get(key) { const r=this.row(key); return r?JSON.parse(r.data):null; }
  async getWithMetadata(key) { const r=this.row(key); return r?{data:JSON.parse(r.data),etag:r.etag}:null; }
  async setJSON(key,data,options={}) {
    return this.storage.transactionSync(()=>{
      const old=this.row(key);
      if ((options.onlyIfNew&&old)||(options.onlyIfMatch&&old?.etag!==options.onlyIfMatch)) return {modified:false};
      this.sql.exec('INSERT INTO capital_store(key,data,etag) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data, etag=excluded.etag',key,JSON.stringify(data),randomUUID());
      return {modified:true};
    });
  }
}

import { DatabaseSync } from "node:sqlite";
export type SQLiteDatabase = any;
export function openDatabaseSync(){ const d=new DatabaseSync(":memory:"); return {execSync:(s:string)=>d.exec(s),runSync:(s:string,p:any[]=[])=>d.prepare(s).run(...p),getAllSync:(s:string,p:any[]=[])=>d.prepare(s).all(...p)} as any; }

import s from "../app/src/localStore.js"; import {bindMember} from "../app/src/pacmanProgress.js";
const A=101,B=202; const add=(m:number,d:string,n:string)=>s.insertLog({member_id:m,completed_at:d,lift:"Squat",weight:"100",note:n});
bindMember(A); add(A,"2026-01-01","keep-A"); add(B,"2026-01-01","keep-B");
console.log("native counts",s.counts());
for(let i=1;i<=6;i++){ const id=add(A,"2026-02-0"+i,"tmp"); s.deleteLogs(A,[id]);
 const a=s.listLogs(A)[0],b=s.listLogs(B)[0]; const pay=s.toSyncPayload().logs.find(l=>l.member_id===A)!;
 console.log(`after delete ${i}: A details=${JSON.stringify(a.details)} | B details=${JSON.stringify(b.details)} | backup would send A=${JSON.stringify(pay.details)}`);}
add(B,"2026-03-01","b2"); console.log("before A restores: B logs",s.listLogs(B).length);
s.loadFromPull({logs:[{member_id:A,completed_at:"2026-01-01",details:[],notes:null,total_score:0}],prs:[]} as any);
console.log("after A restores: B logs",s.listLogs(B).length);
add(B,"2026-03-02","b3"); console.log("A's backup payload member_ids",s.toSyncPayload().logs.map(l=>l.member_id));

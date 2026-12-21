'use strict';
const {redact}=require('./security');
const {sha}=require('./core');
// Only omit evidence explicitly acknowledged by the caller. Never share session state.
function brief(engine,p,{query,budget=420,known=[]}){
 if(typeof query!=='string'||!query.trim()) throw Error('Falta la consulta');
 // JSON con rutas, identificadores y Luau tiene más tokens por carácter que prosa.
 const limit=Math.max(200,Math.min(3000,Math.floor(Number(budget)||420)));
 const cap=Math.floor(limit*2.75);
 const seen=new Set(Array.isArray(known)?known.slice(0,64):[]);
 const result=engine.route({projectId:p.id,query,budget:Math.min(5000,limit*4)});
 if(result.strategy==='index-exact'){
  const rows=result.symbols.map(s=>[s.file,s.line,s.name]);
  for(const f of result.files) rows.push([f.file,0,'file']);
   while(rows.length>1 && JSON.stringify(rows).length>cap) rows.pop();
   if(JSON.stringify(rows).length<=cap)return rows;
   return {hits:[],unchanged:[],more:true};
 }
 const terms=[...new Set(query.toLowerCase().match(/[\p{L}\p{N}_]+/gu)||[])];
 const packet={hits:[],unchanged:[],more:false};
 const docs=[];
 const files=engine.state.index[p.id].files;
 for(const hit of result.results){
  const text=redact(hit.snippet).text;
  const id=sha(JSON.stringify([p.id,hit.file,hit.hash,text])).slice(0,12);
  
  const lines=text.split('\n').filter(s=>/^\d+:/.test(s)&&! /^\d+:\s*(--|\/\/|$)/.test(s))
   .map(s=>({s:s.replace(/^(\d+):\s*/,'$1 '),score:terms.filter(t=>s.toLowerCase().includes(t)).length}))
   .filter(x=>x.score).sort((a,b)=>b.score-a.score);
  if(!lines.length) lines.push({s:'[ruta]' });
  const writes=files[hit.file]?.writes||[];
  const priority=terms.filter(term=>writes.some(([key])=>key.toLowerCase().replace(/^@/,'')===term)).length;
  docs.push({row:[id,hit.file],lines,priority});
 }
 docs.sort((a,b)=>b.priority-a.priority);
 const unique=new Set();
 for(let round=0;round<6;round++) for(const doc of docs){
  const line=doc.lines[round]?.s;
  if(!line)continue;

  const content=doc.row[1]+'|'+line.replace(/^\d+ /,'');
  if(unique.has(content))continue;

  unique.add(content);
  const first=doc.row.length===2;
  if(first)packet.hits.push(doc.row);
  doc.row.push(line);
  if(JSON.stringify(packet).length>cap){
   doc.row.pop();if(first)packet.hits.pop();packet.more=true;
  }
 }
 packet.more ||= result.results.length===8 || docs.some(d=>d.lines.length>6);
 // El ID confirma exactamente las líneas mostradas, nunca el resto del archivo.
 packet.hits=packet.hits.filter(row=>{
  row[0]=sha(JSON.stringify(row)).slice(0,12);
  if(!seen.has(row[0]))return true;
  packet.unchanged.push(row[0]);
  return false;
 });
 if(!packet.more)delete packet.more;
 if(!packet.unchanged.length)delete packet.unchanged;
 return packet;
}
function writers(file,src){
 const out=[];
 src.split(/\r?\n/).forEach((line,i)=>{
  if(/^\s*--/.test(line))return;
  for(const m of line.matchAll(/\.(WalkSpeed|JumpPower|JumpHeight|AutoRotate|PlatformStand|Health|AssemblyLinearVelocity)\s*=(?!=)|:SetAttribute\(\s*["']([\w]+)["']/g)){
   out.push([m[1]||'@'+m[2],i+1]);
   if(out.length>=100)return;
  }
 });
 return out.slice(0,100);
}
function conflicts(files){
 const index=new Map();
 for(const [path,f] of Object.entries(files))for(const [key,line] of f.writes||[]){
  if(!index.has(key)) index.set(key,new Map());
  const paths=index.get(key);
  if(!paths.has(path))paths.set(path,line);
 }
 return [...index].filter(([,paths])=>paths.size>1).sort((a,b)=>b[1].size-a[1].size)
 .map(([key,m])=>({key,writers:[...m]}));
}
module.exports={brief,writers,conflicts};

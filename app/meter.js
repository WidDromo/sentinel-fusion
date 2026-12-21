'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
function read(home){
 const file=path.join(home,'task-usage.json');
 if(!fs.existsSync(file))return {active:{},history:[]};
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
function snapshot(session){
 if(!session)throw Error('Iniciar desde la sesión de Codex con CODEX_THREAD_ID');
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(path.join(os.homedir(),'.codex','sentinel-mod','usage.sqlite3'),{readOnly:true});
 try{
 const rows=db.prepare('SELECT model,role,requests,known,input,cached,output,cache_known FROM request_stats WHERE session=? ORDER BY model,role').all(session);
 if(!rows.length)throw Error('Sesión sin datos de Sentinel SMART');
 return rows;
 }finally{db.close();}
}
function diff(start,end){
 const result={};
 for(const name of ['requests','known','input','cached','output','cache_known']){
  const total=rows=>rows.reduce((s,r)=>s+(r[name]||0),0);
  result[name]=total(end)-total(start);
  if(result[name]<0)throw Error('Contadores reiniciados');
 }
 result.total=result.input+result.output;
 result.models=end.filter(r=>r.requests>(start.find(x=>x.model===r.model&&x.role===r.role)?.requests||0)).map(r=>r.model+'/'+r.role).join(',');
 result.complete=result.requests>0&&result.known===result.requests;
 return result;
}
function task(engine,p,action,label,mode='fusion',session=process.env.CODEX_THREAD_ID){
 if(action==='list') return read(engine.home).history.filter(x=>x.project===p.id).slice(0,12);
 if(!['start','stop'].includes(action))throw Error('task start|stop|list');
 const snap=snapshot(session);
 engine._lock();
 try{
 const file=path.join(engine.home,'task-usage.json');
 const data=read(engine.home);
 const active=data.active[session];
 if(action==='start'){
  if(active||!label||!['baseline','fusion'].includes(mode))throw Error('Tarea activa, etiqueta vacía o modo desconocido');
  data.active[session]={label:label.slice(0,90),mode,project:p.id,snap};
 }else{
  if(!active||active.project!==p.id)throw Error('No hay tarea activa para el proyecto');
  const row={label:active.label,mode:active.mode,project:p.id,date:new Date().toISOString(),...diff(active.snap,snap)};
  const base=data.history.find(r=>r.project===p.id&&r.label===row.label&&r.mode==='baseline'&&r.models===row.models&&r.complete);
  if(row.complete&&row.mode==='fusion'&&base?.total){
   row.baseline=base.total;row.delta=base.total-row.total;
  }
  delete data.active[session];data.history.unshift(row);data.history.length=Math.min(data.history.length,150);
 }
 fs.mkdirSync(engine.home,{recursive:true});
 fs.writeFileSync(file+'.tmp',JSON.stringify(data));fs.renameSync(file+'.tmp',file);
 return action==='start'?{label,mode}:data.history[0];
 }finally{engine._unlock();}
}
module.exports={task,diff,read};

'use strict';
const fs=require('node:fs'), path=require('node:path'), http=require('node:http');
const {randomBytes,createHash}=require('node:crypto');
const {hasPrivateKey,isSecretPath}=require('./security');
const digest=s=>createHash('sha256').update(s).digest('hex');
function config(home,place){
 const file=path.join(home,'studio-link.json');
 if(!fs.existsSync(file)){
  if(!/^[1-9]\d{0,16}$/.test(place)) throw Error('Place ID inválido');
  fs.writeFileSync(file,JSON.stringify({place,server:randomBytes(32).toString('hex'),client:randomBytes(32).toString('hex')}),{flag:'wx',mode:0o600});
 }
 const c=JSON.parse(fs.readFileSync(file,'utf8'));
 if(!/^[1-9]\d{0,16}$/.test(place)||!['server','client'].every(k=>/^[a-f0-9]{64}$/.test(c[k]))||c.place!==place) throw Error('Vínculo de otro place');
 return c;
}
function bridge(engine,c){
 const root=path.join(engine.home,'studio-'+c.place);
 const history=path.join(engine.home,'history-'+c.place);
 for(const d of [root,history]){
  fs.mkdirSync(d,{recursive:true});
  if(fs.lstatSync(d).isSymbolicLink()) throw Error('Ruta indirecta');
 }
 let session='',seq=0,buffer=[],bytes=0,updated=0,project='',last=0,expired=0;
 const state=()=>({place:c.place,connected:Date.now()-last<18000,updated,project});
 function ingest(body){
  if(body.place!==c.place||!/^[-\w]{8,64}$/.test(body.session)) throw Error('place/session');
  if(body.begin){
   if(session && session!==body.session && Date.now()-last<18000) throw Error('Otra sesión activa');
   session=body.session;seq=0;buffer=[];bytes=0;expired=0;
  }
  if(!session||session!==body.session||body.seq!==seq+1||!Array.isArray(body.items)||Date.now()-expired>60000&&expired) throw Error('Reiniciar sincronización');
  if(body.items.length>3000)throw Error('Lote excesivo');
  const batch=[];
  for(const entry of body.items){
   const {id,name}=entry; const source=entry.removed===true?null:entry.source;
   if(typeof id!=='string'||id.length>1500||!id||typeof name!=='string'||name.length>1500) throw Error('id');
   const filename='s_'+name.replace(/[^a-zA-Z0-9_-]/g,'_').slice(-100)+'_'+digest(id).slice(0,20)+'.luau';
   if(source!==null && (typeof source!=='string'||Buffer.byteLength(source)>450000||source.includes('\0'))) throw Error('source');
   batch.push({filename,name,source:source!==null&&(isSecretPath(name)||hasPrivateKey(source))?null:source});
  }
  bytes+=Buffer.byteLength(JSON.stringify(batch));
  if(bytes>50000000||batch.length+buffer.length>3000) throw Error('Límite de lote');
  if(!body.commit&&!batch.length&&!buffer.length){seq++;last=Date.now();return;} buffer.push(...batch);seq++;last=Date.now();expired=last;
  if(!body.commit) return;
  engine.fresh();
  const files=new Map();
  for(const name of fs.readdirSync(root)){
   if(!/^s_[\w-]+_[a-f0-9]{20}\.luau$/.test(name)||!fs.lstatSync(path.join(root,name)).isFile()) throw Error('Archivo no administrado');
   files.set(name,fs.statSync(path.join(root,name)).size);
  }
  const changes=new Map(buffer.map(x=>[x.filename,x.source]));
  if(body.full) for(const name of files.keys()) if(!changes.has(name)) changes.set(name,null);
  for(const [name,source] of changes) source===null?files.delete(name):files.set(name,Buffer.byteLength(source));
  if(files.size>3000||[...files.values()].reduce((a,b)=>a+b,0)>45000000) throw Error('Límite del índice');
  for(const [name,source] of changes){
   const dest=path.join(root,name);
   if(fs.existsSync(dest)){
    if(source!==null&&fs.readFileSync(dest,'utf8')===source) continue;
    if(source===null){ fs.renameSync(dest,path.join(history,randomBytes(8).toString('hex')+'_'+name));continue; }
   }
   if(source!==null){
    const temp=path.join(history,randomBytes(16).toString('hex'));
    fs.writeFileSync(temp,source,{flag:'wx'});fs.renameSync(temp,dest);
   }
  }
  const p=engine.addProject({root,name:'Studio · '+c.place,type:'roblox'});
  engine.scan({projectId:p.id,studioNames:Object.fromEntries(buffer.map(x=>[x.filename,x.name]))});
  project=p.id;updated=Date.now();expired=0;buffer=[];bytes=0;
 }
 const server=http.createServer((req,res)=>{
  function reply(code,data){res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
  if(req.headers.origin||req.headers['sec-fetch-site']||!['127.0.0.1','localhost'].some(host=>req.headers.host===host+':'+server.address().port)) return reply(403,{});
  if(req.method==='GET'&&req.url==='/hello') return reply(200,{proof:c.server,session,seq});
  if(req.method!=='POST'||req.url!=='/sync'||req.headers['x-sentinel']!==c.client) return reply(403,{});
  let n=0,parts=[];
  req.on('data',x=>{n+=x.length;if(n<=3000000)parts.push(x);});
  req.on('end',()=>{
   if(n>3000000)return reply(413,{});
   try{ingest(JSON.parse(Buffer.concat(parts)));reply(200,{seq});}
   catch(err){reply(409,{error:'Reiniciar sincronización'});}
  });
 });
 return {server,state,ingest};
}
module.exports={config,bridge};

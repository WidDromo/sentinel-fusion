'use strict';
// Static Luau evidence. Cross-script runtime identities are never assumed proven.
const path=require('node:path');
const clean=s=>String(s??'').trim().toLowerCase();
const leaf=file=>path.posix.basename(file).replace(/\.(?:server\.|client\.)?(?:lua[u]?|[cm]?[jt]sx?|md)$/i,'').replace(/_[0-9a-f]{20}$/,'');
function collect(file,text){
 if(!/\.luau?$/i.test(file))return [];
 const facts=[],alias=new Map(),made=new Set();
 let block=false;
 for(const [i,raw] of text.split(/\r?\n/).entries()){
  if(facts.length>=450)break;
  let s=raw.trim();
  if(block){if(s.includes(']]'))block=false;continue;}
  if(s.startsWith('--[[')){block=!s.includes(']]');continue;}
  s=s.split('--')[0].slice(0,1800).trim();
  if(!s)continue;
  const put=(kind,name)=>{if(name&&name.length<250)facts.push([kind,name,i+1]);};
  const flat=s.replace(/:(?:WaitForChild|FindFirstChild|GetService)\s*\(\s*["']([^"']+)["'][^)]*\)/g,'.$1').replace(/\[["']([^"']+)["']\]/g,'.$1');
  const declaration=flat.match(/^local\s+(\w+)\s*=\s*([\w.]+)\s*;?\s*$/)||flat.match(/^local\s+(\w+)\s*=\s*[\w.]+\s+and\s+([\w.]+)\s*;?\s*$/);
  if(declaration)alias.set(declaration[1],declaration[2]);
  // local ev = Instance.new("RemoteEvent"); ev.Name = "PlayerDied" → ev es PlayerDied
  const created=flat.match(/^local\s+(\w+)\s*=\s*Instance\.new\s*\(\s*["'](?:Unreliable)?(?:Remote|Bindable)(?:Event|Function)["']\s*\)/);
  if(created){alias.delete(created[1]);made.add(created[1]);}
  const named=flat.match(/^(\w+)\.Name\s*=\s*["']([\w -]+)["']/);
  if(named&&made.has(named[1]))alias.set(named[1],named[2]);
  const expand=x=>x.replace(/^\w+/,m=>alias.get(m)||m);
  for(const match of flat.matchAll(/\brequire\s*\(\s*([\w.]+)\s*\)/g))put('require',expand(match[1]));
  for(const match of flat.matchAll(/([\w.]+)[:.](FireServer|FireClient|FireAllClients|Fire|Invoke|InvokeServer|InvokeClient|OnServerEvent|OnClientEvent|OnServerInvoke|OnClientInvoke|OnInvoke|Event)\b/g)){
   put(match[2],expand(match[1]).replace(/^game\./,''));
  }
  for(const match of s.matchAll(/:(SetAttribute|GetAttribute|GetAttributeChangedSignal)\s*\(\s*['"]([\w -]+)['"]/g))put(match[1],match[2]);
  // SetAttribute(v.name, ...): nombre dinámico → este archivo puede escribir cualquier atributo
  if(/:SetAttribute\s*\(\s*[A-Za-z_]/.test(s))put('SetAttributeDyn','*');
  // _G.X = ... escribe; cualquier otro _G.X lee (incluye _G["X"], ya aplanado a _G.X).
  for(const match of flat.matchAll(/\b_G\.([A-Za-z_]\w*)(\s*=(?!=))?/g))put(match[2]?'GSet':'GGet',match[1]);
  // CollectionService: AddTag/RemoveTag marcan; HasTag/GetTagged/señales leen. Forma de instancia y de servicio.
  for(const match of s.matchAll(/:(AddTag|RemoveTag|HasTag)\s*\(\s*(?:[^,()'"]*,\s*)?['"]([^'"]{1,80})['"]/g))put(match[1]==='HasTag'?'TagGet':'TagSet',match[2]);
  for(const match of s.matchAll(/:(?:GetTagged|GetInstanceAddedSignal|GetInstanceRemovedSignal)\s*\(\s*['"]([^'"]{1,80})['"]/g))put('TagGet',match[1]);
 }
 return facts;
}
function resolver(files){
 const byName=new Map();
 function add(key,f){if(!key)return;const k=clean(key);if(!byName.has(k))byName.set(k,new Set());byName.get(k).add(f);}
 for(const [file,x] of Object.entries(files)){
  add(file,file);add(x.studio,file);add(leaf(file),file);
  add(x.studio?.split('.').at(-1)||(/^s_.+_[0-9a-f]{20}\.luau$/.test(file)?leaf(file).split('_').at(-1):''),file);
 }
 return key=>[...(byName.get(clean(key))||[])];
}
const receivers={FireServer:['OnServerEvent'],FireAllClients:['OnClientEvent'],FireClient:['OnClientEvent'],InvokeServer:['OnServerInvoke'],InvokeClient:['OnClientInvoke'],Invoke:['OnInvoke'],Fire:['Event'],SetAttribute:['GetAttribute','GetAttributeChangedSignal']};
function connect(files){
 const resolve=resolver(files),listeners=new Map(),edges=[],seen=new Set();
 function link(from,to,type,name,line,targetLine,confidence){
  const key=JSON.stringify([from,to,type,name]);
  if(from===to||seen.has(key)||edges.length>=6000)return;
  seen.add(key);edges.push({from,to,type,name,line,targetLine,confidence});
 }
 for(const [file,x] of Object.entries(files))for(const [k,n,l] of x.facts||[]){
  if(k==='require'||receivers[k])continue;
  const key=k+'|'+n.split('.').at(-1);
  if(!listeners.has(key))listeners.set(key,[]);
  listeners.get(key).push([file,l,n]);
 }
 for(const [file,x] of Object.entries(files)){
  for(const [kind,name,line] of x.facts||[]){
   if(kind==='require'){
    let full=name.replace(/^game\./,'');
    if(name.startsWith('script.')&&x.studio){
     const parts=x.studio.split('.');
     for(const part of name.split('.').slice(1))part==='Parent'?parts.pop():parts.push(part);
     full=parts.join('.');
    }
    const direct=resolve(full);
    const candidates=direct.length?direct:resolve(full.split('.').at(-1));
    if(candidates.length===1)link(file,candidates[0],kind,name,line,null,direct.length&&files[candidates[0]].studio===full?'EXTRACTED':'INFERRED');
   }
   for(const recv of receivers[kind]||[]){
    const found=listeners.get(recv+'|'+name.split('.').at(-1))||[];
    if(found.length>48)continue;
    for(const [target,l,targetName] of found){
     if(name.includes('.')&&targetName.includes('.')&&name!==targetName&&/^(ReplicatedStorage|ServerStorage)\./.test(name)&&/^(ReplicatedStorage|ServerStorage)\./.test(targetName))continue;
     link(file,target,kind==='SetAttribute'?'attribute':kind,name,line,l,'INFERRED');
    }
   }
  }
 }
 return edges;
}
function parse(text){
 const title=(text.match(/^#\s+(.+)$/m)?.[1]||text.split('\n')[0]).trim().slice(0,100);
 const prose=text.replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\x60\n]*\x60/g,'');
 const links=[...new Set([...prose.matchAll(/\[\[([^\]\n]{1,400})\]\]/g)].map(m=>m[1].split('|')[0].trim()))].slice(0,60);
 const tags=[...new Set([...prose.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)].map(m=>clean(m[1])))];
 return {title,links,tags};
}
function enrich(notes,files){
 if(!notes.length)return [];
 const resolve=resolver(files);
 const rows=notes.map(n=>({...n,...parse(n.text),out:[],back:[],refs:[],missing:[]}));
 const titles=new Map();
 for(const row of rows)for(const key of new Set([clean(row.title),clean(row.id)])){
  if(!titles.has(key))titles.set(key,[]);titles.get(key).push(row);
 }
 for(const row of rows)for(const key of row.links){
  const match=titles.get(clean(key));
  if(match?.length===1){
   const to=match[0];row.out.push({id:to.id,title:to.title});to.back.push({id:row.id,title:row.title});continue;
  }
  const [name,symbol]=key.split('#');
  const choices=resolve(name);
  if(!match&&choices.length===1){
   const file=choices[0], defs=symbol?files[file].symbols.filter(s=>clean(s.name)===clean(symbol)):[];
   if(!symbol||defs.length===1){row.refs.push({file,key,line:defs[0]?.line});continue;}
  }
  row.missing.push(key);
 }
 return rows;
}
function journey(idx,from,to,notes=[],depth=5){
 const resolve=resolver(idx.files);
 const [a,b]=[from,to].map(q=>{
  const result=resolve(q);
  if(result.length!==1)throw Error(result.length?'Nombre ambiguo. Usá la ruta completa: '+result.slice(0,5).join(', '):'Sin coincidencia: '+String(q).slice(0,120));
  return result[0];
 });
 const adj=new Map();
 for(const edge of idx.routes||[]){
  if(!adj.has(edge.from))adj.set(edge.from,[]);
  adj.get(edge.from).push(edge);
 }
 const queue=[[a,[]]],seen=new Set([a]);
 const indirect=[];
 for(let i=0;i<queue.length;i++){
  const [node,steps]=queue[i];
  if(node===b){
   const files=new Set([a,...steps.map(e=>e.to)]);
   const memory=notes.filter(n=>[...n.refs,...(n.anchors||[])].some(r=>files.has(r.file))).slice(0,6).map(n=>({id:n.id,title:n.title,status:n.status}));
   return {found:true,steps,memory};
  }
  if(steps.length>=Math.min(8,Math.max(1,Number(depth)||5)))continue;
  for(const edge of adj.get(node)||[])if(!seen.has(edge.to)){
   if(edge.type==='attribute'&&!idx.allowAttributes){indirect.push(edge);continue;}
   seen.add(edge.to);queue.push([edge.to,[...steps,edge]]);
  }
 }
 if(indirect.length&&!idx.allowAttributes)return journey({...idx,allowAttributes:true},from,to,notes,depth);
 return {found:false,steps:[],memory:[]};
}
// Señales: quién escribe y quién lee cada atributo, Remote, BindableEvent, valor _G y tag.
// Evidencia estática por nombre: dos instancias con el mismo nombre se mezclan, y lo que se pone
// a mano en Studio (Propiedades, Tags) no aparece como escritor. Por eso "issue" es una pista, no un bug probado.
const SIGNAL={
 SetAttribute:['attribute','w'],GetAttribute:['attribute','r'],GetAttributeChangedSignal:['attribute','r'],
 FireServer:['remote','w'],InvokeServer:['remote','w'],FireClient:['remote','w'],FireAllClients:['remote','w'],InvokeClient:['remote','w'],
 OnServerEvent:['remote','r'],OnServerInvoke:['remote','r'],OnClientEvent:['remote','r'],OnClientInvoke:['remote','r'],
 Fire:['bindable','w'],Invoke:['bindable','w'],Event:['bindable','r'],OnInvoke:['bindable','r'],
 GSet:['global','w'],GGet:['global','r'],TagSet:['tag','w'],TagGet:['tag','r']
};
const NEEDS={FireServer:'OnServerEvent',InvokeServer:'OnServerInvoke',FireClient:'OnClientEvent',FireAllClients:'OnClientEvent',InvokeClient:'OnClientInvoke'};
const SENDERS={OnServerEvent:['FireServer'],OnServerInvoke:['InvokeServer'],OnClientEvent:['FireClient','FireAllClients'],OnClientInvoke:['InvokeClient']};
// nombres que casi siempre son una variable local y no el nombre real del Remote
const GENERIC=new Set(['parent','script','remote','remotes','rem','re','rf','event','events','remoteevent','remotefunction','fx','fxremote','network','net','signal','bindable','self']);
function signals(files,{name='',kind='',issues=false,limit=40}={}){
 const map=new Map();
 const dynamic=new Set(Object.entries(files).filter(([,x])=>(x.facts||[]).some(([k])=>k==='SetAttributeDyn')).map(([f])=>f));
 // script.Parent / script.X → ruta de Studio real, si el archivo la conoce
 const real=(n,studio)=>{
  if(!studio||!/^script(\.|$)/.test(n))return n;
  const parts=studio.split('.');
  for(const part of n.split('.').slice(1))part==='Parent'?parts.pop():parts.push(part);
  return parts.join('.')||n;
 };
 for(const [file,x] of Object.entries(files))for(const [k,n,line] of x.facts||[]){
  const sig=SIGNAL[k];if(!sig)continue;
  const key=sig[0]==='remote'||sig[0]==='bindable'?real(n,x.studio).split('.').at(-1):n;
  if(!key||(sig[0]==='bindable'&&(key.length<=2||GENERIC.has(key.toLowerCase()))))continue; // variables locales tipo e:Fire()
  const id=sig[0]+'|'+key;
  if(!map.has(id))map.set(id,{kind:sig[0],key,w:[],r:[],ops:new Set()});
  const e=map.get(id);
  e.ops.add(k);
  const list=e[sig[1]];
  if(!list.some(([f,l])=>f===file&&l===line))list.push([file,line,k]);
 }
 const label=f=>(files[f]?.studio||leaf(f));
 const out=[];
 const q=String(name||'').trim().toLowerCase();
 for(const e of map.values()){
  if(kind&&e.kind!==kind)continue;
  if(q&&e.key.toLowerCase()!==q&&!(q.length>=3&&e.key.toLowerCase().includes(q)))continue;
  let issue=null,weight=0;
  const count=s=>new Set(e[s].map(([f])=>f)).size;
  if(e.kind==='remote'&&!GENERIC.has(e.key.toLowerCase())){
   const missing=Object.entries(NEEDS).filter(([s,h])=>e.ops.has(s)&&!e.ops.has(h)).map(([s,h])=>s+' sin '+h);
   const deaf=Object.entries(SENDERS).filter(([h,ss])=>e.ops.has(h)&&!ss.some(s=>e.ops.has(s))).map(([h])=>h+' sin emisor');
   if(missing.length){issue=missing.join('; ')+': nadie recibe este Remote';weight=5;}
   else if(deaf.length){issue=deaf.join('; ')+' (quizá lo dispara un script fuera del índice)';weight=2;}
  }else if(e.kind==='global'){
   if(!e.w.length){issue='se lee pero ningún script lo asigna';weight=4;}
   else if(!e.r.length){issue='se asigna pero nadie lo lee';weight=1;}
  }else if(e.kind==='attribute'){
   if(!e.w.length&&e.r.some(([f])=>dynamic.has(f))){/* lo escribe el mismo script con nombre dinámico */}
   else if(!e.w.length){issue='se lee pero ningún script lo escribe (¿se pone en Propiedades de Studio?)';weight=2;}
   else if(!e.r.length){issue='se escribe pero ningún script lo lee';weight=1;}
   else if(count('w')>2){issue=count('w')+' scripts lo escriben: revisa quién manda';weight=1;}
  }else if(e.kind==='tag'){
   if(!e.w.length){issue='se busca pero ningún script lo pone (¿tag puesto en Studio?)';weight=1;}
   else if(!e.r.length){issue='se pone pero nadie lo busca';weight=1;}
  }
  if(issues&&!issue)continue;
  out.push({kind:e.kind,key:e.key,issue,weight,
   writers:e.w.map(([f,l,k])=>({file:f,label:label(f),line:l,op:k})),
   readers:e.r.map(([f,l,k])=>({file:f,label:label(f),line:l,op:k}))});
 }
 out.sort((a,b)=>(q?(a.key.toLowerCase()===q?-1:0)-(b.key.toLowerCase()===q?-1:0):0)||b.weight-a.weight||(b.writers.length+b.readers.length)-(a.writers.length+a.readers.length)||a.key.localeCompare(b.key));
 const max=Math.max(1,Math.min(100000,Number(limit)||40));
 return {total:out.length,truncated:out.length>max||undefined,items:out.slice(0,max)};
}
module.exports={collect,connect,enrich,journey,parse,resolver,leaf,signals};

module.exports.pack=r=>r.found?{path:r.steps.map(e=>[e.sourceName||leaf(e.from),e.line,e.type,e.name,e.destName||leaf(e.to),e.targetLine,e.confidence,e.evidence,e.receiver]),notes:r.memory.map(n=>[n.title,n.status])}:{found:false};

'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {createServer}=require('../app/server');
test('local HTTP serves UI and action API; rejects invalid origin',async t=>{const home=fs.mkdtempSync(path.join(os.tmpdir(),'sentinel-http-'));const app=createServer({home});const port=await app.start();t.after(()=>{app.server.close();fs.rmSync(home,{recursive:true,force:true})});const base=`http://127.0.0.1:${port}`;
const page=await fetch(base);assert.equal(page.status,200);assert.match(await page.text(),/Mapa del proyecto/);
const res=await fetch(base+'/api',{method:'POST',headers:{'content-type':'application/json','origin':base},body:JSON.stringify({action:'list'})});assert.equal(res.status,200);const data=await res.json();assert.equal(data.ok,true);assert.equal(data.data.projects.length,3);
const bad=await fetch(base+'/api',{method:'POST',headers:{'content-type':'application/json','origin':'https://evil.example'},body:'{"action":"list"}'});assert.equal(bad.status,403);
const forbidden=await fetch(base+'/app/core.js');assert.equal(forbidden.status,404);
// POST "simple" sin Origin (p. ej. formulario o text/plain) se rechaza por Content-Type.
const plain=await fetch(base+'/api',{method:'POST',headers:{'content-type':'text/plain'},body:'{"action":"list"}'});assert.equal(plain.status,415);
// DNS rebinding: un Host distinto de 127.0.0.1/localhost se rechaza (fetch no permite fijar Host; se usa http.request).
const badHost=await new Promise((resolve,reject)=>{const r=require('node:http').request({host:'127.0.0.1',port,path:'/api',method:'POST',headers:{'Host':'evil.example','Content-Type':'application/json'}},res=>{res.resume();resolve(res.statusCode)});r.on('error',reject);r.end('{"action":"list"}')});assert.equal(badHost,403);
// Cambio de proyecto desde la UI (estaba roto en v0.1).
const second=data.data.projects[1].id;
const sel=await fetch(base+'/api',{method:'POST',headers:{'content-type':'application/json','origin':base},body:JSON.stringify({action:'selectProject',args:{projectId:second}})});assert.equal(sel.status,200);
const after=await (await fetch(base+'/api',{method:'POST',headers:{'content-type':'application/json'},body:'{"action":"list"}'})).json();assert.equal(after.data.selected,second);
const nul=await fetch(base+'/api',{method:'POST',headers:{'content-type':'application/json'},body:'null'});assert.equal(nul.status,400);
});
test('API devuelve 409 en conflicto de memoria',async t=>{const home=fs.mkdtempSync(path.join(os.tmpdir(),'sentinel-http-'));const app=createServer({home});const port=await app.start();t.after(()=>{app.server.close();fs.rmSync(home,{recursive:true,force:true})});const base=`http://127.0.0.1:${port}/api`;
const call=(action,args)=>fetch(base,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,args})});
const note=(await (await call('addNote',{text:'hola'})).json()).data;
assert.equal((await call('updateNote',{id:note.id,text:'v2',expectedRev:1})).status,200);
const conflict=await call('updateNote',{id:note.id,text:'v2b',expectedRev:1});assert.equal(conflict.status,409);assert.equal((await conflict.json()).code,'CONFLICT');
});

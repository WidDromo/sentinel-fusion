'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {Sentinel}=require('../app/core');
const {callTool}=require('../app/agent-tools');
const {bridge,config}=require('../app/studio');
const {diff}=require('../app/meter');
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'sf-live-'));
 const engine=new Sentinel(home),c=config(home,'1234'),link=bridge(engine,c);
 t.after(()=>{link.server.close();fs.rmSync(home,{recursive:true,force:true});});
 const send=(seq,items,extra={})=>link.ingest({place:c.place,session:'localtest',seq,begin:seq===1,commit:true,items,...extra});
 return {link,engine,send,c};
}
const script=(id,source)=>({id,name:'Workspace.'+id,source});
test('two batches, incremental update, rename and isolated paths',t=>{
 const {link,engine,send}=fixture(t);
 send(1,[script('A','h.WalkSpeed=5')],{commit:false});
 assert.equal(engine.state.projects.length,0);
 send(2,[script('../B','x.WalkSpeed=3')],{full:true});
 const project=link.state().project;
 const idx=()=>engine.state.index[project];
 assert.equal(idx().stats.files,2);assert.equal(idx().stats.overlaps,1);
 send(3,[script('A','h.Health=15')]);
 assert.equal(idx().stats.cacheHits,1);assert.equal(idx().stats.overlaps,0);
 send(4,[{id:'A',name:'Workspace.A',removed:true},script('C','local foo=1')]);
 assert.equal(idx().stats.files,2);assert.ok(!Object.keys(idx().files).some(s=>s.includes('Workspace_A')));
 assert.throws(()=>send(6,[]));
 assert.throws(()=>send(5,[],{place:'5432'}));
});
test('reject missing token and browser origins',async t=>{
 const {link,c}=fixture(t);
 await new Promise(r=>link.server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+link.server.address().port;
 assert.equal((await fetch(url+'/sync',{method:'POST'})).status,403);
 assert.equal((await fetch(url+'/hello',{headers:{Origin:'https://example.org'}})).status,403);
 assert.equal((await (await fetch(url+'/hello')).json()).proof,c.server);
});
test('compact context bounded, changed evidence reappears',t=>{
 const {engine,send,link}=fixture(t);
 send(1,[script('A','local Knocked = 5\nh.Health=Knocked')]);
 const run=known=>callTool(engine,'sentinel_context',{query:'Knocked Health',budget:200,known},{project:link.state().project,compact:true});
 const first=run([]);assert.ok(JSON.stringify(first).length<=800);
 const id=first.hits[0][0]; assert.deepEqual(run([id]).unchanged,[id]);
 send(2,[script('A','local Knocked = 15')]);
 assert.notEqual(run([id]).hits[0][0],id);
});
test('usage counters keep cached tokens as subset, flag incomplete runs',()=>{
 const a={model:'m',role:'main',requests:2,known:1,input:80,cached:55,output:20};
 const r=diff([], [a]);assert.equal(r.total,100);assert.equal(r.complete,false);
 assert.throws(()=>diff([a],[]));
});

test('brief supports exact filenames and only acknowledges the lines delivered',t=>{
 const {engine,send,link}=fixture(t);
 send(1,[script('Short',Array.from({length:10},(_,i)=>'local playerHealth'+i+' = math.min(100, health.Value) -- '+ 'x'.repeat(80)).join('\n'))]);
 const project=link.state().project;
 const run=(query,budget,known=[])=>callTool(engine,'sentinel_context',{query,budget,known},{project,compact:true});
 const file=Object.keys(engine.state.index[project].files)[0];
 assert.ok(JSON.stringify(run(file,320)).includes(file));
 const first=run('playerHealth math',200);
 const ids=first.hits.map(r=>r[0]);
 assert.ok(ids.length);
 assert.deepEqual(run('playerHealth math',200,ids).unchanged,ids);
 assert.ok(run('playerHealth math',600,ids).hits.length);
});

test('Studio names, directed routes, call evidence and cached changes',t=>{
 const {send,engine,link}=fixture(t);
 send(1,[script('A','local b=require(script.Parent.B)\ns:SetAttribute("X",1)'),script('B','r:FireServer()'),script('C','r.OnServerEvent:Connect(f)\ns:GetAttribute("X")')]);
 const projectId=link.state().project;
 const run=(from,to)=>engine.execute('trail',{projectId,from,to});
 assert.deepEqual(run('A','C').steps.map(x=>x.type),['require','FireServer']);
 assert.equal(run('A','C').steps[0].confidence,'EXTRACTED');
 assert.equal(run('A','C').steps[1].receiver,'r.OnServerEvent:Connect(f)');
 assert.equal(run('C','A').found,false);
 send(2,[script('B','-- r:FireServer()')]);
 assert.equal(run('A','C').steps[0].type,'attribute');
 assert.equal(engine.state.index[projectId].stats.cacheHits,2);
});
test('Wiki links resolve in both directions and track changed symbols',t=>{
 const {send,engine,link}=fixture(t);
 send(1,[script('Sword','local function attack() end')]);
 const projectId=link.state().project;
 const note=engine.addNote({projectId,text:'# Timing\n[[Sword#attack]] #combate [[Fallos]]'});
 engine.addNote({projectId,text:'# Fallos\n[[Timing]] [[Nadie]]'});
 const get=()=>engine.notes({projectId}).find(n=>n.id===note.id);
 assert.equal(get().refs[0].line,1);assert.equal(get().back[0].title,'Fallos');
 assert.equal(get().tags[0],'combate');
 assert.ok(engine.graph({projectId}).edges.some(e=>e.type==='wiki'));
 send(2,[script('Sword','local function stop() end')]);
 assert.equal(get().status,'stale');assert.deepEqual(get().missing,['Sword#attack']);
 assert.throws(()=>engine.updateNote({id:note.id,projectId,expectedRev:0,text:'x'}));
});
test('Same-name scripts and note titles must not resolve arbitrarily',t=>{
 const {send,engine,link}=fixture(t);
 send(1,[script('One.A','return 1'),script('Two.A','return 2')]);
 const projectId=link.state().project;
 assert.throws(()=>engine.trail({projectId,from:'A',to:'A'}),/ambiguo/);
 for(let i=0;i<2;i++)engine.addNote({projectId,text:'# Título'});
 engine.addNote({projectId,text:'Ver [[Título]] y [[A]]'});
 assert.deepEqual(engine.notes({projectId})[0].missing,['Título','A']);
});

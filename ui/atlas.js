'use strict';
let editingNote=null;
function noteButton(id,label){
 return '<button type="button" class="anchor-chip" data-jump="'+esc(id)+'">'+esc(label)+'</button>';
}
function markdownPreview(text){
 let code=false;
 return text.split('\n').map(line=>{
  if(line.startsWith('```')){code=!code;return '';}
  if(code)return '<code>'+esc(line)+'</code>';
  const tag=/^#{1,3} /.test(line)?'h3':'div';
  const value=esc(line.replace(/^#{1,3} /,'').replace(/^[-*] /,'• ')).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/`([^`]+)`/g,'<code>$1</code>');
  return '<'+tag+'>'+(value||'<br>')+'</'+tag+'>';
 }).join('');
}
function noteLinks(n){
 const row=(name,items)=>items?.length?'<div class="atlas-links"><small>'+name+'</small>'+items.join('')+'</div>':'';
 const links=(items=[])=>items.map(x=>noteButton(x.id,x.title));
 return row('Enlaces',links(n.out))+row('Mencionada en',links(n.back))+
 row('Código',n.refs?.map(x=>'<button type="button" class="anchor-chip" data-file="'+esc(x.file)+'">'+esc(x.key)+(x.line?' · L'+x.line:'')+'</button>'))+
 row('Por resolver',n.missing?.map(x=>'<span>'+esc(x)+'</span>'))+
 '<div class="atlas-links"><button class="anchor-chip" data-edit="'+esc(n.id)+'">Editar</button><button class="anchor-chip" data-export="'+esc(n.id)+'">Exportar .md</button></div>';
}
function jumpNote(id){
 $('#atlas-find').value='';
 setView('notes');
 const el=document.getElementById('entry-'+id);
 if(el){el.hidden=false;el.scrollIntoView({block:'nearest'});el.focus();}
}
function filterNotes(){
 const q=$('#atlas-find').value.toLowerCase().trim();
 for(const n of state.notes){
  const el=document.getElementById('entry-'+n.id);
  if(el)el.hidden=!n.text.toLowerCase().includes(q);
 }
}
function resetNote(){
 editingNote=null;$('#note-form').reset();$('#atlas-cancel').hidden=true;
 $('#note-kind').disabled=false;$('#atlas-edit-label').textContent='Nueva nota';
}
function atlasInit(){
 $('#atlas-find').addEventListener('input',filterNotes);
 $('#atlas-cancel').onclick=resetNote;
 $('#atlas-import').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file)return;
  if(file.size>64000)return flash('El archivo supera el límite de importación.',true);
  const body=await file.text();
  if(body.length>16000)return flash('La nota supera los 16.000 caracteres.',true);
  if($('#note-input').value&&!confirm('¿Reemplazar el borrador por este Markdown?'))return;
  resetNote();$('#note-input').value=body;$('#note-input').focus();
 };
 document.addEventListener('click',e=>{
  const b=e.target.closest('[data-jump],[data-edit],[data-export],[data-source-path]');
  if(!b)return;
  if(b.dataset.jump)return jumpNote(b.dataset.jump);
  if(b.dataset.sourcePath){setView('notes');$('#atlas-from').value=b.dataset.sourcePath;$('#atlas-to').focus();return;}
  const n=state.notes.find(x=>x.id===(b.dataset.edit||b.dataset.export));if(!n)return;
  if(b.dataset.export){
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([n.text],{type:'text/markdown;charset=utf-8'}));
   a.download=(n.title.replace(/[^\p{L}\d _-]/gu,'_').slice(0,80)||'nota')+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }else{
   if($('#note-input').value&&!confirm('¿Abrir esta nota y reemplazar el borrador?'))return;
   editingNote={id:n.id,rev:n.rev,project:state.selected};
   $('#atlas-edit-label').textContent='Editar · r'+n.rev;$('#atlas-cancel').hidden=false;
   $('#note-input').value=n.text;$('#note-kind').value=n.kind;$('#note-kind').disabled=true;
   $('#note-anchor').value=n.anchors?.[0]?.file||'';$('#note-input').focus();
  }
 });
 $('#atlas-route').onsubmit=async e=>{
  e.preventDefault();
  const projectId=state.selected,box=$('#atlas-result');
  box.textContent='Buscando…';
  const r=await run('trail',{projectId,from:$('#atlas-from').value.trim(),to:$('#atlas-to').value.trim()});
  if(state.selected!==projectId)return;
  if(!r||!r.found){box.textContent='Sin ruta dirigida en el índice actual. Probá invertir el recorrido o indicar la ruta completa.';return;}
  box.innerHTML=r.steps.map(s=>'<article><small>'+esc(s.type)+' · '+(s.confidence==='INFERRED'?'inferida':'extraída')+'</small><button class="anchor-chip" data-file="'+esc(s.from)+'">'+esc(s.sourceName||s.from)+' · L'+s.line+'</button> → <button class="anchor-chip" data-file="'+esc(s.to)+'">'+esc(s.destName||s.to)+(s.targetLine?' · L'+s.targetLine:'')+'</button><code>'+esc(s.evidence)+(s.receiver?'\n'+esc(s.receiver):'')+'</code></article>').join('')+r.memory.map(n=>noteButton(n.id,n.title+(n.status==='stale'?' · revisar':''))).join('');
  if(!r.steps.length)box.prepend('Origen y destino coinciden. ');
  box.querySelectorAll('[data-file]').forEach(b=>b.onclick=()=>openFile(b.dataset.file));
  graphMain?.setHighlight(new Set(r.steps.flatMap(x=>['f:'+x.from,'f:'+x.to])));
 };
}

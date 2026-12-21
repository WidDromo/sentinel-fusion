'use strict';
const http=require('node:http');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {Sentinel,ROOT}=require('./core');
const UI=path.join(ROOT,'ui');
const ASSETS=path.join(ROOT,'assets');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.json':'application/json','.webmanifest':'application/manifest+json'};
// Lo que se puede hacer desde el móvil (red local): leer y escribir notas y canvases, consultar el índice.
// Nada que toque rutas del PC (añadir proyectos, bóveda, plugins) ni ajustes.
const LAN_ACTIONS=new Set(['pulse','list','summary','files','graph','notes','addNote','updateNote','deleteNote','preview','find','route','context','connections','signals','outline','read','refs','impact','contracts','status','canvases','getCanvas','saveCanvas','deleteCanvas','trail','changes','vaultStatus','saveAttachment']);
const LOCAL_ONLY=new Set(['lanStatus','lanStart','lanStop']);
const SECURITY={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};

function lanAddresses(port){
  const out=[];
  for(const list of Object.values(os.networkInterfaces()))for(const a of list||[])if(a.family==='IPv4'&&!a.internal)out.push(`http://${a.address}:${port}`);
  return out;
}

function createServer(options={}){
  const engine=options.engine||new Sentinel(options.home);
  if(options.bootstrap!==false)engine.bootstrap();
  const lan={server:null,port:0,code:'',sessions:new Map(),attempts:new Map()};

  function sendJson(res,code,body){res.writeHead(code,{...SECURITY,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body));}
  function lanStatus(){return {running:!!lan.server,port:lan.port,urls:lan.server?lanAddresses(lan.port):[],code:lan.server?lan.code:'',devices:lan.sessions.size};}
  function newCode(){lan.code=String(crypto.randomInt(0,1e6)).padStart(6,'0');}
  async function lanStart(port){
    if(lan.server)return lanStatus();
    newCode();lan.sessions.clear();lan.attempts.clear();
    const s=http.createServer((req,res)=>handle(req,res,true));
    await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(port===0?0:(Number(port)||47810),'0.0.0.0',()=>{s.removeListener('error',reject);resolve();});});
    lan.server=s;lan.port=s.address().port;
    return lanStatus();
  }
  function lanStop(){if(lan.server){lan.server.close();lan.server=null;}lan.sessions.clear();lan.code='';return lanStatus();}

  function cookie(req,name){const m=(req.headers.cookie||'').match(new RegExp('(?:^|;\\s*)'+name+'=([0-9a-f]{64})'));return m?m[1]:'';}
  function lanAuthed(req){const t=cookie(req,'sf_lan');return !!t&&lan.sessions.has(crypto.createHash('sha256').update(t).digest('hex'));}
  const PAIR_TEXT={
    es:{title:'Conectar con Sentinel',lead:'Escribe el código de 6 cifras que muestra Sentinel en tu PC, en Ajustes → Móvil.',label:'Código de 6 cifras',button:'Conectar',fine:'Solo funciona dentro de tu red local. Nada sale a internet.',tooMany:'Demasiados intentos. Espera un minuto.',wrong:'Código incorrecto.'},
    en:{title:'Connect to Sentinel',lead:'Enter the 6-digit code Sentinel shows on your PC, in Settings → Phone.',label:'6-digit code',button:'Connect',fine:'Works only inside your local network. Nothing goes to the internet.',tooMany:'Too many attempts. Wait a minute.',wrong:'Wrong code.'}
  };
  const pairLang=req=>/^es\b/i.test(String(req&&req.headers['accept-language']||''))?'es':'en';
  function pairPage(res,msgKey='',status=200,req=null){
    const lang=pairLang(req),T=PAIR_TEXT[lang],msg=msgKey?T[msgKey]:'';
    res.writeHead(status,{...SECURITY,'Content-Type':'text/html; charset=utf-8'});
    res.end(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${T.title}</title><link rel="stylesheet" href="/pair.css"></head><body><main class="pair"><img src="/assets/sentinel-mark.svg" alt="" width="56" height="56"><h1>${T.title}</h1><p>${T.lead}</p><form method="post" action="/pair"><input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required autofocus aria-label="${T.label}"><button>${T.button}</button></form>${msg?`<p class="err" role="alert">${msg}</p>`:''}<p class="fine">${T.fine}</p></main></body></html>`);
  }
  function handlePair(req,res){
    const ip=req.socket.remoteAddress||'?',now=Date.now();
    const rec=(lan.attempts.get(ip)||[]).filter(t=>now-t<60000);
    if(rec.length>=5)return pairPage(res,'tooMany',429,req);
    let body='';req.on('data',c=>{body+=c;if(body.length>300)req.destroy();});
    req.on('end',()=>{
      const code=(new URLSearchParams(body).get('code')||'').trim();
      const ok=lan.code&&/^\d{6}$/.test(code)&&crypto.timingSafeEqual(Buffer.from(code),Buffer.from(lan.code));
      if(!ok){
        rec.push(now);lan.attempts.set(ip,rec);
        if(rec.length>=5)newCode(); // muchos fallos: el código cambia
        return pairPage(res,'wrong',403,req);
      }
      const token=crypto.randomBytes(32).toString('hex');
      lan.sessions.set(crypto.createHash('sha256').update(token).digest('hex'),{ip,at:now});
      newCode(); // cada código sirve una sola vez
      res.writeHead(303,{...SECURITY,'Set-Cookie':`sf_lan=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`,Location:'/'});res.end();
    });
  }

  function handle(req,res,isLan){
    const host=req.headers.host||'';
    if(!isLan&&!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host)){res.writeHead(403);return res.end('Forbidden');}
    const pathname=new URL(req.url,'http://127.0.0.1/').pathname;
    const headers=SECURITY;
    if(isLan&&!lanAuthed(req)){
      if(pathname==='/pair'&&req.method==='POST')return handlePair(req,res);
      if(!(req.method==='GET'&&(pathname==='/pair.css'||pathname==='/assets/sentinel-mark.svg'))){
        if(req.method==='GET'&&pathname!=='/api')return pairPage(res,'',200,req);
        res.writeHead(401,headers);return res.end();
      }
    }
    if(pathname==='/api'){
      if(req.method!=='POST'){res.writeHead(405,headers);return res.end();}
      if(req.headers.origin&&req.headers.origin!==`http://${host}`){res.writeHead(403,headers);return res.end();}
      const site=req.headers['sec-fetch-site'];if(site&&!['same-origin','none'].includes(site)){res.writeHead(403,headers);return res.end();}
      // Solo JSON: impide POST "simples" (formularios/text/plain) que un navegador enviaría sin preflight CORS.
      if(!/^application\/json\b/i.test(req.headers['content-type']||'')){res.writeHead(415,headers);return res.end();}
      let bytes=0,body='';req.on('data',c=>{bytes+=c.length;if(bytes>4e6){if(!res.headersSent){res.writeHead(413,headers);res.end();}req.destroy();return;}body+=c;});
      req.on('end',async()=>{if(res.writableEnded)return;try{
        const data=JSON.parse(body);if(!data||typeof data!=='object')throw new Error('Petición no válida');
        if(isLan&&!LAN_ACTIONS.has(data.action))throw new Error('Desde el móvil esta acción no está disponible');
        engine.sync();let out;
        if(data.action==='pulse')out={link:options.link?.state(),index:engine.state.index[engine.state.selected]?.stats?.updatedAt,notesRev:(engine.state.notes[engine.state.selected]||[]).map(n=>n.id+'-'+n.rev).join(','),canvasRev:(engine.state.canvases?.[engine.state.selected]||[]).map(c=>c.id+'-'+c.rev).join(','),selected:engine.state.selected,tasks:require('./meter').read(engine.home).history.filter(x=>x.project===engine.state.selected).slice(0,6),remote:isLan};
        else if(LOCAL_ONLY.has(data.action)){
          if(isLan)throw new Error('Solo desde el PC');
          out=data.action==='lanStart'?await lanStart(data.args?.port):data.action==='lanStop'?lanStop():lanStatus();
        }else out=engine.execute(data.action,data.args??{});
        sendJson(res,200,{ok:true,data:out});
      }catch(err){sendJson(res,err&&err.code==='CONFLICT'?409:400,{ok:false,error:String(err.message||err).slice(0,400),code:err&&err.code||null});}});return;
    }
    if(req.method!=='GET'){res.writeHead(405,headers);return res.end();}
    // Plugins habilitados: /plugins/<id>/main.js o styles.css (solo los que el usuario activó).
    const plug=pathname.match(/^\/plugins\/([a-z0-9-]+)\/(main\.js|styles\.css)$/);
    if(plug){
      const file=require('./workspace').pluginAsset(engine,plug[1],plug[2]);
      if(!file){res.writeHead(404,headers);return res.end('Not found');}
      return fs.readFile(file,(e,buf)=>{if(e){res.writeHead(404,headers);return res.end();}res.writeHead(200,{...headers,'Content-Type':MIME[path.extname(file)]});res.end(buf);});
    }
    const att=pathname.match(/^\/attachments\/([0-9a-f]{12})\/([0-9a-f]{16}\.(?:png|jpg|gif|webp))$/);
    if(att){
      const file=require('./workspace').attachmentPath(engine,att[1],att[2]);
      if(!file){res.writeHead(404,headers);return res.end('Not found');}
      const type={png:'image/png',jpg:'image/jpeg',gif:'image/gif',webp:'image/webp'}[att[2].split('.').pop()];
      return fs.readFile(file,(e,buf)=>{if(e){res.writeHead(404,headers);return res.end();}res.writeHead(200,{...headers,'Cache-Control':'private, max-age=31536000, immutable','Content-Type':type});res.end(buf);});
    }
    let base=UI,file=pathname;
    if(file.startsWith('/assets/')){base=ASSETS;file=file.slice('/assets'.length);}
    else if(file==='/')file='/index.html';
    const requested=path.resolve(base,'.'+file);
    if(!requested.startsWith(path.resolve(base)+path.sep)){res.writeHead(403,headers);return res.end('Forbidden');}
    const type=MIME[path.extname(requested)];if(!type){res.writeHead(404,headers);return res.end('Not found');}
    fs.readFile(requested,(e,buffer)=>{if(e){res.writeHead(404,headers);return res.end('Not found');}
      const extra=pathname==='/sw.js'?{'Service-Worker-Allowed':'/'}:{};
      res.writeHead(200,{...headers,...extra,'Content-Type':type});res.end(buffer);});
  }

  const server=http.createServer((req,res)=>handle(req,res,false));
  server.on('close',()=>lanStop());
  return {server,engine,lan:{start:lanStart,stop:lanStop,status:lanStatus},start:(port=0)=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve(server.address().port);});})};
}
if(require.main===module){const app=createServer();app.start(Number(process.env.PORT)||0).then(p=>console.log(`Sentinel Fusion: http://127.0.0.1:${p}`));}
module.exports={createServer};

'use strict';
const {bridge,config}=require('./studio');
const {createServer}=require('./server');
const {Sentinel}=require('./core');
const engine=new Sentinel();
const place=process.argv[2];
const link=bridge(engine,config(engine.home,place));
link.server.on('error',err=>{console.error(err.message);process.exit(1);});
link.server.listen(47837,'127.0.0.1',async()=>{
 const app=createServer({engine,bootstrap:false,link});
 await app.start(47838);
 console.log('Sentinel Fusion · http://127.0.0.1:47838');
});

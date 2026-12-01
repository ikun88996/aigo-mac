// 在主进程里定位 "undefined is not a function" 的调用点：给 Module._compile 包一层，记录最近加载的模块
const http=require('http'),path=require('path');
const WebSocket=require(path.join(__dirname,'..','AIGO.app','Contents','Resources','app','node_modules','ws'));
const get=(u)=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej));
const expr=process.argv[2];
(async()=>{
  const list=JSON.parse(await get('http://127.0.0.1:9229/json/list'));
  const ws=new WebSocket(list[0].webSocketDebuggerUrl,{perMessageDeflate:false});
  let id=0;const pend=new Map();
  const call=(m,p)=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
  ws.on('message',m=>{const o=JSON.parse(m);if(o.id&&pend.has(o.id)){pend.get(o.id)(o);pend.delete(o.id);}});
  await new Promise(r=>ws.on('open',r));
  const r=await call('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});
  const v=r.result?.result?.value;
  console.log(typeof v==='string'?v:JSON.stringify(r.result).slice(0,2500));
  ws.close();
})().catch(e=>{console.error('ERR',e.message);process.exit(1)});

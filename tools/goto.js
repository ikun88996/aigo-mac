// 通过 vue-router 跳转并截图
const http=require('http'),path=require('path'),fs=require('fs');
const WebSocket=require(path.join(__dirname,'..','AIGO.app','Contents','Resources','app','node_modules','ws'));
const get=(u)=>new Promise((res,rej)=>http.get(u,r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(d));}).on('error',rej));
(async()=>{
  const route=process.argv[2]||'/theme-editor';
  const out=process.argv[3]||'/tmp/goto.png';
  const list=JSON.parse(await get('http://127.0.0.1:9444/json/list'));
  const t=list.find(x=>x.url.includes('index.html'));
  const ws=new WebSocket(t.webSocketDebuggerUrl,{perMessageDeflate:false});
  let id=0;const pend=new Map();
  const call=(m,p)=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method:m,params:p}));});
  ws.on('message',m=>{const o=JSON.parse(m);if(o.id&&pend.has(o.id)){pend.get(o.id)(o);pend.delete(o.id);}});
  await new Promise(r=>ws.on('open',r));
  const nav=await call('Runtime.evaluate',{returnByValue:true,expression:`(()=>{const app=document.querySelector('#app').__vue_app__;const r=app.config.globalProperties.$router;r.push('${route}');return 'ok'})()`});
  console.log('nav:', nav.result?.result?.value || JSON.stringify(nav.result));
  await new Promise(r=>setTimeout(r,5000));
  const r=await call('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(out,Buffer.from(r.result.data,'base64'));
  console.log('saved',out,fs.statSync(out).size);
  ws.close();
})();

// 极简 CDP 客户端：执行表达式并打印结果/异常
const http = require('http');
const WS = null;
const target = process.argv[2];      // 子串匹配 URL
const expr = process.argv[3];
const need = (u) => new Promise((res, rej) => http.get(u, r => { let d=''; r.on('data', c=>d+=c); r.on('end', ()=>res(d)); }).on('error', rej));
(async () => {
  const list = JSON.parse(await need('http://127.0.0.1:9444/json/list'));
  const t = list.find(x => x.url.includes(target));
  if (!t) return console.log('no target');
  const WebSocket = require(require('path').join(__dirname,'..','AIGO.app','Contents','Resources','app','node_modules','ws'));
  const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0; const pend = new Map();
  const call = (method, params) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.on('message', m => { const o = JSON.parse(m); if (o.id && pend.has(o.id)) { pend.get(o.id)(o); pend.delete(o.id); } });
  await new Promise(r => ws.on('open', r));
  const r = await call('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(r.result, null, 2).slice(0, 3000));
  ws.close();
})();

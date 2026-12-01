#!/usr/bin/env node
// aigo — AIGO 水冷屏 macOS 控制工具
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
// node-hid 解析顺序：环境变量 → 应用包内 node_modules → 本地 node_modules
const NM = process.env.AIGO_NODE_MODULES
  || [path.join(__dirname, '..', 'node_modules'),
      path.join(__dirname, '..', 'rt', 'AIGO.app', 'Contents', 'Resources', 'app', 'node_modules')]
      .find(p => { try { return require('fs').existsSync(path.join(p, 'node-hid')); } catch (e) { return false; } });
if (!NM) {
  console.error('找不到 node-hid。请设置 AIGO_NODE_MODULES 指向含 node-hid 的 node_modules 目录。');
  process.exit(1);
}
const HID = require(path.join(NM, 'node-hid'));

const VID = 0x1d6b;
const MODELS = {
  0x0103: ['C03P02S1099', 462, 1920, 'Linux'], 0x0113: ['C03P04S0600', 720, 1480, 'Linux'],
  0x011d: ['C03P05S0273', 320, 320, 'Linux'],  0x0120: ['C03P06S0340', 480, 480, 'Linux'],
  0x0136: ['C03P07S0599', 480, 960, 'RTOS'],   0x0137: ['C03P08S0400', 480, 480, 'RTOS'],
  0x0138: ['C03P09S0273', 320, 320, 'RTOS'],   0x0139: ['C03P0AS0340', 480, 480, 'RTOS'],
  0x0171: ['C03P0ES1099', 462, 1920, 'Linux'], 0x0172: ['C03P0FS0600', 720, 1480, 'RTOS'],
  0x0104: ['C05P01S0210', 480, 480, 'Linux'],
};

function frame(payload) {
  const p = Buffer.from(payload, 'latin1');
  const len = p.length + 5;
  let sum = ((len >> 8) & 0xff) + (len & 0xff);
  for (const b of p) sum = (sum + b) & 0xff;
  return Buffer.concat([Buffer.from([0, 0x5a, (len >> 8) & 0xff, len & 0xff]), p, Buffer.from([sum & 0xff, 0x5a])]);
}

/** 发送一条请求并等待响应，返回 {line, headers, body} */
function send(devPath, payload, { timeout = 2500, maxFrames = 8 } = {}) {
  return new Promise((resolve, reject) => {
    let dev;
    try { dev = new HID.HID(devPath); } catch (e) { return reject(new Error(`打不开设备：${e.message}`)); }
    const chunks = [];
    let timer;
    const done = (err) => {
      clearTimeout(timer);
      try { dev.close(); } catch (e) {}
      if (err) return reject(err);
      const raw = Buffer.concat(chunks);
      let text = raw.toString('latin1');
      const cl = /ContentLength=(\d+)/.exec(text);
      const idx = text.indexOf('\r\n\r\n');
      const head = idx < 0 ? text : text.slice(0, idx);
      let body = idx < 0 ? '' : text.slice(idx + 4);
      if (cl && idx >= 0) body = body.slice(0, Number(cl[1]));
      const lines = head.split('\r\n').filter(Boolean);
      const headers = {};
      for (const l of lines.slice(1)) {
        const m = l.match(/^([A-Za-z][\w-]*)\s*[=:]\s*(.*)$/);
        if (m) headers[m[1]] = m[2].trim();
      }
      resolve({ line: lines[0] || '', headers, body: body.replace(/\x00+$/, '') });
    };
    dev.on('data', (d) => {
      chunks.push(Buffer.from(d).subarray(Buffer.from(d)[0] === 0x5a ? 0 : 1));
      const cur = Buffer.concat(chunks).toString('latin1');
      const want = /ContentLength=(\d+)/.exec(cur);
      if (cur.includes('\r\n\r\n') && want && cur.length >= cur.indexOf('\r\n\r\n') + 4 + Number(want[1])) done();
      else if (chunks.length >= maxFrames) done();
      else { clearTimeout(timer); timer = setTimeout(() => done(), 220); }
    });
    dev.on('error', (e) => done(new Error(e.message)));
    timer = setTimeout(() => done(), timeout);
    try { dev.write(frame(payload)); } catch (e) { return done(new Error(e.message)); }
  });
}

async function listDevices() {
  const all = await HID.devicesAsync();
  return all.filter(d => d.vendorId === VID && d.usagePage === 0xff00);
}

function describe(d) {
  const m = MODELS[d.productId];
  return m ? `${m[0]} ${m[1]}×${m[2]} ${m[3]}` : '未知型号';
}

async function pick(pidArg) {
  const devs = await listDevices();
  if (!devs.length) throw new Error('没找到 AIGO 设备（VID 0x1D6B / usagePage 0xFF00）');
  if (pidArg) {
    const pid = parseInt(pidArg, 0);
    const d = devs.find(x => x.productId === pid);
    if (!d) throw new Error(`没有 PID 0x${pid.toString(16)} 的设备`);
    return d;
  }
  return devs[0];
}

const cmds = {
  async list() {
    const devs = await listDevices();
    if (!devs.length) return console.log('未发现设备');
    for (const d of devs) {
      console.log(`0x${d.productId.toString(16).padStart(4, '0')}  ${describe(d)}  sn=${d.serialNumber || '-'}`);
    }
  },
  async status(pid) {
    const d = await pick(pid);
    const r = await send(d.path, 'POST conn 1\r\n\r\n');
    let st; try { st = JSON.parse(r.body); } catch (e) { return console.log('无法解析：', r.body.slice(0, 200)); }
    const v = st.version || {};
    console.log(`${describe(d)}`);
    console.log(`序列号    ${st.sn}`);
    console.log(`固件      app ${v.app} / firmware ${v.firmware} / sdk ${v.sdk} / hw ${v.hardware}`);
    console.log(`亮度      ${st.brightness}/255`);
    console.log(`角度      ${st.degree}°`);
    console.log(`息屏超时  ${st.timeout}s`);
    console.log(`剩余空间  ${st.space} KB`);
    console.log(`实时显示  ${st.realtimeDisplay ? '开' : '关'}`);
    return st;
  },
  async brightness(pid, val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0 || n > 255) throw new Error('亮度需为 0–255');
    const d = await pick(pid);
    const body = JSON.stringify({ brightness: n });
    const r = await send(d.path, `POST brightness 1\r\nContentType=json\r\nContentLength=${Buffer.byteLength(body)}\r\n\r\n${body}`);
    console.log(`亮度 → ${n}：${r.line || '无响应'}`);
  },
  async rotate(pid, deg) {
    const n = Number(deg);
    if (![0, 90, 180, 270].includes(n)) throw new Error('角度需为 0/90/180/270');
    const d = await pick(pid);
    const body = JSON.stringify({ degree: n });
    const r = await send(d.path, `POST rotate 1\r\nContentType=json\r\nContentLength=${Buffer.byteLength(body)}\r\n\r\n${body}`);
    console.log(`角度 → ${n}°：${r.line || '无响应'}`);
  },
  async raw(pid, ...parts) {
    const d = await pick(pid);
    const payload = parts.join(' ').replace(/\\r\\n/g, '\r\n');
    const r = await send(d.path, payload);
    console.log('响应行:', r.line);
    console.log('头部:', r.headers);
    console.log('body:', r.body);
  },
};

const [cmd = 'list', ...args] = process.argv.slice(2);
if (!cmds[cmd]) {
  console.log(`用法: aigo <command>
  list                       列出设备
  status [pid]               查询状态
  brightness <0-255> [pid]   设置亮度
  rotate <0|90|180|270> [pid] 设置旋转
  raw '<payload>' [pid]      发送原始报文（\\r\\n 会转成回车换行）`);
  process.exit(1);
}
try {
  const maybePid = args.find(a => /^0x[0-9a-f]+$/i.test(a));
  const nums = args.filter(a => !/^0x[0-9a-f]+$/i.test(a));
  const argv = cmd === 'raw' ? nums : nums;
  if (cmd === 'raw') await cmds.raw(maybePid, ...argv);
  else await cmds[cmd](maybePid, ...argv);
} catch (e) {
  console.error('错误:', e.message);
  process.exit(1);
}

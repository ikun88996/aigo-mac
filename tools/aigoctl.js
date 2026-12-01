// 真机工具：直接对 AIGO 水冷屏发 HID 报文（不经 shim）
const path = require('path');
const NM = process.env.AIGO_NODE_MODULES
  || [path.join(__dirname, '..', 'node_modules'), path.join(__dirname, '..', 'rt', 'AIGO.app', 'Contents', 'Resources', 'app', 'node_modules')]
      .find(p => { try { return require('fs').existsSync(path.join(p, 'node-hid')); } catch (e) { return false; } });
const HID = require(path.join(NM, 'node-hid'));

const VID = 0x1D6B;
function buildFrame(payloadStr) {
  const p = Buffer.from(payloadStr, 'latin1');
  const len = p.length + 5;
  let sum = ((len >> 8) & 0xff) + (len & 0xff);
  for (const b of p) sum = (sum + b) & 0xff;
  return Buffer.concat([Buffer.from([0x00, 0x5a, (len >> 8) & 0xff, len & 0xff]), p, Buffer.from([sum & 0xff, 0x5a])]);
}
function hex(b) { return Buffer.from(b).toString('hex'); }

const cmd = process.argv[2] || 'list';
const pid = parseInt(process.argv[3] || '0x137', 0);

(async () => {
  const all = await HID.devicesAsync();
  const ours = all.filter(d => d.vendorId === VID);
  console.log('== AIGO 类设备 ==');
  for (const d of ours) {
    let info = {};
    try { info = d.getDeviceInfo ? d.getDeviceInfo() : {}; } catch (e) {}
    console.log(JSON.stringify({ pid: d.productId.toString(16), path: d.path, usagePage: d.usagePage, usage: d.usage, info }));
  }
  if (cmd === 'list') return;

  // 真机只认路径（DevSrvsID），且响应包可能超 64 字节，需按需读取
  const target = ours.find(d => d.productId === pid);
  if (!target) { console.log('no such pid'); return; }
  const dev = new HID.HID(target.path);
  const got = [];
  dev.on('data', d => { got.push(Buffer.from(d)); console.log('<<', hex(d), '|', Buffer.from(d).toString('latin1').replace(/[^\x20-\x7e]/g, '.')); });
  dev.on('error', e => console.log('ERR', e.message));

  const frame = buildFrame(cmd);
  console.log('>>', hex(frame));
  dev.write(frame);
  await new Promise(r => setTimeout(r, 2500));
  dev.close();
  console.log('收到帧数:', got.length);
})().catch(e => { console.log('FAIL', e.message); });

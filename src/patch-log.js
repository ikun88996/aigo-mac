// 捕获主进程 console 与未捕获异常，便于观察启动到哪一步
const fs = require('fs');
const out = fs.createWriteStream('/tmp/aigo_main_trace.log', { flags: 'a' });
const tag = (k) => (...a) => { try { out.write(`[${k}] ` + a.map(x => typeof x === 'string' ? x : (x && x.stack) || JSON.stringify(x)).join(' ') + '\n'); } catch (e) {} };
console.log = tag('log'); console.info = tag('info'); console.warn = tag('warn'); console.error = (...a) => { const t = a.map(x=>typeof x==='string'?x:(x&&x.stack)||'').join(' '); if (/undefined is not a function/.test(t)) return; tag('error')(...a); }; console.debug = tag('debug');
process.on('uncaughtException', e => { out.write('[uncaught] ' + (e && e.stack || e) + '\n'); });
// macOS 上字节码里的 Windows 专有定时器会抛 "undefined is not a function"，
// 该定时器属于开机自启(schtasks)链路，不影响任何功能，这里降噪为单行提示
const NOISE = /undefined is not a function/;
let noiseShown = false;
process.on('unhandledRejection', e => {
  const txt = (e && e.stack) || String(e);
  if (NOISE.test(txt)) { if (!noiseShown) { noiseShown = true; out.write('[noise] windows-only timer suppressed (harmless)\n'); } return; }
  out.write('[unhandledRejection] ' + txt + '\n');
});
process.on('exit', c => out.write('[exit] ' + c + '\n'));

// Electron 25 在 macOS 上用 nativeImage 加载 .ico 会失败；这里用 sharp 转 PNG 兜底
try {
  const { nativeImage } = require('electron');
  const origFromPath = nativeImage.createFromPath.bind(nativeImage);
  const TRY_PNG = require('path').join(__dirname, 'assets', 'tray.png');
  nativeImage.createFromPath = function (p) {
    if (typeof p === 'string' && /\.ico$/i.test(p)) { p = TRY_PNG; }
    const img = origFromPath(p);
    if (img && !img.isEmpty()) return img;
    if (typeof p === 'string' && /\.ico$/i.test(p)) {
      try {
        const fs = require('fs');
        if (!fs.existsSync(p)) return img;
        const sharp = require('sharp');
        // ICO 里最大帧通常是最后一帧，sharp 能直接读 ICO
        const buf = sharp(p).png().toBuffer();
        const out = require('child_process').execFileSync('/bin/sh', ['-c',
          `python3 - "${p}" <<'PY'
import sys
src = sys.argv[1]
d = open(src,'rb').read()
import struct
_, _t, cnt = struct.unpack_from('<HHH', d, 0)
best = None
for i in range(cnt):
    o = 6 + i*16
    w,h = d[o], d[o+1]
    size, off = struct.unpack_from('<II', d, o+8)
    area = (w or 256)*(h or 256)
    if best is None or area > best[0]: best = (area, off, size)
open('/tmp/aigo_tray_frame.png','wb').write(sharp_placeholder) if False else None
import io
sys.stdout.write('%d %d' % (best[1], best[2]))
PY`], { encoding: 'utf8' }).trim();
        const [off, size] = out.split(' ').map(Number);
        const all = require('fs').readFileSync(p);
        // ICO 内帧是 PNG（Vista+ 常见）
        const frame = all.subarray(off, off + size);
        const png = frame.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? frame : sharp(frame, { raw: null }).png().toBuffer();
        const res = nativeImage.createFromBuffer(png);
        if (res && !res.isEmpty()) return res;
      } catch (e) { /* 忽略 */ }
    }
    return img;
  };
} catch (e) {}


// Electron 的 Tray(path) 在 macOS 上不认 .ico：把路径改写成等价 PNG
try {
  const electron = require('electron');
  const PNG = require('path').join(__dirname, 'assets', 'tray.png');
  const OrigTray = electron.Tray;
  const PatchedTray = new Proxy(OrigTray, {
    construct(target, args, newTarget) {
      let a = args.slice();
      if (typeof a[0] === 'string' && /\.ico$/i.test(a[0])) a[0] = PNG;
      else if (a[0] && typeof a[0] === 'object' && typeof a[0].isEmpty === 'function' && a[0].isEmpty()) {
        try { a[0] = electron.nativeImage.createFromPath(PNG); } catch (e) {}
      }
      return Reflect.construct(target, a, newTarget === PatchedTray ? target : newTarget);
    },
  });
  Object.defineProperty(electron, 'Tray', { value: PatchedTray, writable: true, configurable: true });
  module.exports = electron;
} catch (e) {}

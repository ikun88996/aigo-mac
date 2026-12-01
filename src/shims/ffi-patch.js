// 原地替换 @jellybrick/ffi-napi 的 Library：Windows DLL 走记录型桩，其余走真实现
const fs = require('fs');
const ffi = require(require('path').join(__dirname,'..','node_modules','@jellybrick','ffi-napi','lib','ffi.js'));
const LOG = '/tmp/aigo_ffi.log';
const log = (...a) => { try { fs.appendFileSync(LOG, a.map(String).join('\t') + '\n'); } catch (e) {} };
const describe = (v) => {
  if (Buffer.isBuffer(v)) return `<buf:${v.length}>`;
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'function') return '[fn]';
  if (typeof v === 'object') { try { return JSON.stringify(v).slice(0, 160); } catch (e) { return '[obj]'; } }
  return JSON.stringify(v);
};
const seen = new Set();
// 判定：能真加载就真加载；加载不了（Windows DLL）再退化为记录桩
const isWinDll = (p) => {
  const sp = String(p);
  if (/\.dll/i.test(sp)) return true;
  try { return !require('fs').existsSync(sp) && !sp.startsWith('/usr/lib') && !sp.startsWith('/System'); } catch (e) { return false; }
};
if (!ffi.__patched) {
  const realLibrary = ffi.Library;
  const wrapper = function Library(path, defs) {
    if (isWinDll(path)) {
      log('LOAD-STUB', path, JSON.stringify(Object.keys(defs || {})));
      return new Proxy({}, {
        get(t, prop) {
          if (typeof prop !== 'string') return undefined;
          const key = String(path) + '!' + prop;
          if (!seen.has(key)) { seen.add(key); log('SYMBOL', path, prop, JSON.stringify((defs || {})[prop] || null)); }
          return function () { log('CALL', path, prop, Array.prototype.map.call(arguments, describe).join(' | ')); return 0; };
        },
      });
    }
    try { return realLibrary.call(this, path, defs); }
    catch (err) {
      log('LOAD-FALLBACK', path, String(err && err.message).split('\n')[0]);
      return new Proxy({}, {
        get(t, prop) {
          if (typeof prop !== 'string') return undefined;
          log('SYMBOL', path, prop, JSON.stringify((defs || {})[prop] || null));
          return function () { log('CALL', path, prop, Array.prototype.map.call(arguments, describe).join(' | ')); return 0; };
        },
      });
    }
  };
  Object.setPrototypeOf(wrapper, realLibrary);
  ffi.Library = wrapper;
  ffi.__patched = true;
  log('PATCHED', 'ffi.Library');
}
module.exports = ffi;

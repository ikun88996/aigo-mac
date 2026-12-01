// 用 macOS 实现顶替 Windows 专用原生模块
const path = require('path');
const Module = require('module');
const SHIMS = path.join(__dirname, 'shims');
const MAP = {
  'node-hwinfo': 'node-hwinfo.js',
  'diskusage': 'diskusage.js',
  '@paymoapp/electron-shutdown-handler': 'electron-shutdown-handler.js',
  'node-buffer-direction': 'node-buffer-direction.js',
};
const orig = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (Object.prototype.hasOwnProperty.call(MAP, request) && parent && /out\/main/.test(String(parent.filename||''))) {
    try { return require.resolve(path.join(SHIMS, MAP[request])); } catch (e) {}
  }
  if (request === '@jellybrick/ffi-napi' || request === 'ffi-napi') {
    // 原地 patch 真模块的 Library，保持其余导出（FFI_TYPES/getErrno 等）完全不变
    try { require(path.join(SHIMS, 'ffi-patch.js')); } catch (e) {}
  }
  return orig.call(this, request, parent, ...rest);
};

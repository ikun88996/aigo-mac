// 让 fluent-ffmpeg 在 macOS 上找到正确的 ffmpeg 可执行文件
const path = require('path');
const fs = require('fs');
const Module = require('module');

const CANDIDATES = [
  path.join(__dirname, '..', 'bin', 'ffmpeg'),
];

function pick() {
  for (const p of CANDIDATES) { try { if (fs.existsSync(p)) return p; } catch (e) {} }
  return null;
}

function apply() {
  const bin = pick();
  if (!bin) return;
  try {
    const ff = require(path.join(__dirname, '..', 'node_modules', 'fluent-ffmpeg'));
    if (ff && typeof ff.setFfmpegPath === 'function') { ff.setFfmpegPath(bin); console.log('[ffmpeg-mac] setFfmpegPath -> ' + bin); }
    const proc = require(path.join(__dirname, '..', 'node_modules', 'fluent-ffmpeg', 'lib', 'processor.js'));
    if (proc && proc.prototype) { proc.prototype._getFfmpegPath = function () { return bin; }; }
  } catch (e) { console.log('[ffmpeg-mac] failed: ' + (e && e.message)); }
}
module.exports = { apply };

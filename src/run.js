require('./patch-log.js');
try { require('./shims/safe-timers.js'); } catch (e) { console.log('[safe-timers] failed: ' + (e && e.message)); }
require('./shim-loader.js');
process.env.NODE_ENV = process.env.NODE_ENV || 'production';

// 在字节码加载之前接管 sysinfo 通道（必须在 index.js 之前）
try { require('./shims/ipc-preload.js'); } catch (e) { console.log('[ipc-preload] failed: ' + (e && e.message)); }

try { require('./shims/ffmpeg-mac.js').apply(); } catch (e) { console.log('[ffmpeg-mac] load failed: ' + (e && e.message)); }

require('./out/main/index.js');

// 让主进程里的定时器回调异常不冒泡为 unhandledRejection
// Windows 版字节码里有个定时器会调用 Windows 专有 API（本机不存在），macOS 上无意义
const seen = new Set();
const wrap = (fn) => {
  if (typeof fn !== 'function') return fn;
  return function (...args) {
    try {
      const r = fn.apply(this, args);
      if (r && typeof r.catch === 'function') {
        return r.catch((e) => {
          const k = String(e && e.message || e);
          if (!seen.has(k)) { seen.add(k); try { console.log('[safe-timers] suppressed: ' + k); } catch (_) {} }
        });
      }
      return r;
    } catch (e) {
      const k = String(e && e.message || e);
      if (!seen.has(k)) { seen.add(k); try { console.log('[safe-timers] suppressed: ' + k); } catch (_) {} }
      return undefined;
    }
  };
};
const _setTimeout = global.setTimeout, _setInterval = global.setInterval;
global.setTimeout = function (fn, ...rest) { return _setTimeout(wrap(fn), ...rest); };
global.setInterval = function (fn, ...rest) { return _setInterval(wrap(fn), ...rest); };
console.log('[safe-timers] installed');

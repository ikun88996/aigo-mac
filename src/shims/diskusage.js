const cp = require('child_process');
function calc(p) {
  const out = cp.execFileSync('/bin/df', ['-k', p], { encoding: 'utf8' }).trim().split('\n').pop().split(/\s+/);
  const total = parseInt(out[1], 10) * 1024, avail = parseInt(out[3], 10) * 1024;
  return { total, free: total - parseInt(out[2],10)*1024, available: avail };
}
module.exports = {
  check(p, cb) { if (cb) { try { cb(null, calc(p)); } catch (e) { cb(e); } } else { return Promise.resolve(calc(p)); } },
  checkSync(p) { return calc(p); },
};

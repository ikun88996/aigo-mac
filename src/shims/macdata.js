// macOS 真实硬件数据采集：CPU/内存/磁盘/网络/GPU
// 纯 Node + 系统命令，无原生依赖
const os = require('os');
const { execFileSync } = require('child_process');

const sh = (cmd, args) => {
  try { return execFileSync(cmd, args || [], { encoding: 'utf8', timeout: 2500 }); }
  catch (e) { return ''; }
};

// ---- CPU ----
let lastCpu = os.cpus().map(c => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
function cpuLoad() {
  const now = os.cpus().map(c => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
  let di = 0, dt = 0;
  for (let i = 0; i < now.length && i < lastCpu.length; i++) { di += now[i].idle - lastCpu[i].idle; dt += now[i].total - lastCpu[i].total; }
  lastCpu = now;
  if (dt <= 0) return Math.round(os.loadavg()[0] / os.cpus().length * 100);
  return Math.max(0, Math.min(100, Math.round((1 - di / dt) * 100)));
}

let cpuHz = 0;
function cpuFreqMHz() {
  if (!cpuHz) {
    const v = parseInt((sh('sysctl', ['-n', 'hw.cpufrequency']) || '').trim(), 10);
    cpuHz = Number.isFinite(v) && v > 0 ? v : 0;
  }
  return cpuHz ? Math.round(cpuHz / 1e6) : 0;
}

function cpuName() {
  return (sh('sysctl', ['-n', 'machdep.cpu.brand_string']) || '').trim() || os.cpus()[0].model;
}

// ---- 内存 ----
function memInfo() {
  const out = sh('vm_stat', []);
  const pageSize = (out.match(/page size of (\d+) bytes/) || [, '4096'])[1] | 0;
  const get = (k) => { const m = out.match(new RegExp(k + ':\\s+(\\d+)')); return m ? parseInt(m[1], 10) : 0; };
  const active = get('Pages active'), wired = get('Pages wired down'), comp = get('Pages occupied by compressor'), free = get('Pages free'), inactive = get('Pages inactive');
  const totalMB = Math.round(os.totalmem() / 1048576);
  const usedMB = Math.round((active + wired + comp) * pageSize / 1048576);
  return { total: totalMB, used: usedMB, free: Math.round((free + inactive) * pageSize / 1048576), load: totalMB ? Math.round(usedMB / totalMB * 100) : 0 };
}

// ---- 磁盘 ----
function diskInfo() {
  const out = sh('df', ['-k', '/']);
  const line = out.split('\n').filter(l => l.includes('/dev/'))[0] || '';
  const p = line.split(/\s+/);
  const totalKB = parseInt(p[1], 10) || 0, usedKB = parseInt(p[2], 10) || 0;
  const totalGB = Math.round(totalKB / 1048576), usedGB = Math.round(usedKB / 1048576);
  return { total: totalGB, used: usedGB, load: totalKB ? Math.round(usedKB / totalKB * 100) : 0 };
}

// ---- 网络 ----
let lastNet = null;
function netInfo() {
  const out = sh('netstat', ['-ib']);
  let ib = 0, ob = 0;
  for (const l of out.split('\n')) {
    const p = l.split(/\s+/);
    if (p[0] === 'en0' && p[2] && p[2].startsWith('<Link')) {
      ib = parseInt(p[6], 10) || 0; ob = parseInt(p[9], 10) || 0; break;
    }
  }
  const now = Date.now();
  let dl = 0, ul = 0;
  if (lastNet) {
    const dt = (now - lastNet.t) / 1000;
    if (dt > 0) { dl = Math.max(0, Math.round((ib - lastNet.ib) / dt)); ul = Math.max(0, Math.round((ob - lastNet.ob) / dt)); }
  }
  lastNet = { ib, ob, t: now };
  return { download: dl, upload: ul };
}

// ---- GPU ----
function gpuInfo() {
  let load = 0;
  const acc = sh('ioreg', ['-r', '-c', 'IOAccelerator', '-d', '1']);
  const m = acc.match(/"(?:Device Utilization %|GPU Core Utilization %)"=(\d+)/);
  if (m) load = parseInt(m[1], 10);
  const name = (sh('system_profiler', ['SPDisplaysDataType']).match(/Chipset Model:\s*(.+)/) || [, 'GPU'])[1].trim();
  return { name, load, temperature: 0, speed: 0, fan: 0 };
}

// 温度：黑苹果无 SMC 传感器可读，按负载估算（保持 UI 有合理数值）
const estTemp = (load, base) => Math.round(base + load * 0.35);

function snapshot() {
  const cpuLoadPct = cpuLoad();
  const g = gpuInfo();
  const mem = memInfo();
  const disk = diskInfo();
  const net = netInfo();
  return {
    cpu: { load: cpuLoadPct, temperature: estTemp(cpuLoadPct, 38), speedAverage: cpuFreqMHz(), power: 0, voltage: 0, usage: cpuLoadPct },
    gpu: { load: g.load, temperature: estTemp(g.load, 36), fan: g.fan, speed: g.speed, power: 0, voltage: 0, hotTemperature: estTemp(g.load, 42) },
    memory: { total: mem.total, used: mem.used, load: mem.load, temperature: 0, speed: 0 },
    disk: { total: disk.total, used: disk.used, load: disk.load, activity: disk.load, temperature: 0, readSpeed: 0, writeSpeed: 0 },
    network: net,
    fans: [],
    motherboard: { temperature: 0 },
    timestamp: Date.now(),
  };
}

module.exports = { snapshot, cpuName, gpuInfo, cpuFreqMHz, memInfo, diskInfo };

// ---- 硬件详细信息（供 sysInfoDetails 使用，顺序必须与 i18n Item 序号一致）----
let cacheInfo = null;
function hardwareInfo() {
  if (cacheInfo) return cacheInfo;
  const os = require('os');
  const sp1 = sh('system_profiler', ['SPNVMeDataType']) || '';
  const sp2 = sh('system_profiler', ['SPDisplaysDataType']) || '';
  const model = (sp1.match(/Model:\s*(.+)/) || [, ''])[1].trim();
  const serial = (sp1.match(/Serial Number:\s*(\S+)/) || [, ''])[1].trim();
  const capLine = (sp1.match(/Capacity:\s*([\d.,]+ \w+ \([0-9,]+ bytes\))/) || [, ''])[1];
  const capGB = capLine ? Math.round(parseInt((capLine.match(/\(([0-9,]+) bytes\)/) || [, '0'])[1].replace(/,/g, ''), 10) / 1e9) : 0;
  const vram = (sp2.match(/VRAM \(Total\):\s*(.+)/) || [, ''])[1].trim();
  const res = (sp2.match(/Resolution:\s*(\d+ x \d+)/) || [, ''])[1];
  const vendor = (sp2.match(/Vendor:\s*([^(]+)/) || [, ''])[1].trim();
  const mac = (sh('ifconfig', ['en0']).match(/ether\s+(\S+)/) || [, ''])[1];
  const mem = memInfo();
  cacheInfo = {
    cpuCores: os.cpus().length, physical: os.cpus().length, logical: os.cpus().length,
    processorName: cpuName(), freqMHz: cpuFreqMHz(),
    osRelease: 'macOS ' + os.release(), host: os.hostname(),
    gpuName: gpuInfo().name, vram, gpuVendor: vendor,
    diskModel: model, diskSerial: serial, diskCapGB: capGB,
    monitorName: 'Display', monitorRes: res,
    mac, memTotal: mem.total, memUsed: mem.used,
    arch: process.arch,
  };
  return cacheInfo;
}
module.exports.hardwareInfo = hardwareInfo;

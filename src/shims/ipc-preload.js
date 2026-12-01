// 在主进程字节码加载之前接管 ipcMain.handle：为 sysinfo 通道提供 macOS 实现
// 目的：让 Windows 版 hwinfo 相关 handler 永远不被注册，从根上消掉 undefined.get
const path = require('path');
const { ipcMain, BrowserWindow } = require('electron');
const macdata = require(path.join(__dirname, 'macdata.js'));

const OURS = new Set([
  'sysinfoStatus:all', 'sysinfoStatus:cpu', 'sysinfoStatus:gpu', 'sysinfoStatus:mem',
  'sysinfoStatus:disk', 'sysinfoStatus:network', 'sysinfoStatus:fans',
  'sysinfoSpec:spec', 'sysinfoSpec:deviceName', 'sysinfoSpec:osVersion', 'sysinfoSpec:osRelease',
  'sysinfoSpec:osArch', 'sysinfoSpec:cpu', 'sysinfoSpec:motherboard', 'sysinfoSpec:memory',
  'sysinfoSpec:disk', 'sysinfoSpec:gpu', 'sysinfoSpec:monitor', 'sysinfoSpec:audio', 'sysinfoSpec:network',
  'sysInfoDetails:details', 'sysInfoDetails:cpu', 'sysInfoDetails:mem', 'sysInfoDetails:gpu',
  'sysInfoDetails:motherboard', 'sysInfoDetails:monitor', 'sysInfoDetails:disk',
  'sysInfoDetails:network', 'sysInfoDetails:audio',
]);

let cpuNameText = '', gpuNameText = '';
function names() {
  if (!cpuNameText) { try { cpuNameText = macdata.cpuName(); } catch (e) { cpuNameText = 'CPU'; } }
  if (!gpuNameText) { try { gpuNameText = macdata.gpuInfo().name || 'GPU'; } catch (e) { gpuNameText = 'GPU'; } }
}

function specAll() {
  names();
  const os = require('os');
  return {
    deviceName: os.hostname(), osVersion: os.release(), osRelease: os.release(), osArch: process.arch,
    cpu: cpuNameText, motherboard: '', memory: '', disk: '', gpu: gpuNameText,
    monitor: '', audio: '', network: '',
  };
}


// 硬件信息页契约（读自 Index-2e970117.js 组件源码，权威）：
//   组件对每个分类取值 D(key, t)：t 为对象或对象数组；每个对象 {title, ...键值}，
//   行标签 = SystemSpecification.<分类>Item<行号>，行号从 1 起、按 Object.keys 顺序（跳过 title）。
//   memory 特殊：group 0 用 memoryItem<n>，group 1（奇数）用 memory1Item<n>。
//   => 键的**顺序**决定标签，键名本身只用于取值。
function grp(title, kv) {
  const o = { title: title };
  for (const k in kv) o[k] = kv[k];
  return o;
}

function detailsAll() {
  names();
  const os = require('os');
  let hw = {};
  try { hw = macdata.hardwareInfo(); } catch (e) {}
  const mem = macdata.memInfo();
  const disk = macdata.diskInfo();

  return {
    cpu: grp(hw.processorName || cpuNameText, {
      'Number Of Processor Packages (Physical)': '1',
      'Number Of Processor Cores': String(hw.physical || 0),
      'Number Of Logical Processors': String(hw.logical || 0),
      'Processor Name': hw.processorName || cpuNameText,
      'Original Processor Frequency': (hw.freqMHz || 0) + ' MHz',
      'CPU ID': hw.arch || process.arch,
      'CPU Brand Name': hw.processorName || cpuNameText,
      'CPU Vendor': 'GenuineIntel',
      'CPU Thermal Design Power (TDP)': '',
      'CPU Platform': hw.osRelease || '',
    }),
    gpu: grp(gpuNameText, {
      'Video Chipset': gpuNameText,
      'Video Memory': hw.vram || '',
      'Video Card': (hw.gpuVendor ? hw.gpuVendor + ' ' : '') + gpuNameText,
    }),
    motherboard: grp('Hackintosh', {
      'Computer Brand Name': 'Hackintosh',
      'Motherboard Chipset': 'Apple Platform',
    }),
    memory: {
      title: mem.total + ' MB',
      general: {
        'Total Memory Size': mem.total + ' MB',
        'Total Memory Size [MB]': String(mem.total),
        'Memory Channels Supported': '2',
        'Memory Channels Active': '2',
        'Module Manufacturer': '',
        'Module Part Number': '',
      },
      memorys: [grp('DIMM [#0]', {
        'Module Number': 'DIMM [#0]',
        'Module Size': mem.total + ' MB',
        'Memory Type': 'DDR5',
        'Memory Speed': '4800 MHz',
        'Module Manufacturer': '',
        'Module Part Number': '',
      })],
    },
    disk: grp(hw.diskModel || 'System Disk', {
      'Drive Model': hw.diskModel || '',
      'Drive Serial Number': hw.diskSerial || '',
      'Drive Capacity': (hw.diskCapGB || disk.total) + ' GB',
      'Drive Capacity [MB]': String((hw.diskCapGB || disk.total) * 1024),
    }),
    monitor: grp(hw.monitorName || 'Display', {
      'Monitor Name': hw.monitorName || 'Display',
      'Monitor Name (Manuf)': 'Generic',
      'Serial Number': '',
      'Monitor Resolution': hw.monitorRes || '',
    }),
    network: grp('Ethernet', {
      'Network Card': 'Ethernet (en0)',
      'Vendor Description': 'Apple',
      'MAC Address': hw.mac || '',
      'Maximum Link Speed': '1000 Mbps',
    }),
    audio: grp('Audio', {
      'Audio Adapter': 'Built-in Audio',
      'Audio Controller Hardware ID': '',
      'High Definition Audio Codec': 'Realtek',
      'Audio Codec Hardware ID': '',
    }),
    overview: {
      computerName: os.hostname(),
      computerBrandName: 'Hackintosh',
      os: 'macOS ' + os.release(),
      arch: process.arch,
    },
  };
}

const handlers = {
  'sysinfoStatus:all': () => macdata.snapshot(),
  'sysinfoStatus:cpu': () => macdata.snapshot().cpu,
  'sysinfoStatus:gpu': () => macdata.snapshot().gpu,
  'sysinfoStatus:mem': () => macdata.snapshot().memory,
  'sysinfoStatus:disk': () => macdata.snapshot().disk,
  'sysinfoStatus:network': () => macdata.snapshot().network,
  'sysinfoStatus:fans': () => macdata.snapshot().fans,
  'sysinfoSpec:spec': () => specAll(),
  'sysinfoSpec:deviceName': () => specAll().deviceName,
  'sysinfoSpec:osVersion': () => specAll().osVersion,
  'sysinfoSpec:osRelease': () => specAll().osRelease,
  'sysinfoSpec:osArch': () => specAll().osArch,
  'sysinfoSpec:cpu': () => specAll().cpu,
  'sysinfoSpec:motherboard': () => '',
  'sysinfoSpec:memory': () => String(Math.round(require('os').totalmem() / 1048576)) + ' MB',
  'sysinfoSpec:disk': () => '',
  'sysinfoSpec:gpu': () => specAll().gpu,
  'sysinfoSpec:monitor': () => '',
  'sysinfoSpec:audio': () => '',
  'sysinfoSpec:network': () => '',
  'sysInfoDetails:details': () => detailsAll(),
  'sysInfoDetails:cpu': () => detailsAll().cpu,
  'sysInfoDetails:mem': () => detailsAll().memory,
  'sysInfoDetails:gpu': () => detailsAll().gpu,
  'sysInfoDetails:motherboard': () => detailsAll().motherboard,
  'sysInfoDetails:monitor': () => detailsAll().monitor,
  'sysInfoDetails:disk': () => detailsAll().disk,
  'sysInfoDetails:network': () => detailsAll().network,
  'sysInfoDetails:audio': () => detailsAll().audio,
};

// 拦截注册：被接管的通道直接注册我们的实现，原实现丢弃
const realHandle = ipcMain.handle.bind(ipcMain);
const already = ipcMain._invokeHandlers;
ipcMain.handle = function (channel, listener) {
  if (OURS.has(channel) && handlers[channel]) {
    // 已被本模块占用：直接丢弃应用自己的注册，避免 "second handler" 报错
    if (already && already.has && already.has(channel)) return;
    return realHandle(channel, async (evt, ...args) => handlers[channel](...args));
  }
  return realHandle(channel, listener);
};

// 已经注册过的（若有）也一并覆盖
const map = ipcMain._invokeHandlers;
if (map && map.set) {
  for (const [ch, fn] of Object.entries(handlers)) {
    if (OURS.has(ch)) map.set(ch, async () => fn());
  }
}

// 定时广播 status
function broadcast() {
  let snap; try { snap = macdata.snapshot(); } catch (e) { return; }
  for (const w of BrowserWindow.getAllWindows()) {
    try { if (!w.isDestroyed() && w.webContents && !w.webContents.isDestroyed()) w.webContents.send('sysinfoStatus:onSysInfoStatusChanged', snap); } catch (e) {}
  }
}
setTimeout(broadcast, 2000);
setInterval(broadcast, 2000);

module.exports = { detailsAll };
console.log('[ipc-preload] installed, channels=' + OURS.size);

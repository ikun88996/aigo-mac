// node-hwinfo 的 macOS 替身。
//
// 原模块是 Windows 原生 addon（hwinfoAddon.node，PE），负责读 HWiNFO 共享内存里的
// 主板/CPU/GPU/传感器数据。macOS 上没有 HWiNFO，也没有对应 addon。
//
// 这里只保证模块形状正确（主进程字节码启动时会 require 它并读属性），
// 真正给 UI 供数的是 ipc-preload.js —— 它在字节码之前接管了全部 sysinfo 通道，
// 所以本模块返回的结构实际不会被渲染层直接消费。
//
// 保留 details() / status() 的真实形状，是为了让字节码里的解析逻辑不抛错。
const os = require('os');

let inited = false;
let handlers = {};

function init(flag) { inited = true; return true; }
function isInited() { return inited; }
function deInit() { inited = false; }
function setLogHandler(fn) { handlers.log = fn; }
function setStatusFilter() {}
function setMaxSensorTimeout() {}

// details: { Property: [{Label, Value, Unit}], SubNodes: { <分类>: { NodeName, Property, SubNode } } }
function details() {
  const cpus = os.cpus();
  const item = (Label, Value) => ({ Label: String(Label), Value: String(Value), Unit: '' });
  const node = (name, props, subs) => {
    const o = {};
    if (name) o.NodeName = name;
    o.Property = props || [];
    if (subs) o.SubNode = subs;
    return o;
  };
  return Object.assign(node(undefined, [
    item('Computer Name', os.hostname()),
    item('Computer Brand Name', 'Mac'),
    item('Operating System', 'macOS ' + os.release()),
  ]), {
    SubNodes: {
      CPU: node('CPU', [
        item('Processor Name', cpus[0] && cpus[0].model),
        item('Number Of Processor Cores', cpus.length),
        item('Number Of Logical Processors', cpus.length),
      ]),
      MOBO: node('MOBO', [item('Motherboard Chipset', ''), item('Motherboard Model', '')]),
      MEMORY: node('MEMORY', [item('Total Memory Size', Math.round(os.totalmem() / 1048576))]),
      VIDEO: node('VIDEO', [], []),
      MONITOR: node('MONITOR', [], []),
      DRIVES: node('DRIVES', [], []),
      SOUND: node('SOUND', [], []),
      NETWORK: node('NETWORK', [], []),
    },
  });
}

// status: 扁平传感器数组 [{Name, Value, Unit}]（原实现按 HWINFO 传感器名组织）
function status() { return []; }

module.exports = { init, isInited, deInit, details, status, setLogHandler, setStatusFilter, setMaxSensorTimeout };

// 兼容可能的默认导出调用形态
module.exports.default = module.exports;

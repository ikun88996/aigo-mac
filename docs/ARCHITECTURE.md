# 架构

## 加载顺序

Windows 原版的入口是 `out/main/index.js`（一行 `require` 字节码）。macOS 版把它换成 `run.js`，按固定顺序加载：

```
patch-log.js              捕获 console / 异常，把日志落到 /tmp/aigo_main_trace.log
   ↓
safe-timers.js            包装 setTimeout/setInterval，吞掉 Windows 专有定时器的异常
   ↓
shim-loader.js            覆写 Module._resolveFilename
   ↓
ipc-preload.js            接管 29 个 sysinfo IPC 通道（必须在字节码之前）
   ↓
ffmpeg-mac.js             把 fluent-ffmpeg 指向包内 ffmpeg 二进制
   ↓
out/main/index.js         加载 bytecode-loader.js + index.jsc
```

**顺序不可调换**：

- `ipc-preload` 必须在字节码之前，否则 `ipcMain.handle` 已被 Windows 实现占用，重复注册抛 `Attempted to register a second handler`。
- `shim-loader` 必须在任何 `require` 原生模块之前，否则解析已缓存。
- `safe-timers` 必须在字节码之前，否则 Windows 定时器已经注册。

## 三层替换策略

### 第一层：纯 JS 重定向（`shim-loader.js`）

`Module._resolveFilename` 拦截请求，把包名映射到 `src/shims/` 下的等价实现。只对 `parent.filename` 匹配 `out/main` 的请求生效，避免污染依赖树内部。

| 原模块 | 替身 | 原模块职责 |
|---|---|---|
| `node-hwinfo` | `node-hwinfo.js` | 读 HWiNFO 共享内存 |
| `diskusage` | `diskusage.js` | 磁盘容量 |
| `@paymoapp/electron-shutdown-handler` | `electron-shutdown-handler.js` | 拦截关机事件 |
| `node-buffer-direction` | `node-buffer-direction.js` | 零拷贝取内存 |

`node-hid` **不在**这个列表里 —— 真机可得时用真模块，不伪造。

### 第二层：原地补丁（`ffi-patch.js`）

`@jellybrick/ffi-napi` 的 `Library` 被整体替换：Windows DLL 的调用走记录型桩，其余走真实现。
必须原地改而不是包装，因为 `Object.create` 会丢 `FFI_TYPES` 这些静态定义。

### 第三层：通道接管（`ipc-preload.js`）

这是让数据真正对的那一层。29 个通道：

- `sysinfoStatus:*`（7 个）—— 实时状态
- `sysinfoSpec:*`（12 个）—— 规格摘要
- `sysInfoDetails:*`（9 个）—— 硬件详情

做法是重写 `ipcMain.handle`：命中集合的通道注册自己的实现并丢弃应用的注册。同时遍历 `ipcMain._invokeHandlers`（**Map，不是对象**）覆盖已注册项。

之后每 2 秒 `webContents.send('sysinfoStatus:onSysInfoStatusChanged', snapshot())` 主动推给渲染层 —— 因为原版是渲染层主动 `invoke`，而 Windows 聚合器的输出恒为 0，绕不过去就直接推。

## 数据来源

`macdata.js` 全部走系统命令，无原生依赖：

| 指标 | 来源 |
|---|---|
| CPU 负载 | `os.cpus()` 两次采样的 idle/total 差分（回退 `loadavg`） |
| CPU 频率 | `sysctl -n hw.cpufrequency` |
| CPU 名称 | `sysctl -n machdep.cpu.brand_string` |
| 内存 | `vm_stat`（active + wired + compressor）× page size |
| 磁盘 | `df -k /` |
| 网络 | `netstat -ib` 的 en0 累计字节差分 |
| GPU 占用 | `ioreg -r -c IOAccelerator -d 1` 的 `Device Utilization %` |
| GPU 名称 | `system_profiler SPDisplaysDataType` 的 `Chipset Model` |
| 硬盘型号/序列号 | `system_profiler SPNVMeDataType` |
| 显示器分辨率 | `system_profiler SPDisplaysDataType` 的 `Resolution` |
| MAC | `ifconfig en0` |

温度三项在本机无源，`estTemp(load, base) = round(base + load × 0.35)`。

## 渲染层契约

从 `out/renderer/assets/` 的组件源码读出来的（不是猜的）：

```js
// 状态概览
f.value.usage = Math.min(100, Math.floor(t.cpu.load));
f.value.temp  = Math.floor(t.cpu.temperature);
f.value.hz    = Math.floor(t.cpu.speedAverage).toString();
v.value.fan   = Math.floor(t.gpu.fan).toString();
u.value.use   = k(t.memory.used);
// 风扇取最大值的两类
const pumps = t.fans.filter(a => a.type === 'Pump');
const fans  = t.fans.filter(a => a.type === 'Fan');
```

进度环上限：温度 100（°F 时 212）、频率 5000、CPU 风扇 4000、GPU 频率 3000、GPU 风扇 3000。超出会被截到 100%。

硬件信息页有个反直觉的约定：行文案来自 `SystemSpecification.<分类>Item<行号>`，按 `Object.keys` 顺序、从 1 起、跳过 `title`。
**所以返回对象里键的排列顺序决定界面显示的文字，键名只用来取值。**
这也是 `ipc-preload.js` 里那些 `grp(title, kv)` 调用为什么键顺序看起来"没意义"——它们其实是标签锚点。

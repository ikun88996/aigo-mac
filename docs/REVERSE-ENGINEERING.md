# 逆向路径复盘

目标：官方只给 Windows 客户端（`AIGO_1.5.8.exe`，235 MB，NSIS-3 Unicode 自解压），要在 macOS 上驱动同一套硬件。

下面按实际顺序记录每一步用了什么、得到什么、哪条路是死胡同。

## 一、解包

```bash
7zz l AIGO_1.5.8.exe          # 29 个条目
7zz x AIGO_1.5.8.exe -oextract/nsis
7zz x 'extract/nsis/$PLUGINSDIR/app-64.7z' -oextract/app   # 172 条目，625 MB
```

`app-64.7z` 里就是整个 Electron 应用：`AIGO.exe`、`resources/app.asar`、`resources/static`、`lib/`、`bin/`。

`7-Zip` 官方 `.tar.xz` 直链给的是 arm64 二进制，在 Intel Mac 上跑会 `Bad CPU type in executable`，必须取 `7z2606-mac-x64.tar.xz`。

## 二、拆 asar

`app.asar` 头部格式：

```
offset 0  : uint32 = 4
offset 4  : uint32 = header pickle 长度
offset 8  : uint32 = source hash（header 起始）
offset 12 : uint32 = JSON 实际长度
data_start = 8 + (offset 4 的值)
```

按 JSON 里的 `{files: {name: {offset, size, unpacked}}}` 切片即可。`unpacked: true` 的条目在 `app.asar.unpacked/` 里。

## 三、发现主进程是字节码

`out/main/index.js` 只有一行：

```js
require("./bytecode-loader.js"); require("./index.jsc");
```

`bytecode-loader.js` 干的事：

1. `v8.setFlagsFromString("--no-lazy")`、`--no-flush-bytecode`
2. 注册 `Module._extensions[".jsc"]`
3. 把当前 V8 生成的空脚本 cachedData 的 12..16 字节（flag hash）覆盖到目标 bytecode 上 —— 绕过 flag hash 校验
4. 读目标 bytecode 的 8..12 字节拿到 source 长度，构造一段 `"\u200b" * length` 的 dummy source
5. `new vm.Script(dummyCode, { cachedData: bytecodeBuffer })`
6. `cachedDataRejected` 为真就抛 `Invalid or incompatible cached data`

**结论**：这是 V8 的 code cache，不是加密。它和编译时的 V8 版本强绑定，所以必须拿到完全同版本的 Electron。

## 四、定版本

`AIGO.exe` 里的 PE 资源与字符串：

```
Electron\025.9.7\0prod\0ver\0node
Chrome/114.0.5735.289 Electron/25.9.7
```

下载 `electron-v25.9.7-darwin-x64.zip`，跑 `--version` 得 `v18.15.0`（Node 18.15.0），与 Windows 版一致。

**验证**：把 `index.jsc` 放进 macOS 的 Electron 里 require，栈显示
`at Module._extensions..jsc (out/main/bytecode-loader.js:71:26)` 之后正常执行 —— 跨平台直接可用。

这是整个移植的可行性基石：不需要反编译，不需要重写主进程。

## 五、从字节码里挖协议

`.jsc` 无法用 `strings` 直接读（V8 序列化把字符串打散，`strings` 出来的全是 base64 图片噪声）。
有效做法：**用 `vm` 加载后直接遍历常量池不可行，改用 `--remote-debugging-port` 挂 CDP，在主进程里 `Runtime.evaluate` 反射**；或者更省事——**从 asar 里的 `node_modules` 与 `package.json` 逆推模块清单，再从运行日志反推协议**。

真正高效的三条：

1. **运行日志**：`patch-log.js` 把 `console.*` 落盘，应用自己就打印 `[setImg] 0137 | Q: 85 | S: 45.3KB`、`[realTimeTransportFile] ... S: 102.5KB`、`handleDeviceInfo. device properties: {...}`。
2. **IPC 报文直读**：把设备当串口/HID 直接发字节，看回什么。
3. **CDP 注入**：`BrowserWindow.getAllWindows()[0].webContents.send(...)` 验证渲染层契约。

## 六、协议还原（最关键的一步）

设备能被 `node-hid` 枚举，但握手一直失败，报 `Protocol version not match`。

试错记录：

| 写法 | 结果 | 原因 |
|---|---|---|
| 响应写 `POST conn 1 200` | 版本不匹配 | 解析器 `parseInt("POST")` = NaN |
| 响应写 `1 200` | ✅ | 首行是 `<echoed-version> <statusCode>` |
| 长度字段按 `payload + 3` | frame length invalid | 实际是 `payload + 5` |
| 校验和按 sum 取低字节但不含长度 | frame invalid | 必须 `(len_hi + len_lo + Σpayload) & 0xFF` |

校验和的实证方法：抓一条真实包，把 payload 逐字节求和，反解出算法，再用另一条包验证。

```
payload = "POST conn 1\r\nSeqNumber=0\r\nDate=1796055666004\r\n\r\n"   (48 字节)
len     = 0x0035  (48 + 5)
Σpayload= 0x22
checksum= (0x00 + 0x35 + 0x22) & 0xFF = 0x57   ← 与抓包一致
```

## 七、死胡同记录

**伪造 HID 设备**：在 JS 层 shim `node-hid`，让 `devices()` 返回假条目、`new HID()` 返回桩对象。
应用枚举到 33 次但从不打开。原因：应用匹配的 VID 不是 INF 里的 `0x33C3`，而是运行时枚举出来的 `0x1D6B`。
**教训：真机可得时不要伪造。**

**patch `node-hid` 原型抓包**：给 `HID.prototype.write` 打点，SEND 计数始终为 0（应用走别的调用路径）；而挂 `data` 监听会抢走应用的读循环，导致 `could not read from HID device` + `Error scanning devices`。
**教训：取证保持被动，用应用自己的日志。**

**在 `Debugger` 里给 `.jsc` 下断点**：`Debugger.getScriptList` 返回 0 个脚本 —— `vm.Script` + cachedData 编译的产物不进脚本表。
替代方案：`Runtime.evaluate` + `process.mainModule.require('module')._cache` 拿模块图。

**喂 Windows 的 hwinfo 聚合器**：试过 HWINFO 全名（`CPU [#0]: Intel Core i7-9700K: Total CPU Utility`）、扁平短名、55 种变体轰炸，聚合器始终返回全 0。
Proxy 探针发现它把 `status()` 的返回值直接 `JSON.stringify` 就丢了。
**教训：与其猜它的匹配规则，不如在 IPC 层直接接管。**

## 八、移植期的结构性发现

**资源基准目录是 `Contents/MacOS/`**。Electron 的 `process.execPath` 在这里，托盘图标 `tray_32.ico` 的相对路径基准就是它，不是 `Contents/Resources/`。

**`nativeImage` 不认某些 PNG**。同一张 1878 字节的 PNG，`createFromPath` 返回 `isEmpty() === true`；用 `sips -s format png` 重编码成 2081 字节后正常。不是路径问题，是编码问题。

**两份 `static` 内容不同**：`app-64.7z` 里的只有 PNG（90 个），NSIS 单独安装的那份全是 MP4（17 个）。少拷一份就是"主题渲染出来了但没画面"。

**`ipcMain._invokeHandlers` 是 Map**，不是普通对象。`for...of` 直接迭代会抛 `handlers is not iterable`，把整个 `run.js` 打断。

**硬件信息页的行文案按位置取**：`SystemSpecification.<分类>Item<行号>`，行号从 1 起、按 `Object.keys` 顺序、跳过 `title`。所以返回对象的**键顺序**决定界面文字，键名只用来取值。

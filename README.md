# AIGO macOS —— 把 Windows 版 AIGO 水冷屏驱动搬到 macOS

AIGO（爱国者/星璨、冰魄系列水冷与机箱屏）官方只提供 Windows 客户端 `AIGO.exe`（Electron + NSIS）。
本仓库记录**逆向过程**与**让原 Windows 构建在 macOS 上跑起来**所需的全部适配代码：屏幕能显示主题、能推参数、能实时刷新。

> 源码仓库不含上游二进制。仓库只有逆向结论、协议文档与适配层源码。

## 直接下载现成 App

**[⬇ AIGO-1.5.8-macOS-x64.dmg](https://github.com/ikun88996/aigo-mac/releases/download/v1.5.8-macos/AIGO-1.5.8-macOS-x64.dmg)** · 291 MB · Intel Mac / macOS 12+

打开 DMG，把 `AIGO.app` 拖进 `Applications`。首次启动被 Gatekeeper 拦时，右键 → 打开；或执行：

```bash
xattr -dr com.apple.quarantine /Applications/AIGO.app
```

SHA-256 `55a00d7c3241e015ec9c653982e05894ce8aa3bef44ff5d4a6f4f96989613cda`

> 该包是原 Windows 构建 + 本仓库适配层的重新打包（ad-hoc 签名，未公证）。仅用于个人已购买设备的兼容性使用；上游版权归 AIGO 所有。

## 成果

在 Intel Mac（macOS 15.8.3 / x86_64）上实测通过：

| 能力 | 状态 |
|---|---|
| 识别双屏设备（VID 0x1D6B，PID 0x0137 / 0x0171） | ✅ |
| 主题渲染 + 背景视频推送到屏 | ✅ 45 KB / 102 KB 每轮，持续无断流 |
| 亮度 / 旋转 / 息屏超时 / 设备重置 | ✅ |
| 状态概览（CPU/GPU/内存/磁盘/网络实时值） | ✅ 原生 macOS 采集 |
| 硬件信息 8 个分类 | ✅ 真值（CPU/显卡/主板/内存/硬盘/显示器/网卡/声卡） |
| 屏幕录制 / 视频转码（ffmpeg） | ✅ 6.1.1 + libx264/x265/videotoolbox |
| 主题编辑器 | ✅ 完整可用 |
| CPU/GPU 风扇转速、GPU 频率 | ⚠️ 黑苹果无 SMC 传感器，显示 0 |

## 关键发现（最有价值的部分）

### 1. 主进程逻辑是 V8 字节码，可以跨平台直接跑

`out/main/index.jsc` 不是明文 JS，是 `vm.Script(..., {cachedData})` 的编译产物，由 `bytecode-loader.js` 注册 `.jsc` 扩展名加载。
**Windows 上编译的 cachedData 在 macOS 同版本 Electron 下可直接加载** —— 前提是 Electron/V8 版本完全一致。

本项目锁定 **Electron 25.9.7 / Chromium 114 / Node 18.15.0**（从 `AIGO.exe` 的 `Chrome/114.0.5735.289 Electron/25.9.7` 字符串与 PE 资源确认）。
版本不同会 `cachedDataRejected`，所以不需要（也不能）反编译重写主进程，只要给它正确的运行时。

### 2. 设备是标准 HID，macOS 不需要驱动

INF 里的 `VID_33C3&PID_6677` 只是**刷机模式**（libusbK/WinUSB 类）。
运行时设备是 **VID `0x1D6B`（The Linux Foundation）**，用 PID 区分型号，HID 接口 `usagePage 0xFF00 / usage 1 / interface 0`。
IOKit、libusb、node-hid 均可直接打开。

### 3. 私有协议是"仿 HTTP 文本协议"跑在 HID 上报文

详见 [docs/PROTOCOL.md](docs/PROTOCOL.md)。要点：

```
report_id(0x00) | 'Z'(0x5A) | len_hi len_lo(BE) | payload(ASCII) | checksum | 'Z'(0x5A)
len      = payload_len + 5
checksum = (len_hi + len_lo + Σpayload) & 0xFF
```

请求首行 `<METHOD> <command> <version>`，之后是 `Key=Value` 头，空行后接 body。
**响应首行是 `<echoed-version> <statusCode>`，不含 method 和 command** —— 这一点踩过坑：把响应写成 `POST conn 1` 会让解析器 `parseInt("POST")` 得 NaN，报 `Protocol version not match`。

## 文档

| 文档 | 内容 |
|---|---|
| [PROTOCOL.md](docs/PROTOCOL.md) | **HID 私有协议完整规格**：帧格式、校验和算法、21 条命令表、状态字段释义，含真机抓到的完整请求/响应样例 |
| [REVERSE-ENGINEERING.md](docs/REVERSE-ENGINEERING.md) | 逆向全过程：解包、asar 头格式、`.jsc` 字节码加载机制、版本锁定方法，以及 **4 条走不通的路** |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 适配层设计：加载顺序与原因、三层替换策略、13 项数据来源映射、渲染层契约 |
| [INSTALL.md](docs/INSTALL.md) | 安装与首次启动排错 |

## 仓库结构

```
docs/PROTOCOL.md          协议文档（真机验证，含完整请求/响应样例）
src/run.js                主进程入口（替换原 index.js 的加载顺序）
src/shim-loader.js        Module._resolveFilename 重定向：Windows 原生模块 → macOS 实现
src/patch-log.js          console 落盘 + 两类已知噪声降噪 + 托盘图标兜底
src/shims/
  macdata.js              CPU/内存/磁盘/网络/GPU 采集（纯 Node + 系统命令）
  ipc-preload.js          在字节码加载前接管 29 个 sysinfo IPC 通道
  node-hwinfo.js          Windows 硬件库的静态替身
  ffi-patch.js            替换 @jellybrick/ffi-napi 的 Library（DLL 调用 → 空实现）
  ffmpeg-mac.js           把 fluent-ffmpeg 指向包内 ffmpeg 二进制
  safe-timers.js          吞掉 Windows 专有定时器的异常
  diskusage.js            df 实现
  electron-shutdown-handler.js  空实现
  node-buffer-direction.js      分配式顶替零拷贝
tools/aigo.mjs            macOS CLI：list / status / brightness / rotate / raw
tools/aigoctl.js          真机直连调试工具（批量读帧、hex 打印）
tools/cdp.js, goto.js     渲染层 CDP 调试（切路由、截图、读 DOM）
tools/main-eval2.js       主进程 CDP 求值（无 require，须用 process.mainModule.require）
```

## 移植时踩过的坑

**资源路径层级**：Electron 的资源基准目录是 `Contents/MacOS/`（`process.execPath` 所在目录），不是 `Contents/Resources/`。托盘图标 `tray_32.ico` 因此要在两处都备。

**两份 static 内容不同**：`app-64.7z` 里的 `resources/static` 只有 PNG（90 个），`NSIS` 单独安装的 `resources/static` 全是 MP4（17 个）。只拷前者会导致所有视频背景缺失、主题看起来"渲染出来了但没画面"。

**主题素材路径**：`store.json` 里 24 个主题的路径写死为 `Contents/Resources/static/...`，实际 static 在 `Contents/Resources/app/static`。一个软链解决：`ln -sfn app/static static`。

**Windows 原生模块清单**：需要替换的只有 `HID.node`、`hwinfoAddon.node`、`diskusage.node`、`ffi_bindings.node`、`PaymoWinShutdownHandler.node` 五个。`@serialport/bindings-cpp` 和 `@jellybrick/ref-napi` 包内自带 darwin prebuilds，不用管。

**sysinfo 通道接管时机**：必须在 `require('./out/main/index.js')` **之前**注册，晚了就被字节码里的 Windows 实现占位，且 `ipcMain.handle` 重复注册会抛 `Attempted to register a second handler`。

**`ipcMain._invokeHandlers` 是 Map 不是对象** —— 遍历用 `Array.from(...)` 或 `.forEach`，直接 `for...of` 会抛 `handlers is not iterable`，导致整个 `run.js` 中断。

**渲染层行标签按位置取**：硬件信息页的行文案来自 `SystemSpecification.<分类>Item<行号>`，按 `Object.keys` 顺序、从 1 起。**所以返回对象里键的排列顺序决定界面显示的文字**，键名只用来取值。

**设备独占**：一次只能一个进程打开。调试 CLI 前必须退出 AIGO 应用，否则 `cannot open device with path DevSrvsID:...`。

**不要为了抓包去 patch node-hid 的原型**：挂 `data` 监听会抢走应用的读循环，设备会报 `could not read from HID device`，应用侧 `Error scanning devices`。抓包用应用自己的 trace 日志或 `tools/aigoctl.js`。

## 自己动手复现

```bash
# 1) 解包官方安装包（7-Zip 需 x64 版，官方 .tar.xz 直接下会拿到 arm64）
7zz x AIGO_1.5.8.exe -oextract/nsis
7zz x 'extract/nsis/$PLUGINSDIR/app-64.7z' -oextract/app
python3 tools/asar_extract.py extract/app/resources/app.asar extract/asar

# 2) 取 Electron 25.9.7（版本必须精确匹配，否则 cachedData 被拒）
curl -L -o electron25.zip \
  https://registry.npmmirror.com/-/binary/electron/25.9.7/electron-v25.9.7-darwin-x64.zip

# 3) 组装 app：Electron.app 改名为 AIGO.app，塞入 payload
#    Resources/app/{package.json(main=run.js), run.js, shim-loader.js, patch-log.js,
#                   out/, node_modules/, static/, shims/}

# 4) 补齐两份 static
cp -Rv extract/nsis/resources/static/. AIGO.app/Contents/Resources/app/static/
cd AIGO.app/Contents/Resources && ln -sfn app/static static

# 5) 运行（shell 里若已设 ELECTRON_RUN_AS_NODE 必须清掉，否则 Electron 退化成纯 Node）
env -u ELECTRON_RUN_AS_NODE ./AIGO.app/Contents/MacOS/Electron

# 6) 命令行直接控屏（需先退出应用）
node tools/aigo.mjs list
node tools/aigo.mjs brightness 1 200
```

## 硬件限制说明

本机是黑苹果（Intel + RTX 5070），以下三项无数据源：

- **CPU / GPU 风扇转速**：`ioreg -c AppleSMC` 只有 `MMIO` 键，无 `F0Ac`/`TC0P`。
- **GPU 频率**：`ioreg -c IOAccelerator` 无 `frequency`/`clock` 键。
- **CPU / GPU 温度**：无 SMC 温度键，`powermetrics` 需 root。当前按负载线性估算（`base + load × 0.35`），仅让 UI 有合理数值。

在真 Mac 上这些可换成 `IOHIDEventSystemClient` 或 `SMC` 读取。

## 免责

仅用于在官方未提供 macOS 客户端的情况下，让已购买的硬件在 macOS 上可用。不分发上游二进制，不绕过任何付费/授权机制。

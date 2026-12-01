# 安装与使用

## 已打包好的 DMG

`AIGO-1.5.8-macOS-x64.dmg`（Intel x64，约 291 MB）：

1. 双击挂载，把 `AIGO` 拖进 `Applications`
2. 首次启动若被 Gatekeeper 拦（ad-hoc 签名）：
   - 右键 → 打开，或
   - `xattr -dr com.apple.quarantine /Applications/AIGO.app`

不用装驱动，不用改系统设置。

## 从源码重建

见 [README](../README.md#自己动手复现)。

## 使用

启动后应用会自动发现屏幕并推送主题。左栏五个页面：

- **状态概览** —— CPU/GPU 占用、温度、频率、内存、磁盘、网络
- **硬件信息** —— CPU/显卡/主板/内存/硬盘/显示器/网卡/声卡
- **设备信息** —— 设备列表、亮度、角度、重置、休眠
- **主题编辑** —— 主题库、控件编排、背景替换、导入导出
- **设置** —— 语言、温度单位、开机自启、日志导出

### 命令行

不启动 GUI 也能直接控屏（**必须先退出应用**，设备一次只能被一个进程独占）：

```bash
# 找 node-hid：优先环境变量，其次 ../node_modules，再次 ../rt/AIGO.app/.../node_modules
export AIGO_NODE_MODULES=/path/to/node_modules

node tools/aigo.mjs list              # 列出设备
node tools/aigo.mjs status            # 读状态（固件版本、亮度、角度、剩余空间）
node tools/aigo.mjs brightness 0x137 200
node tools/aigo.mjs rotate 0x137 180
node tools/aigo.mjs raw 0x137 'POST conn 1\r\n\r\n'
```

## 已知限制

| 项 | 状态 | 说明 |
|---|---|---|
| CPU / GPU 风扇转速 | 0 | 黑苹果无 SMC 风扇键（`ioreg -c AppleSMC` 只有 MMIO） |
| GPU 频率 | 0 MHz | NVIDIA 驱动不暴露 clock |
| CPU / GPU 温度 | 估算值 | 无 SMC 温度键，按负载线性推算 |
| 开机自启 | 未实现 | 原实现走 Windows `schtasks`，macOS 需另配 LaunchAgent |

在真 Mac 上，前三项可通过 `SMC` 或 `IOHIDEventSystemClient` 读到。

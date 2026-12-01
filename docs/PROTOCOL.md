# AIGO 水冷屏 HID 协议（真机验证版）

来源：AIGO_1.5.8.exe 的 Electron 主进程 V8 字节码 + 两块真机（0x1D6B:0x0137 / 0x1D6B:0x0171）实测。

## 一、设备身份

运行时 **VID = 0x1D6B（The Linux Foundation）**，用 PID 区分型号；刷机模式才是 0x33C3:0x6677（libusbK/WinUSB 类）。

| PID | 型号 | 分辨率 | OS | 比例 | 旋转 |
|---|---|---|---|---|---|
| 0x0103 | C03P02S1099 | 462×1920 | Linux | 77:320 | 270° |
| 0x0113 | C03P04S0600 | 720×1480 | Linux | 18:37 | 270° |
| 0x011D | C03P05S0273 | 320×320 | Linux | 1:1 | 0° |
| 0x0120 | C03P06S0340 | 480×480 | Linux | 1:1 | 0° |
| 0x0136 | C03P07S0599 | 480×960 | RTOS | 1:2 | 270° |
| 0x0137 | C03P08S0400 | 480×480 | RTOS | 1:1 | 0° |
| 0x0138 | C03P09S0273 | 320×320 | RTOS | 1:1 | 0° |
| 0x0139 | C03P0AS0340 | 480×480 | RTOS | 1:1 | 0° |
| 0x0171 | C03P0ES1099 | 462×1920 | Linux | 77:320 | 270° |
| 0x0172 | C03P0FS0600 | 720×1480 | RTOS | 18:37 | 270° |
| 0x0104 | C05P01S0210 | 480×480 | Linux | 1:1 | 180° |

HID 接口：usagePage 0xFF00、usage 1、interface 0。

## 二、帧格式

```
report_id(0x00) | 'Z'(0x5A) | len_hi len_lo (BE) | payload (ASCII) | checksum | 'Z'(0x5A)
```

- `len = payload_len + 5`（含 len 自身 2 字节 + checksum 1 + 尾 'Z' 1 + 头 'Z' 1 的重叠计数，实测按 `payload+5` 计算）。
- `checksum = (len_hi + len_lo + Σpayload) & 0xFF`
- 读方向：设备回包首字节常为 `0x5A`（report_id 被吃掉），后续结构相同。

## 三、请求报文

首行：`<METHOD> <command> <version>`

- METHOD：`GET` / `POST` / `STATE` / `DELETE`
- version：`1`（实测设备接受）

头部（`Key=Value`，`\r\n` 分隔，空行后是 body）：

| 字段 | 说明 |
|---|---|
| SeqNumber | 请求序号，设备回显为 AckNumber |
| AckNumber | 应答序号 |
| ContentLength | body 字节数 |
| ContentType | text/json/xml/png/jpg/gif/mp4/avi/pdf |
| FileName | 传文件时的名称 |
| FileBlockId | 分块序号 |
| FileSize | 文件总长 |
| ContentRange | 分块区间 |
| Counter | 计数 |
| Option | 附加选项 |

## 四、响应报文（真机实测）

```
1 200\r\nAckNumber=1\r\nContentType=json\r\nContentLength=450\r\n\r\n{...json...}
```

首行是 **`<echoed-version> <statusCode>`**，不含 method 和 command。状态码与 HTTP 同义（Info/Success/Redirect/ClientError/ServerError）。

错误响应示例：`100 400\r\nAckNumber=1\r\n\r\n`（参数位置不对时）。

## 五、命令表

`conn` `waterBlockScreen` `waterBlockScreenId` `brightness` `rotate` `recovery` `sysinfoDisplay` `displayInSleep` `fanLCDSet` `mediaDelete` `config` `power` `timeout` `realtimeDisplay` `mode` `snSet` `reboot`，未知命令回落 `unknown cmd:`。

### 已实测可用

**conn** —— 查询设备状态
```
POST conn 1\r\n\r\n
→ 1 200\r\nAckNumber=1\r\nContentType=json\r\nContentLength=450\r\n\r\n
{
  "OS":"RTOS","project":"C03P08S0400",
  "version":{"app":"V1.0.7","firmware":"V1.0.7","sdk":"V1.3.2","hardware":"V1.0"},
  "space":696,"brightness":255,"degree":180,"sn":"BYZL##############34B23",
  "osdState":0,"mode":0,"logo":0,"timeout":60,"bootFinish":1,"background":[],
  "displayInSleep":0,"presetThemeId":0,"sleepClockId":0,"realtimeDisplay":1,
  "softwareRotate":0,"calculateDegree":0,"resumeShowLogo":0,
  "realtimeBufSize":524288,"blockMaxSize":1024,"auth":false
}
```

**brightness** —— 设置亮度（0–255，body 必须带 ContentType/ContentLength）
```
POST brightness 1\r\nContentType=json\r\nContentLength=19\r\n\r\n{"brightness":200}
→ 1 200
```
注意：直接写 `POST brightness 100` 会被当作 version 解析失败，回 `100 400`。

## 六、设备状态字段

| 字段 | 含义 |
|---|---|
| OS | RTOS / Linux（决定文件系统与传输实现） |
| project | 型号代码（对应 PID 表） |
| version.app / firmware / sdk / hardware | 版本信息 |
| space | 剩余空间（KB） |
| brightness | 亮度 0–255（0 = 黑屏） |
| degree | 屏幕旋转角度 |
| sn | 序列号（应用内会被改写成 VID1D6B_PID0137 形式做键） |
| osdState / mode / logo | OSD 状态、主题模式、开机 logo |
| timeout | 息屏超时（秒） |
| bootFinish | 启动完成标志 |
| background | 背景图列表 |
| displayInSleep | 睡眠时是否显示 |
| presetThemeId / sleepClockId | 预设主题、睡眠表盘 |
| realtimeDisplay | 实时显示开关 |
| softwareRotate / calculateDegree | 软件旋转、计算角度 |
| realtimeBufSize | 实时传输缓冲（524288） |
| blockMaxSize | 分块上限（1024） |
| auth | 鉴权标志 |

## 七、macOS 实现要点

- 无需驱动：设备是标准 HID（usagePage 0xFF00），IOKit / libusb / node-hid 均可直接打开。
- node-hid 的 `getDeviceInfo()` 是自带的，不是定制 fork。
- 设备一次只能被一个进程独占：必须先退出 AIGO 应用，才能用 CLI 工具操作。
- 关闭应用后设备亮度保留，屏幕不会自动灭。

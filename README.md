# 智慧农业园区管理与助农仓系统

本工作区包含 Android 助农仓 App、Web 三维园区大屏、Node.js 业务后端、Python AI 服务、HarmonyOS 工程、STM32 串口桥接、YOLO 训练资料和项目文档。

```text
Android App / Web 大屏 / HarmonyOS
                │ HTTP
                ▼
Node.js 业务后端（8787）── SQLite
                │
                ├── DeepSeek 联网文字问答
                └── Python AI 服务（8790）── YOLO + RAG 知识库

STM32 ── USB 串口 ── hardware-bridge ── Node.js 后端
```

## 1. 项目内容

- `code/android-agri`：Kotlin、Jetpack Compose Android App，可生成 APK。
- `code/smart-agriculture-3d-dashboard`：React、Three.js、ECharts Web 园区大屏，同时保留 HarmonyOS 大屏工程骨架。
- `code/infront/backend`：Node.js 后端，包含登录、权限、SQLite、DeepSeek 转发和 AI 服务转发。
- `code/infront`：ArkTS HarmonyOS 移动端工程。
- `code/ai-service`：FastAPI、YOLO 病害识别、RAG 检索和诊断编排。
- `code/hardware-bridge`：STM32 与后端之间的 USB 串口桥接。
- `datasets`、`runs`：YOLO 数据集、训练日志、曲线和权重记录。
- `outputs/android`：已构建的 Android 调试安装包。
- `outputs/knowledge`：手机端离线知识库、来源目录和备份。
- `文档/提交文档/2026-10-16重写版/正式格式版`：正式交付文档。

## 2. 环境准备

Windows 开发环境建议安装：

- Node.js 22，确认命令：`node --version`、`npm --version`。
- Python 3.11 或 3.12。Python 3.14 可能无法安装当前 PyTorch/YOLO 依赖。
- JDK 17。本机路径为 `D:\Android\openjdk\jdk-17.0.12`。
- Android SDK 35。本机路径为 `D:\Android\android-sdk`。
- Android 真机需开启“开发者选项”和“USB 调试”。
- HarmonyOS 工程需使用 DevEco Studio 与对应 HarmonyOS SDK。

首次运行前，在 PowerShell 中进入项目根目录：

```powershell
Set-Location D:\ict
```

## 3. 代码编译与运行

### 3.1 启动 Node.js 业务后端

App 登录、联网问答、图片诊断和后台管理都依赖此服务。仅测试 App 连接时，先启动后端即可；Python AI 服务可以稍后启动。

Windows 本机调试可直接运行 `D:\ict\scripts\start-backend-local.ps1`；它会检查后端 `.env`，在后台启动服务，并把日志写入 `D:\ict\outputs\logs\services`。换网或重启电脑后，先运行此脚本，再检查电脑当前 IPv4。

```powershell
Set-Location D:\ict\code\infront\backend
npm start
```

看到下面的日志表示服务已监听：

```text
Agri backend listening on http://0.0.0.0:8787
```

另开一个 PowerShell 窗口检查健康接口：

```powershell
Invoke-RestMethod http://127.0.0.1:8787/api/health
```

如需配置 DeepSeek，在启动后端前设置环境变量。密钥只能保存在后端，不能写入 Android、Web 源码或提交到 Git：

```powershell
$env:DEEPSEEK_API_KEY = "填写自己的密钥"
$env:DEEPSEEK_MODEL = "deepseek-flash"
$env:AUTH_SECRET = "填写一段足够长的随机字符串"
npm start
```

不配置 DeepSeek 时，登录、本地知识、园区演示和普通业务接口仍可运行，只有联网文字问答不可用。

### 3.2 启动 Python AI 服务

该服务负责 YOLO 图片识别、RAG 检索和完整图片诊断，默认监听 `8790`。建议使用独立虚拟环境：

```powershell
Set-Location D:\ict\code\ai-service
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python scripts\ingest_kb.py
python -m uvicorn app.main:app --host 127.0.0.1 --port 8790
```

检查服务：

```powershell
Invoke-RestMethod http://127.0.0.1:8790/ai/health
```

接口文档位于 `http://127.0.0.1:8790/docs`。Node 后端默认通过 `http://127.0.0.1:8790` 调用该服务，因此联合运行时先启动 Python AI，再启动 Node 后端。

### 3.3 编译与运行 Web 园区大屏

```powershell
Set-Location D:\ict\code\smart-agriculture-3d-dashboard
npm ci
npm run build
```

编译结果位于 `code/smart-agriculture-3d-dashboard/dist`。

开发运行：

```powershell
npm run dev
```

本机浏览器打开 `http://127.0.0.1:4185`。如果需要同一局域网内的其他设备访问：

```powershell
npm run dev -- --host 0.0.0.0
```

然后使用 `http://电脑当前IPv4:4185` 访问。

### 3.4 编译 Android App

```powershell
Set-Location D:\ict\code\android-agri
$env:JAVA_HOME = 'D:\Android\openjdk\jdk-17.0.12'
$env:ANDROID_HOME = 'D:\Android\android-sdk'
.\gradlew.bat clean :app:testDebugUnitTest :app:assembleDebug --console=plain
```

国内网络下载 Gradle 依赖较慢时使用：

```powershell
.\gradlew.bat -I gradle\local-mirrors.init.gradle :app:assembleDebug --console=plain
```

构建成功后的 APK：

```text
D:\ict\code\android-agri\app\build\outputs\apk\debug\app-debug.apk
```

当前已构建并通过单元测试的安装包（v1.2.3）：

```text
D:\ict\outputs\android\助农仓-安卓版-v1.2.3-debug.apk
```

安装到已开启 USB 调试的真机：

```powershell
adb devices
adb install -r D:\ict\code\android-agri\app\build\outputs\apk\debug\app-debug.apk
```

当前 APK 为调试签名、仅包含 `arm64-v8a`，支持 Android 8.0 及以上 ARM64 手机。正式发布需要配置发布签名并构建 Release 包。

### 3.5 设置真机后端服务地址

手机不能使用 `127.0.0.1`，因为它表示手机自身。手机与电脑必须连接同一个 Wi-Fi 或热点。

在电脑 PowerShell 中查询当前无线网 IPv4：

```powershell
ipconfig
```

找到 `Wireless LAN adapter WLAN` 下的 `IPv4 Address`。在 App 中进入“我的 → 关于与设置 → 后台服务地址”，填写：

```text
http://电脑当前IPv4:8787
```

例如电脑当前 IPv4 为 `192.168.43.32` 时，应填写：

```text
http://192.168.43.32:8787
```

必须使用英文半角字符 `http://` 和 `:`，不能输入中文全角冒号 `：`。保存后点击“连接测试”，成功后退出并重新登录以取得后端令牌。切换 Wi-Fi 或热点后 IPv4 可能变化，需要重新查询和填写。

连接失败时按顺序检查：

1. 后端终端是否仍显示运行状态，没有因错误退出。
2. 电脑能否访问 `http://127.0.0.1:8787/api/health`。
3. 电脑能否访问 `http://当前IPv4:8787/api/health`。
4. 手机和电脑是否处于同一网段，例如都为 `192.168.43.x`。
5. 地址是否误用了中文标点、空格、`https` 或旧 IP。
6. Windows 防火墙是否允许当前局域网访问 TCP 8787；只应放行当前可信局域网，不要直接暴露到公网。

### 3.6 运行 HarmonyOS 工程

Android APK 不依赖 HarmonyOS 工程。需要运行鸿蒙版本时：

1. 打开 DevEco Studio。
2. 选择 `D:\ict\code\infront`。
3. 等待 ohpm 和 hvigor 同步完成。
4. 连接 HarmonyOS 真机或启动模拟器。
5. 选择 `entry` 模块并点击 Run。

园区大屏的 HarmonyOS 骨架位于 `code/smart-agriculture-3d-dashboard`，同样可由 DevEco Studio 打开；Web 版本使用该目录中的 `npm run dev` 和 `npm run build`。

### 3.7 运行 STM32 串口桥接

先启动 Node 后端，然后执行无硬件模拟：

```powershell
Set-Location D:\ict\code\hardware-bridge
python -m pip install pyserial
python bridge.py --dry-run --plot G03 --device stm32_g03_01
```

接入真实 USB-TTL 串口后，将 `COM3` 替换为设备管理器显示的端口：

```powershell
python bridge.py --port COM3 --baud 115200 --plot G03 --device stm32_g03_01
```

## 4. 推荐的联合演示顺序

1. 启动 Python AI 服务 `8790`。
2. 启动 Node.js 后端 `8787`。
3. 启动 Web 大屏 `4185`。
4. 查询电脑当前 IPv4，在 Android App 中保存后端地址并测试连接。
5. 登录 App，演示离线知识、联网问答、拍照识别和园区任务。
6. 需要硬件闭环时启动串口桥接。

仅演示离线知识和园区本地功能时，Android App 可以单独运行；联网问答至少需要 Node 后端和网络，图片增强诊断还需要 Python AI 服务。

## 5. 常用验证命令

```powershell
# Node 后端测试
Set-Location D:\ict\code\infront\backend
npm run test:chat

# Web 测试与生产构建
Set-Location D:\ict\code\smart-agriculture-3d-dashboard
npm test
npm run build

# Android 单元测试与 APK 构建
Set-Location D:\ict\code\android-agri
$env:JAVA_HOME = 'D:\Android\openjdk\jdk-17.0.12'
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug --console=plain

# AI 服务测试
Set-Location D:\ict\code\ai-service
python -m pytest tests
```

## 6. 交付文档与更多说明

- 正式需求文档：`文档/提交文档/2026-10-16重写版/正式格式版/需求文档.docx`
- 正式技术设计文档：`文档/提交文档/2026-10-16重写版/正式格式版/技术设计文档.docx`
- 正式用户操作手册：`文档/提交文档/2026-10-16重写版/正式格式版/助农仓用户操作手册.docx`
- Android 详细说明：`code/android-agri/README.md`
- AI 服务详细说明：`code/ai-service/README.md`
- 后端接口说明：`code/infront/backend/README.md`
- 硬件桥接说明：`code/hardware-bridge/README.md`
- 离线知识库说明：`code/android-agri/docs/knowledge-catalog-v1.2.1.md`

## 7. 安全说明

- DeepSeek API 密钥只配置在后端或 AI 服务的本地环境变量中。
- 不要把真实密钥、账号密码、生产数据库或发布签名提交到 Git。
- 调试账号和调试签名只用于演示，正式部署前必须更换。
- `8787`、`8790` 和 `4185` 默认用于本地或可信局域网联调，公网部署必须增加 HTTPS、稳定身份鉴权、限流、日志脱敏和数据库备份。

## 华为云赛题整改与公网验收（2026-12-09）

赛事部署入口见 [华为云部署说明](code/deploy-huawei/README.md)，浏览器 Demo 位于 `code/deploy-huawei/site`。华为云 Flexus L 已运行 Node.js 后端、宿主机 Caddy、HTTPS 和同机 Redis；公网平台为 <https://123.249.20.89/demo/>，三维大屏为 <https://123.249.20.89/>。

12 月 8 日版本已完成登录、缓存 `miss → hit`、12 个地块查询、真实 AI 问答和官方 `auto-deploy` Skill 部署验收。12 月 9 日又完成“农事与天气”“助农与产销”页面及后端 `farming-ops` 模块，新增天气、动态定价、订单、库存、溯源和助农分账流程，后端测试 19/19 通过。

最新前后端均已完成公网验收：线上 `/demo/`、`production.html`、`supply.html` 和
`farming.js` 返回 HTTP 200；后端基于原镜像重建为
`hejian-backend:20261209`，容器为 `running/healthy`，`/api/farming/overview`、
`live-weather` 和 `pricing` 均返回 HTTP 200。验收记录见
`code/deploy-huawei/evidence/08-Flexus部署验收/2026-12-09_后端重建与公网接口验收.md`。
业务数据库仍为 SQLite，华为云 RDS、团队合照和双真机同步仍待补充。

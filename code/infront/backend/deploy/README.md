# 助农仓问答后端 · 阿里云部署包

当前状态：本机已验证 DeepSeek；尚未创建云计算实例、尚未部署到公网。

## 先创建服务器

推荐轻量应用服务器：Ubuntu 24.04、2 vCPU、2GB 内存、带公网 IP。地域可选北京以靠近现有 OSS；本次仅运行 Node 问答代理，不跑云端 YOLO，不需要 GPU。实际价格和规格以购买页面为准。

OSS 不能运行此后端。上传 ZIP 到 OSS 仅可作为私有文件中转，不能填 OSS 域名作为 App 后端地址。不要上传本机 `.env`、数据库、日志和密钥。

## 服务器就绪后

1. 通过 SSH 或阿里云 Workbench 把部署包上传并解压到服务器，例如 `/opt/agri-backend`。包里没有密钥、账号密码、原数据库和业务上传图片。
2. 安装 Docker Engine 和 Compose 插件（使用 Docker 官方 Ubuntu 安装文档）。
3. 先准备指向服务器公网 IP 的 API 域名。Caddy 配置将自动申请 HTTPS 证书。域名及中国内地部署涉及的备案要求按阿里云实际提示处理；没有域名时先进行服务器本地或 SSH 隧道验证，不把登录口令和 token 通过公网明文 HTTP 发送。
4. 在 `deploy` 下创建 `.env`，只包含 `API_DOMAIN=你的API域名`；不要在这里写 DeepSeek 密钥。
5. 复制 `env.production.example` 为 `.env.production`，在服务器本地填入已轮换的 DeepSeek 密钥、随机 AUTH_SECRET 和独立云端登录账号密码。文件权限设为 `chmod 600 .env .env.production`。
6. 在 `deploy` 目录执行 `docker compose up -d --build`。首次拉取基础镜像需要服务器能访问镜像仓库。
7. 云防火墙仅放行 80/443；SSH 22 仅限你的管理 IP；不开放内部 8787 端口。服务默认自动重启，SQLite 保存在命名卷 `backend-data` 中；备份时保留此卷，不执行 `docker compose down -v`。
8. 检查 `https://你的API域名/api/health` 返回 `ok:true`，再连接 App。

## App 登录对齐

云端启动器会将 admin/manager/farmer/buyer 的已知演示密码替换为随机值，禁止使用公开演示密码访问公网服务，并创建 `.env.production` 中指定的云端账号。

当前 APK 使用本地账号校验：在 App 注册与 CLOUD_LOGIN_USERNAME / CLOUD_LOGIN_PASSWORD **完全一致**的本地账号，设置云端 HTTPS 后端地址，然后退出并重新登录以换取云端令牌。当前后端不开放公共注册，本地注册本身不会在云端创建账号。

本包只含 Node 业务与问答后端，未打包 Python YOLO/RAG 服务或本机历史数据库。Android 端侧识别继续可用；云端图像增强需要单独部署 Python 服务并设置 AI_SERVICE_URL。

限流是单实例内存状态，重启会重置；正式多实例请使用共享计数，并在 DeepSeek 平台配置预算。配置文件应仅保存在服务器，不要通过聊天发送密钥或密码。

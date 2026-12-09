# 禾见农创华为云部署与赛事验收

## 当前实测状态（2026-12-08）

本节记录已经发生的部署结果，后续“12-04 决策”和更早段落中的“待部署”表述属于历史记录。

### 2026-12-09 最新代码状态

- 本地新增“农事与天气”“助农与产销”页面，以及 `farming-ops.mjs` 后端的天气、PHI 安全间隔期、动态定价、库存、采购订单、分仓溯源和助农分账能力。
- 后端测试实际执行 `npm test`，共 19 项全部通过。
- 新页面在本地静态服务中可正常渲染，浏览器测试未发现 JavaScript 运行错误。
- 最新发布包：
  - `flexus-demo-site-20261209.tgz`，SHA-256 `549278E560E23914B524AD8EC5D384D421CD602CAB398833E61C038A1CC3239B`
  - `flexus-backend-src-20261209-v2.tgz`，SHA-256 `63B61977ABD3AEB7810BB56602043178285F72EAA2C011FE72BD90F3513B5CE8`
- 最新前端已于 2026-12-09 发布：公网 `/demo/`、`/demo/production.html`、`/demo/supply.html` 和 `/demo/farming.js` 均返回 HTTP 200，首页包含两个新入口。
- 浏览器实测：首页、农事天气页和助农产销页均可渲染，无 JavaScript 异常；未登录访问业务接口按预期返回 401。
- 后端已通过重建镜像解决只读根文件系统限制：基于原镜像构建
  `hejian-backend:20261209`，复用 `hejian-data` 数据卷、环境配置和
  `hejian-net` 网络启动新容器，状态为 `running/healthy`。
- 公网 `/api/farming/overview`、`/api/farming/live-weather` 和
  `/api/farming/pricing` 均返回 HTTP 200，新增后端运行态已完成验收。
- `scripts/deploy-to-flexus.ps1` 原先错误地查找 Docker Caddy 容器；现已改为直接更新宿主机 `/srv/hejian`，并保留后端容器同步步骤。

- 云主机：华为云 Flexus L，华北-北京四，Ubuntu 24.04 Server 64-bit，2 核 2 GB。实例通过 EIP 对外提供服务；Node.js 后端以 Docker Compose 运行，Caddy 运行在宿主机并提供 HTTPS 与反向代理。
- 公网平台：<https://123.249.20.89/demo/>，返回 HTTP 200。
- 三维大屏：<https://123.249.20.89/>，返回 HTTP 200。
- 网关与证书：Caddy 2；TLS 1.3；证书链验证通过，证书 SAN 与访问 IP 匹配；证书由 Caddy 管理并需保持自动续期。
- 后端：`/api/health` 返回 `ok=true`、`service=agri-warehouse-backend`、`cache=connected`。
- 登录：评审演示账号 `judge_demo` 登录成功。密码应在提交时单独提供，不进入公开仓库。
- Redis：ECS 同机自建，已实测连续两次地块概览为 `miss → hit`，返回 12 个地块。该结果不应表述为华为云 DCS 接入。
- AI：通过公网 `/api/ai/chat` 实测返回真实 DeepSeek 回答，耗时约 4.89 秒、回答 674 字。
- 数据库：当前业务库仍为 SQLite。MySQL 驱动适配存在，但华为云 RDS 尚未创建或接入，因此 RDS 项仍为待完成。
- CodeArts：已通过 DeepSeek Harness 的 `dsh-codearts 1.4.17` 登录真实华为云账号，调用 CodeArts `DeepSeek-V4.1-Flash-1017` 执行部署分析，并成功发现 9 个模型。模型、doctor、用量和任务执行记录已归档到 `evidence/04-Skills部署日志/`。
- CodeArts／Skills 部署记录：CodeArts 任务、模型和用量已真实执行。官方 `auto-deploy` Skill 已通过 CodeArts 无头模式成功调用，自动上传发布包、备份并替换 Flexus L 的 `/srv/hejian`。公网部署标记、页面和健康接口均已独立复验；沙盒内联 HTTPS 自检的 Schannel 限制单独记录。
- 前端特效：2026-12-08 已将特效更新发布到 `/demo/`。线上请求 `fx.js?v=3`，6 个业务页面均显示浮动叶片背景；点击产生 1 个涟漪和 5 至 7 个叶片，三层 Hero 的鼠标视差位移实测生效，浏览器控制台无错误。

脱敏证据位于 `evidence/08-Flexus部署验收/`：

- `2026-12-08_Flexus实例状态_脱敏.png`
- `2026-12-08_公网平台首页_脱敏.png`
- `2026-12-08_公网链路验收记录_脱敏.png`

CodeArts 真实调用、官方 `auto-deploy` Skill 云端部署、Flexus L、Docker Compose
后端、宿主机 Caddy HTTPS、公网登录、Redis 缓存和真实 AI 问答已经通过 12 月 8 日版本实测。
12 月 9 日新增前端和 `farming-ops` 后端均已上线并通过公网接口验收；该日后端镜像重建由
CloudShell 执行，不表述为官方 `auto-deploy` Skill 的产出。同时仍需 RDS 接入、
团队合照与最终开源材料核验。

## 当前部署决策（2026-12-04）

按队伍要求，优先使用赛事资源或免费试用 ECS，在同一台 ECS 的操作系统中通过 apt 安装 Redis，不购买 DCS。数据库优先核验已看到的 RDS MySQL 8.0 免费试用（北京四，2核4GB，50GB，1个月，配置页显示0元；尚未领取）。此决策取代下文历史记录中必须配置 DCS 的方案，不代表资源已创建或云端已经验收。

ECS 计划采用 Ubuntu 24.04，使用发行版维护的 redis-server 软件包；无需自行编译源码。服务器就绪后执行 `sudo apt-get update`、`sudo apt-get install redis-server redis-tools`，并核查安装版本和安全更新。不要把开发机上的临时测试密码复制到云端。

后端仍运行在 Docker 中，容器的 127.0.0.1 不是 ECS 宿主机。连接方式如下：

1. Docker 就绪后创建专用桥接网络：`docker network create hejian-host`；如网络已存在，先检查后复用。执行 `docker network inspect hejian-host --format '{{(index .IPAM.Config 0).Gateway}}'` 取得宿主机桥接地址，同时记录子网。
2. 配置 `/etc/redis/redis.conf`：`bind` 仅包含 `127.0.0.1` 和上一步桥接地址，保持 `protected-mode yes`，设置强随机认证密码；本项目 Redis 用作可丢弃缓存，可设置 `maxmemory 256mb`、`maxmemory-policy allkeys-lru`。配置文件仅允许 root/redis 读取。
3. Redis 服务应在 Docker 网络恢复后启动：配置 systemd 对 `docker.service` 的启动依赖，启用 redis-server 并重启验证。宿主机防火墙只允许专用桥接子网访问该桥接地址的6379端口；云安全组不要开放公网6379。
4. 在服务器的 `.env.production` 中填入 `REDIS_URL=redis://:经过URL编码的密码@桥接地址:6379/0`。使用 `docker compose -f compose.yaml -f compose.host-redis.yaml up -d --build` 部署；两个配置文件缺一不可。
5. 验收包括：未认证请求被拒绝、认证PING返回PONG、后端健康接口cache=connected、实际业务缓存miss→hit→过期回源，以及ECS重启后恢复。用交互式认证避免密码进入命令历史；不输出包含密钥的完整Compose配置或环境变量。

参赛材料应写“华为云 ECS 自建 Redis”，不能写成“华为云 DCS 已接入”。赛事图片提到 RDS、REDIS 等华为云服务，并未明确写出必须购买 DCS；自建 Redis 是否满足该项云服务评分仍需结合组委会完整口径判断。保留真实 RDS、CodeArts/Skills 使用及公网 Demo 的验收证据。

## 双端同步核查（2026-12-04）

目前不能声称安卓和鸿蒙已完成数据同步：安卓后端地址可在设置中配置；鸿蒙 HttpService.ets 仍固定为127.0.0.1:8787，ProfileSectionPage.ets 的“已连接”是静态文字。两端虽实现了诊断历史、地块、用户及审核等共同接口，但本地账号、演示首页/订单数据与离线记录不能由此自动跨端同步。安卓已有独立 /api/ai/chat 客户端，鸿蒙 AiService 中未查到对应文字问答方法。尚未执行双真机跨端读写验收。

后续需要统一可配置的HTTPS后端入口、云账号与数据接口；安卓写入后鸿蒙刷新可读、鸿蒙修改后安卓刷新可读，并验证重启持久化、权限隔离和断网提示，才能确认同步。该核查没有修改双端业务逻辑，也不代表鸿蒙已编译或真机验证。

此目录是赛事部署入口，旧 backend/deploy 中的阿里云说明仅留作历史资料。本次新增代码通过本地测试，尚未创建华为云资源或完成公网验证，不代表已经使用 CodeArts。

## 架构与范围
目标架构：浏览器 Demo → Caddy HTTPS → Node 后端 → 华为云 RDS MySQL；同机自建 Redis 缓存地块健康概览（15 秒、按用户及角色分键）。SQLite 仅作本地或未配置数据库时的回退。RDS 和 ECS 均需实际创建并验收，当前不能写为已部署。AI 问答继续调用现有 DeepSeek；图片中的 MaaS 是可使用资源，不是明确列出的必选产品。此包不包含 Python 图像诊断服务，也不替代原有三维大屏。

## CodeArts 实操（必须由真实使用记录证明）
1. 按赛事提供的入口下载并使用 CodeArts 代码智能体，导入本项目；记录工具版本、日期和操作者。
2. 使用已有智能体与官方 Skills，输入农业场景需求，完成需求拆解、代码生成、构建及问题修复。保留输入、输出、代码差异和测试结果。
3. 使用已有智能体及 Skills 创建/开通实际采用的华为云资源：优先赛事/免费 ECS 和免费 RDS MySQL；Redis 采用 ECS 自建方案。保留实际 Skill 名称、版本、执行记录、资源 ID（对外脱敏）及控制台截图。若组委会明确要求托管 Redis，再申请赛事 DCS 资源或另行确认费用。普通手工部署不能替代智能体/Skills 实操证据。
4. 使用已有智能体与 Skills 完成应用快速部署。本文提供可执行的 Compose 配置供智能体使用；仅执行 Compose 不等同完成赛事的智能体使用要求。
5. 在官方工具中至少实际完成一次“需求理解→生成→构建→修复→部署”迭代，记录真实耗时，不虚构效率提升比例。

## 服务器准备
在华为云同一区域同一 VPC 创建 ECS 与 RDS；实例规格依据实际负载选择。RDS 仅允许应用所需私网访问，Redis 按上文同机部署，勿对公网开放3306/6379。域名解析到 ECS，并按实际地域完成域名部署前置要求。ECS 安装 Docker Engine 和 Compose 插件，公网仅开放80/443，管理端口仅允许管理IP。

## 赛事图片逐项验收门槛（未全部通过）

- 应用领域：农业行业应用符合图片中不限场景的范围。
- 云上可视化Demo：公网 HTTPS、登录、业务查询和真实 AI 问答已通过；12 月 9 日新增前端页面、
  后端镜像与 `/api/farming/*` 接口均已完成公网验收。
- CodeArts必选工具：安装、登录或DSH插件连接仅是准备，不能代替该项目的需求理解、代码生成、构建、修复和上线记录。现有记录需逐项核验，不能将Codex代写内容标为CodeArts产出。
- 已有智能体与Skills开通云服务：本地MySQL/Redis测试不是华为云RDS/DCS开通证明；保存真实云资源创建和Skill执行结果，失败也应如实记录。自建Redis不等于托管DCS，图片未明确是否两种托管产品都必用，不能自行承诺过审。
- 已有智能体与Skills部署应用：官方 `auto-deploy` Skill 已完成 12 月 8 日版本的云端部署并
  留存日志、远端哈希和公网验收。12 月 9 日代码另经 CloudShell 重建镜像上线并通过公网接口
  验收，不将该次操作冒充为 `auto-deploy` Skill 的产出。
- 开源：后端、公网 Demo 和部署验证代码已公开到 <https://github.com/dfas69601-hash/hejian-agriculture>，自有代码采用 Apache-2.0，第三方内容保留原许可。Android、HarmonyOS、三维大屏和 Python AI 服务尚未全部发布，因此该仓库不代表完整作品交付。
- 双端同步不是图片明确的强制项。若作品材料宣称双端同步，则须补齐实现和双真机交叉读写证据，否则应标注为独立客户端及部分接口接入。

## 上线步骤
上传 code/infront/backend 与 code/deploy-huawei，保留相对目录。排除 node_modules、.env、data、日志、历史数据库与个人文件。不要上传整个工作区。

在 code/deploy-huawei 执行：

```sh
cp env.production.example .env.production
printf 'API_DOMAIN=你的域名
' > .env
chmod 600 .env .env.production
# 在服务器编辑 .env.production，替换全部 REPLACE 字段。
docker compose config --quiet
docker compose up -d --build
```

REDIS_URL 使用 DCS 控制台给出的私网地址与端口；密码须 URL 编码，开启 TLS 时使用 rediss:// 并配置可信证书，不关闭证书校验。当前实现适用于非集群 Redis；Cluster 实例需要单独适配客户端。AUTH_SECRET 至少32字符，云端密码至少16字符，设备令牌使用独立随机值。不要把任何真实凭证贴进聊天或 Git。

打开 https://你的域名/：检查服务，登录独立云端账号，连续加载两次概览，观察 miss→hit；15 秒后再次读取应 miss。状态 connected 仅表示 Redis 已连接，需配合 miss/hit 与 DCS 控制台记录证明实际使用。

输入地块/作物/生长期后提交农技问题，确认返回真实回答；模型未配置或调用失败必须展示错误。此部署仍是单后端实例；问答限额为进程内计数，重启会重置。

## 公网 HTTPS Demo 验收清单（2026-12-06 整理，证据可直接截图留存）

适用：华为 ICT 创新赛道公网 HTTPS Demo 验收。本清单按本目录实际部署方案逐项落定（网关为 Caddy 2，非 Nginx）。截至 2026-12-06 公网 Demo 尚未上线，以下全部条目均为待验收状态（☐），未经真实公网实测不得勾选。

### 部署架构（实际方案）

- 云主机：华为云 Flexus L（Ubuntu 24.04；Node.js 后端由 Docker Compose 运行，Caddy 运行在宿主机）
- 公网入口：EIP 绑定 ECS；域名 A 记录解析到 EIP
- Web 网关：宿主机 Caddy 2，监听 80/443；`/api/*` 反向代理到 127.0.0.1:8787，`/demo/*` 静态文件来自 `/srv/hejian`
- 证书：Caddy 通过 ACME 自动向 Let's Encrypt 申请可信 CA 证书并自动续期（caddy-data 卷持久化）；不使用自签名证书。若改用华为云证书管理服务的证书，需改为手动 TLS 配置并导入证书绑定到 Caddy 或 ELB
- HTTP→HTTPS：Caddy 对站点域名自动 301 跳转 80→443，无需额外配置
- 数据库/缓存：华为云 RDS MySQL（优先 mysqls:// + TLS 验证）为主，SQLite 仅本地回退；Redis 为 ECS 同机自建，仅 Docker 桥接网络可达
- 业务端口：443（HTTPS）对外；80 仅用于跳转；8787/3306/6379 均不对公网开放
- 业务内容：禾见农创智慧农业云端管理 Demo（登录 → 地块健康概览 Redis miss→hit → 农技 AI 问答真实返回）

### 一、云资源合规校验（证据：控制台截图）

- ☐ EIP 已绑定 ECS，状态正常，公网 IP 可访问
- ☐ 安全组入方向放行 443；80 按需放行（用于跳转验证）；6379/3306/8787 不对公网开放
- ☐ 云防火墙 / ACL 未拦截公网入站
- ☐ ECS 上 `docker compose ps` 服务均 running，backend 健康检查 healthy
- ☐ RDS 实例运行中且仅私网访问；验收使用托管 RDS，而非本地 SQLite 替代（赛事评分要求）
- ☐ API_DOMAIN 已在服务器 `.env` 设为真实域名，`docker compose config --quiet` 校验通过

### 二、HTTPS 证书与协议校验

- ☐ 无痕浏览器访问 `https://你的域名`，地址栏显示安全锁标识，无不安全警告（Caddy 自动签发的 Let's Encrypt 可信证书）
- ☐ 证书域名匹配、CA 可信、在有效期、证书链完整
- ☐ `http://你的域名` 自动 301/302 跳转至 HTTPS
- ☐ 页面全部静态资源（图片、JS、模型资源）均为 HTTPS，无混合内容告警
- ☐ 命令行验证（留存截图）：

```sh
curl -v https://你的域名
openssl s_client -connect 你的域名:443 -servername 你的域名
```

  预期：TLS 握手成功、证书链完整，返回业务正常响应。
- ☐ 可选加分：在 Caddyfile 追加 HSTS 及安全响应头（X-Frame-Options、CSP 等）后实测生效

### 三、公网可用性 & 业务功能验收

- ☐ 手机流量（非校园内网、非云内网）访问 `https://你的域名`，确认公网可达
- ☐ Demo 核心业务流程完整跑通：页面加载 → 登录独立云端账号 → 连续加载两次地块健康概览观察 Redis miss→hit（15 秒后回 miss）→ 提交农技问题获得真实 AI 回答
- ☐ 服务稳定，单次访问不崩溃、无 5xx 错误；模型未配置或调用失败必须展示错误而非假成功
- ☐ `journalctl -u caddy` 存在公网客户端 IP 访问记录（截图留存）
- ☐ 如有性能评分要求：首屏、概览加载、AI 问答耗时满足演示要求

### 四、评审归档证据（对应"证据归档"目录 05-公网Demo录屏 等）

1. 华为云控制台截图：EIP、安全组、ECS 运行状态、RDS 实例
2. 无痕浏览器截图：URL + 安全锁 + 业务页面（登录后概览及 AI 问答）
3. curl / openssl 命令验证输出截图
4. `journalctl -u caddy` 访问日志截图（公网来访记录）
5. 部署步骤文档：即本文"上线步骤"一节
6. 演示视频：手机流量访问 Demo，完整演示登录 → 概览 → AI 问答

### 五、风险排查清单（避坑）

- ❌ 不是仅内网可访问——本机容器验证（2026-12-03 记录）不等同公网验收
- ❌ 不使用自签名证书——保持 Caddy 默认 ACME 可信证书，切勿为绕过验证改用 `tls internal`；浏览器警告一般不予验收
- ❌ 不存在混合 http 资源
- ❌ 安全组、防火墙不得对公网开放 6379/3306/8787
- ❌ 验收不得使用 SQLite 回退顶替托管数据库——`DATABASE_URL` 为空时会静默回退 SQLite，验收前必须核对已配置 RDS
- ❌ 不得把健康检查"connected"当作缓存验收成功，必须配合 miss→hit→过期回源记录

## 故障与回滚
Redis 中断时概览回退当前配置的数据库（SQLite 或 MySQL），并显示 unavailable；不得将此状态认定为 DCS 验收成功。检查 VPC、安全组、密码和 TLS 设置。更新前停服并备份 backend-data 卷，记录镜像版本；回滚旧镜像及对应备份。勿执行 docker compose down -v。Python 服务未部署时不要演示云端图片诊断已上线。

## 开源交付
已公开后端与部署验证源码：<https://github.com/dfas69601-hash/hejian-agriculture>。仓库包含锁文件、环境示例、部署与使用说明、Apache-2.0 许可及第三方许可声明；完整客户端和 AI 模块尚未全部发布，不能用该仓库宣称完整作品已全部开源。

## 证据归档
在单独目录保存：01-CodeArts安装与使用、02-需求及代码差异、03-Skills开通资源、04-Skills部署日志、05-公网Demo录屏、06-Redis命中与故障恢复、07-仓库及许可。每项包含日期、版本、操作者、预期/实际结果；缺失项标待完成。

参考：赛事要求以用户提供截图为依据；Redis 客户端配置参考 https://redis.io/docs/latest/develop/clients/nodejs/produsage/ 。

## 2026-12-01 补充验证与可复用工具

已验证：14项后端单元测试；真实HTTP登录、未登录拦截、生产设备接口令牌拦截、禁用Redis回退、未配置AI返回503；Chrome浏览器登录、概览、错误提示、退出操作。Word已用本机Microsoft Word导出PDF并逐页检查，共4页，无截断或错位。

新增 tests/cloud-integration.mjs：未配置Redis时验证回退；设置 REDIS_URL 指向隔离测试实例时验证真实 miss/hit/15秒过期。不要使用生产实例测试，测试数据为临时生成；真实Redis分支本机尚未运行。

新增 .github/workflows/huawei-validation.yml：Ubuntu + Node22 + Redis服务，执行回归、真实Redis集成、Compose配置验证、镜像构建和容器健康检查。此流程文件已提供，尚未上传GitHub运行，不能当成已通过CI。首次推送应运行 workflow_dispatch 并保留运行链接。

检索到的可用来源：
- 赛题对应 auto-deploy：https://gitcode.com/weixin_43883336/auto-deploy 。已下载并核查提交 971a801cf0917f2e86365d09b0ed58a93ca27262，只执行离线计划，没有创建资源。
- 华为官方Skills导入说明：https://support.huaweicloud.com/usermanual-codeartsagent/codeartsagent_ug_0024.html 。由CodeArts导入技能后执行，当前Codex中的离线执行不能冒充CodeArts使用记录。
- 华为官方Terraform Provider：https://github.com/huaweicloud/terraform-provider-huaweicloud 。DCS资源文档为 docs/resources/dcs_instance.md，需配置实际区域、VPC、子网、实例规格及访问白名单；凭证留在本机/服务器，不写入代码。
- Docker Compose官方发布：https://github.com/docker/compose/releases 。本次Windows下载遭连接中断；WSL软件源长时间阻塞，已停止此次安装，没有完成Docker构建。

auto-deploy适配限制：默认只创建单ECS，不创建DCS；初次对backend目录分析会选原生运行并暴露8787，不适合当前HTTPS演示。对部署包可识别Compose，但仍误判8080并将卷计入服务。原始计划仅保留作问题证据，禁止直接apply；实施前必须修正为80/443入口、后端8787仅内网、DCS6379仅私网，审查实际Terraform plan。离线计划使用192.0.2.1/32占位管理IP，必须替换为真实管理IP。所生成SSH私钥未打进交付包，不要上传整个outputs目录。

当前资源需求草案：单ECS（2核4GB起步，依实际镜像与可售规格调整）、同VPC非集群DCS Redis、公网IP及HTTPS域名。未查到你的账号优惠券、实际资源报价，尚未创建付费资源。最终购买前应确认区域、资源规格、计费方式、费用与释放时间。

## 2026-12-02 RDS修复
已补齐mysql2锁定依赖、短索引字段VARCHAR(96)、长TEXT默认表达式、UPSERT、索引幂等错误码及TLS验证配置。目标MySQL 8.0.16+；此为新库初始化适配，不自动迁移既有云数据库。短索引字段上限96字符（组合唯一索引在utf8mb4下避免超长）。部署前在隔离MySQL库验证初始化、重启、增删改查与回滚，再连接RDS。当前16项测试与SQLite冒烟通过，尚无真实MySQL/RDS成功记录。修复源码已同步提交目录；旧ZIP不代表最新代码。

## 2026-12-03 实际容器与 MySQL 验收（更新状态）
以上历史记录中的“未验证 Docker/MySQL/Redis”已由本节更新；华为云 RDS/DCS/ECS 与公网 Demo 仍未验收。

- Docker Desktop Linux 引擎可用，Node 22 后端镜像实际构建成功，依赖安装检查 0 漏洞。
- MySQL 8.0.46 与 Redis 7.2 容器实际运行；隔离 hejian_test 数据库建表、登录、设备认证、Redis miss→hit→TTL 过期回源检查通过。
- MySQL 插入、查询、更新、删除与事务回滚检查通过。
- 实际后端容器使用只读根文件系统、非 root 用户、cap-drop ALL；健康检查 healthy，独立账号可登录、默认 manager 密码被阻止，概览返回 12 条数据。
- 后端重启后再次启动成功，数据库初始化与索引重建幂等检查通过。16 项单元测试全部通过。
- MySQL/Redis 综合验证容器使用占位密钥；随后使用同一镜像启动独立 AI 验证容器，登录后调用 `/api/ai/chat`，真实 DeepSeek 请求 HTTP 200，耗时 2644 ms。该 AI 容器使用临时 SQLite、未启用 Redis，尚未完成云端 MySQL + Redis + AI 全链路验收。

本次修复 caching_sha2_password 的 PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED：新增 MYSQL_SERVER_PUBLIC_KEY，读取事先通过可信渠道取得的 MySQL RSA 公钥。测试公钥通过 docker cp 从本机测试容器取得，不自动从网络获取。公钥仅保护密码交换，不加密业务数据；云端优先 mysqls:// + MYSQL_SSL_CA 验证 TLS。
容器中使用文件配置时，必须通过 Compose override 或 --mount 将公钥/CA 只读挂载，并把变量设为容器内路径；仅写宿主机路径无效。
CI 已补充 MySQL 服务公钥复制步骤，GitHub Actions 本身尚未运行。本机测试容器全部仅绑定 127.0.0.1，不能作为公网 Demo。
## 2026-12-04 部署加固（本次）
- `code/infront/backend/package-lock.json`：移除一条指向本机绝对路径的 `extraneous` 条目（`C:/Users/.../@oai/artifact-tool`），避免 Dockerfile 的 `npm ci` 在 Linux 容器内因脏锁失败；确认 `mysql2 3.26.0` 的 `resolved`/`integrity` 锁条目完整。
- `src/db-driver.mjs`：把 `node:sqlite` 改为 SQLite 分支内动态 `await import('node:sqlite')`，使仅用 MySQL/RDS 的部署不再依赖 `node:sqlite` 及其实验标志；SQLite 本地模式行为不变。
- `compose.yaml`：backend 新增 `./certs:/certs:ro` 只读挂载，并放置 `certs/.gitkeep`；用于 `MYSQL_SSL_CA` / `MYSQL_SERVER_PUBLIC_KEY` 指向的证书文件（仅写宿主机路径无效，必须是容器内路径）。
- RDS 侧建库需 utf8mb4（`CREATE DATABASE ... CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`），短索引字段转 `VARCHAR(96)` 的组合唯一索引字节按 utf8mb4 估算，需在该字符集下核对。
- 回归：`npm test` 16 项全部通过；`package-lock.json` JSON 校验通过。仍无华为云 RDS/ECS/公网 Demo 实测记录，本机 MySQL 8.0.46 容器验证不等同云端验收。

# 禾见农创华为云部署与赛事验收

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
- 云上可视化Demo：已有页面与本地后端验证；须提供真实公网地址，完成登录、业务查询和真实AI问答，当前待验收。
- CodeArts必选工具：安装、登录或DSH插件连接仅是准备，不能代替该项目的需求理解、代码生成、构建、修复和上线记录。现有记录需逐项核验，不能将Codex代写内容标为CodeArts产出。
- 已有智能体与Skills开通云服务：本地MySQL/Redis测试不是华为云RDS/DCS开通证明；保存真实云资源创建和Skill执行结果，失败也应如实记录。自建Redis不等于托管DCS，图片未明确是否两种托管产品都必用，不能自行承诺过审。
- 已有智能体与Skills部署应用：离线计划或手工Compose启动不等于该项完成；保存部署执行、健康检查、公网验收记录。
- 开源：图片明确要求入围中国总决赛和全球总决赛的作品开源到Gitee/GitHub等社区。已公开后端和部署代码：https://github.com/dfas69601-hash/hejian-agriculture 。完整客户端和 AI 模块尚未全部上传。公开前排除密钥、个人资料及无权再分发的数据，确认源码许可、依赖、部署指南、使用文档及Demo截图/视频。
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

当前自建方案的 REDIS_URL 使用上文专用 Docker 桥接地址与宿主机 Redis 端口；若改用 DCS，使用其私网地址与端口；密码须 URL 编码，开启 TLS 时使用 rediss:// 并配置可信证书，不关闭证书校验。当前实现适用于非集群 Redis；Cluster 实例需要单独适配客户端。AUTH_SECRET 至少32字符，云端密码至少16字符，设备令牌使用独立随机值。不要把任何真实凭证贴进聊天或 Git。

打开 https://你的域名/：检查服务，登录独立云端账号，连续加载两次概览，观察 miss→hit；15 秒后再次读取应 miss。状态 connected 仅表示 Redis 已连接，需配合 miss/hit 与实际 Redis 实例日志证明缓存使用；自建 Redis 不作为 DCS 接入证明。

输入地块/作物/生长期后提交农技问题，确认返回真实回答；模型未配置或调用失败必须展示错误。此部署仍是单后端实例；问答限额为进程内计数，重启会重置。

## 故障与回滚
Redis 中断时概览回退当前配置的数据库（SQLite 或 MySQL），并显示 unavailable；不得将此状态认定为 DCS 验收成功。检查 VPC、安全组、密码和 TLS 设置。更新前停服并备份 backend-data 卷，记录镜像版本；回滚旧镜像及对应备份。勿执行 docker compose down -v。Python 服务未部署时不要演示云端图片诊断已上线。

## 开源交付
入围中国总决赛和全球总决赛时按截图要求开源至 Gitee/GitHub。仓库应包含源码、锁文件、环境示例、部署与使用说明、许可证说明、Demo 截图或视频链接。团队需确认自有代码许可，并核对第三方代码、模型、数据和素材的授权；未确认前不擅自给整个项目授予许可证。已发布上述部分源码仓库；团队原创部分采用 Apache-2.0，第三方内容见仓库 THIRD_PARTY_NOTICES.md。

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


## 2026-12-04 GitHub 实跑整改

已公开后端、部署 Demo 和 workflow，初始上传提交 a5777ab。手动运行 https://github.com/dfas69601-hash/hejian-agriculture/actions/runs/47245444852 在单元测试阶段超时取消，不能标记通过。原因是单元测试继承 REDIS_URL，模块导入创建了长期连接。现将单元测试环境与真实 Redis 集成步骤隔离，并设置步骤超时；本机16项单元测试通过，修复后的远端结果以 Actions 为准。

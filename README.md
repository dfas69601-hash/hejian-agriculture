# 禾见农创

智慧农业项目的后端、华为云部署 Demo 和 CI 验证源码。

当前公开范围：`code/infront/backend`、`code/deploy-huawei`、`.github/workflows`。Android、HarmonyOS、三维大屏及 Python AI 服务尚未全部发布，本仓库不是完整作品交付。

## 许可与数据来源

已公开的团队原创代码采用 [Apache-2.0](LICENSE)，第三方内容保留原许可，详见 [第三方声明](THIRD_PARTY_NOTICES.md) 和 [NOTICE](NOTICE)。训练数据来源为 KeenForgeAI/PlantDoc-corrected（CC BY 4.0），原始图片和模型权重不包含在本次发布中。数据集许可不替代 Ultralytics 软件及权重许可。

## 本地运行

需要 Node.js 22。在 `code/infront/backend` 执行 `npm ci`、`npm test`。部署见 [部署指南](code/deploy-huawei/README.md)，不要提交真实密钥或数据库。

## 验证范围

本机 Docker、MySQL 8.0、Redis 和独立容器真实 AI 问答已有验证。华为云 Flexus L 公网 Demo 已上线：<https://123.249.20.89/demo/>；三维大屏为 <https://123.249.20.89/>。登录、Redis `miss → hit`、12 个地块查询、真实 AI 问答、6 个业务页面浮动粒子与点击特效均已验收。业务数据库仍为 SQLite，华为云 RDS 尚未接入。

Actions 的 Huawei deployment validation 使用临时数据库和占位 AI 密钥，不调用真实付费 AI 服务。修复后提交 `de9bccf` 的 [push 运行 #3](https://github.com/dfas69601-hash/hejian-agriculture/actions/runs/47288700056) 已成功通过：单元测试、SQLite/Redis、MySQL/Redis、Compose 校验、Docker 构建及容器健康检查。CI 成功与云端部署分别记录。

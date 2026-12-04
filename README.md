# 禾见农创

智慧农业项目的后端、华为云部署 Demo 和 CI 验证源码。

当前公开范围：`code/infront/backend`、`code/deploy-huawei`、`.github/workflows`。Android、HarmonyOS、三维大屏和 Python AI 服务尚未包含，本仓库目前不是完整作品发布。许可证选择及第三方素材授权核查尚未完成。

## 本地运行

需要 Node.js 22。在 `code/infront/backend` 执行 `npm ci`、`npm test`。云端启动和配置见 [部署指南](code/deploy-huawei/README.md)，配置模板见 `code/deploy-huawei/env.production.example`。不要提交真实密钥或数据库。

## 验证范围

本机 Docker、MySQL 8.0、Redis 集成和独立容器的真实 AI 问答已有验证记录；华为云 ECS/RDS、公网 HTTPS Demo 尚未验收，不能将 CI 成功等同于云端部署成功。

GitHub Actions：在 Actions 中打开 Huawei deployment validation，选择 Run workflow 手动运行。流水线使用临时数据库和占位 AI 密钥，不调用真实付费 AI 服务。

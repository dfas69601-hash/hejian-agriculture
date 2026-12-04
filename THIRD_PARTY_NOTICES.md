# 第三方代码、数据与素材说明

核查日期：2026-12-04。Apache-2.0 仅适用于团队拥有授权权利的原创代码与文档；第三方内容保留各自许可。此文件不是把第三方内容重新许可为 Apache-2.0 的声明。

## 数据集

训练脚本 `code/ai-service/scripts/download_plantdoc.py` 指向 KeenForgeAI/PlantDoc-corrected：
https://huggingface.co/datasets/KeenForgeAI/PlantDoc-corrected

该发布页声明沿用 CC BY 4.0：https://creativecommons.org/licenses/by/4.0/ 。原始 PlantDoc 作者为 Davinder Singh、Naman Jain、Pranjali Jain、Pratik Kayal、Sudhakar Kumawat、Nipun Batra；论文为 PlantDoc: A Dataset for Visual Plant Disease Detection（2020），DOI：https://doi.org/10.1145/3371158.3371196 。目标检测上游：https://github.com/pratikkayal/PlantDoc-Object-Detection-Dataset 。修正版由 KeenForgeAI 发布。

本项目下载修正版图片，并将其 CSV 边框转换为 YOLO 归一化标注，使用数据集训练植物病害检测模型。数据集不是团队原创采集，修正版上游进行的清洗也不属于本团队创新。发布演示样本或标注时应携带来源、许可链接及修改说明，不暗示作者为本项目背书。当前公开仓库不包含原始训练图片。下载脚本目前使用 main，历史下载的确切提交尚未归档，不能声称已锁定训练数据版本。

## AI 软件和权重

`code/ai-service/app/services/detector.py` 实际导入 Ultralytics YOLO，训练脚本使用 Ultralytics YOLO11 预训练权重。Ultralytics 开源代码采用 AGPL-3.0：
https://github.com/ultralytics/ultralytics/blob/main/LICENSE

数据集的 CC BY 4.0 不会替代 AI 软件、预训练模型及衍生权重的许可。Python AI 服务及 best.pt、best.onnx 的发布需另外核对适用的 AGPL 源码提供义务和模型条款；不能因导出 ONNX 或采用 HTTP 接口就直接认定不受影响。本次后端/部署仓库没有发布这些权重，也不将 AI 模块整体声明为 Apache-2.0。

## 前端字体和依赖

Noto Sans SC 与改名的 Agri Sans 字体保留 OFL-1.1，许可位于 `code/smart-agriculture-3d-dashboard/public/fonts/OFL.txt`。不得将字体改授 Apache-2.0。

大屏锁文件中的 Font Awesome 包声明 `(CC-BY-4.0 AND OFL-1.1 AND MIT)`，图标、字体、代码按各自许可保留声明。其他 npm 依赖以锁定版本的包内 LICENSE/NOTICE 为准；后端锁文件当前列出 MIT 和 Apache-2.0。安装第三方包时保留其声明，不将依赖目录作为团队原创源码。

## 不进入本次公开包的内容

`code/smart-agriculture-3d-dashboard/inputs/reference-manifest.json` 明确标注部分研究图片没有再分发授权，这些参考图片不发布。训练数据、第三方模型权重、来源尚未核清的三维素材、个人资料、凭证及本地运行数据不随本次源码上传。安卓和鸿蒙等完整模块尚未全部上传；仓库可见不等于完整作品开源交付完成。

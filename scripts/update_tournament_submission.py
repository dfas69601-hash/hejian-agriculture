from pathlib import Path
import os
import shutil
import sys

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(r"D:\ict")
SOURCE_DOC = next(
    path
    for path in ROOT.glob("*填写版.docx")
    if not path.name.startswith("~$") and "修改前备份" not in path.name
)
OUTPUT_DOC = Path(os.environ.get("TOURNAMENT_OUTPUT_DOC", str(SOURCE_DOC)))
SUBMISSION_DOC = ROOT / "提交单" / OUTPUT_DOC.name
EVIDENCE_DIR = ROOT / "code" / "deploy-huawei" / "evidence" / "08-Flexus部署验收"
CONSOLE_IMAGE = EVIDENCE_DIR / "2026-12-08_Flexus实例状态_脱敏.png"
VALIDATION_IMAGE = EVIDENCE_DIR / "2026-12-08_公网链路验收记录_脱敏.png"


def clear_cell(cell) -> None:
    first = cell.paragraphs[0]
    for child in list(first._element):
        if child.tag != qn("w:pPr"):
            first._element.remove(child)
    for paragraph in list(cell.paragraphs[1:]):
        paragraph._element.getparent().remove(paragraph._element)


def paragraph(cell, first_paragraph=None):
    if first_paragraph is not None:
        paragraph = first_paragraph
    else:
        paragraph = cell.add_paragraph()
    paragraph.paragraph_format.space_before = Pt(0)
    paragraph.paragraph_format.space_after = Pt(2)
    paragraph.paragraph_format.line_spacing = 1.08
    return paragraph


def add_line(paragraph, label: str, value: str = "") -> None:
    label_run = paragraph.add_run(label)
    label_run.bold = True
    label_run.font.name = "微软雅黑"
    label_run.font.size = Pt(9)
    label_run._element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")
    if value:
        value_run = paragraph.add_run(value)
        value_run.font.name = "微软雅黑"
        value_run.font.size = Pt(9)
        value_run._element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")


def fill_text_cell(cell, lines: list[tuple[str, str]]) -> None:
    clear_cell(cell)
    first = cell.paragraphs[0]
    for index, (label, value) in enumerate(lines):
        p = paragraph(cell, first if index == 0 else None)
        add_line(p, label, value)


def add_caption(cell, text: str) -> None:
    p = cell.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(7)
    run = p.add_run(text)
    run.italic = True
    run.font.name = "微软雅黑"
    run.font.size = Pt(8)
    run.font.color.rgb = RGBColor(89, 96, 105)
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")


def add_image(
    cell,
    image_path: Path,
    width_inches: float,
    caption: str,
    page_break_before: bool = False,
) -> None:
    p = cell.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(5)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.keep_together = True
    p.paragraph_format.page_break_before = page_break_before
    run = p.add_run()
    run.add_picture(str(image_path), width=Inches(width_inches))
    add_caption(cell, caption)


def set_cell_text(cell, text: str) -> None:
    clear_cell(cell)
    p = cell.paragraphs[0]
    run = p.add_run(text)
    run.font.name = "微软雅黑"
    run.font.size = Pt(9)
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "微软雅黑")


def update_doc(path: Path) -> None:
    doc = Document(path)
    table = doc.tables[0]

    app_tech = [
        (
            "开发工具：",
            "DeepSeek Harness 通过 dsh-codearts 1.4.17 登录真实华为云账号，成功发现 9 个 CodeArts 模型；使用 DeepSeek-V4.1-Flash-1017 执行部署分析。"
            "工程同时保留 .codeartsdoer 代码索引、代码建议与接受记录。",
        ),
        (
            "应用技术：",
            "React／Three.js／ECharts 三维大屏、Kotlin Android、Node.js 业务服务、Python FastAPI、YOLO 与 RAG 农业知识检索；Web 端新增农事天气与助农产销工作台。",
        ),
        (
            "华为云部署：",
            "已购买并运行华为云 Flexus L 实例（华北-北京四，Ubuntu 24.04，2 核 2 GB），Node.js 后端以 Docker Compose 运行，Caddy 运行在宿主机并提供 HTTPS 与反向代理。"
            "公网平台为 https://123.249.20.89/demo/，三维大屏为 https://123.249.20.89/；12 月 9 日新增前后端均已发布并通过公网验收。",
        ),
        (
            "数据与缓存：",
            "当前业务数据使用 SQLite 持久化；ECS 同机 Redis 已启用，健康检查返回 cache=connected，地块概览连续读取为 miss→hit，返回 12 个地块。"
            "MySQL/RDS 驱动适配已完成，但华为云 RDS 尚未接入，因此不将 RDS 联调列为已完成。",
        ),
        (
            "CodeArts／部署记录：",
            "CodeArts 任务输入、doctor、模型发现与用量账本已落盘。2026 年 12 月 8 日通过 CodeArts 无头模式调用官方 auto-deploy Skill，自动上传发布包、建立远端备份并替换 Flexus L 的 /srv/hejian；部署标记、页面和健康接口已独立复验。Skill 内联 HTTPS 自检在 Windows 沙盒触发 Schannel 凭证限制，已在该日志中单独记录。",
        ),
    ]
    fill_text_cell(table.rows[12].cells[1], app_tech)

    intro = [
        (
            "1、方案的背景和价值（500字以内）\n",
            "“禾见 · 农创”面向农业园区日常巡检与种植管理，解决地块信息分散、病害排查依赖经验、农技资料查找繁琐和现场网络不稳定等问题。"
            "作品以 Web 三维园区和 Android 助农应用为双入口：管理者通过大屏查看地块与农事信息，种植户在现场结合作物、生长期和地块上下文查询知识、"
            "拍照识别并向 AI 追问，形成“发现异常—获取参考—人工复核”的作业流程。系统已实现登录、园区概览、农事天气、助农产销、文献下载和真实 AI 问答。"
            "价值在于让农业数据具有空间位置和业务上下文，提高信息获取与沟通效率；展示用数据与实际采集数据明确区分，AI 输出仅作辅助排查。\n",
        ),
        (
            "2、华为云产品与代码智能体的使用价值（1000字以内）\n",
            "团队使用华为云码道 CodeArts 代码智能体参与现有项目的需求拆解、代码生成与修复，工程中保留 .codeartsdoer 代码索引及文件接受记录。"
            "围绕农业业务和云服务接入，团队完成 SQLite／MySQL 双轨数据库抽象层、Redis 缓存、Caddy HTTPS、Docker Compose 编排及云端账号隔离。"
            "随后在华为云 Flexus L 服务器上部署，公网实测后端健康检查正常、账号登录成功、缓存命中符合预期，DeepSeek AI 问答真实返回。"
            "12 月 9 日新增天气影响研判、PHI 安全间隔期、动态定价、订单锁库、助农分账和批次溯源模块，"
            "后端 19 项回归测试全部通过，并以新镜像上线；三个公开 farming API 均由公网实测返回 HTTP 200。"
            "代码智能体帮助团队把业务想法落实为可运行原型、代码差异和可复现验证步骤，提高了定位数据库依赖、端口配置和安全边界的效率。"
            "当前仍保留真实边界：RDS 未接入；CodeArts 真实调用、官方 auto-deploy Skill 自动部署和 CloudShell 镜像重建记录已分别归档，"
            "评审核验以实际资源与应用日志为准。\n",
        ),
    ]
    fill_text_cell(table.rows[13].cells[1], intro)

    technical = [
        (
            "1、整体技术方案\n",
            "采用“三维大屏与移动端—Node.js 业务服务—AI 服务—云端数据与部署”的分层结构。Web 三维大屏负责园区空间展示与业务监控，"
            "Android 负责现场查询与采集；Node.js 提供身份认证、地块、公告、文献及 AI 转发；Python 服务承担 YOLO 图像识别、RAG 检索与诊断编排。"
            "当前公网环境部署在华为云 Flexus L（Ubuntu 24.04，2 核 2 GB）；Docker Compose 运行 backend，宿主机 Caddy 提供 HTTPS 与反向代理。\n",
        ),
        (
            "2、关键技术模块\n",
            "模块1：园区展示与现场作业。通过 React、Three.js、ECharts 展示三维园区，移动端提供地块上下文、照片采集和离线查询。"
            "模块2：农业 AI 辅助。YOLO 负责图片病害初筛，RAG 检索农业知识片段，DeepSeek 根据地块、作物和生长期生成排查建议，输出须人工复核。"
            "模块3：农事与助农产销。farming-ops.mjs 提供天气影响、PHI 间隔检查、动态定价、库存扣减、采购订单、分账和批次溯源。"
            "模块4：云服务与数据。db-driver.mjs 依据 DATABASE_URL 选择数据库，cloud-cache.mjs 按用户与角色缓存地块概览；Caddy 提供 TLS 终止和反向代理。\n",
        ),
        (
            "3、当前验证效果与边界\n",
            "2026 年 12 月 8 日完成公网验收：平台和三维大屏均返回 HTTP 200；TLS 1.3 证书校验通过；"
            "评审演示账号登录成功；两次地块查询为 cache miss→hit，返回 12 个地块；真实 AI 请求 4.89 秒返回 674 字。"
            "12 月 9 日后端回归测试 19/19 通过，production.html、supply.html 和 farming.js 已发布并返回公网 HTTP 200；"
            "后端通过重建 hejian-backend:20261209 镜像安全上线，容器 running/healthy；"
            "/api/farming/overview、live-weather 和 pricing 均返回公网 HTTP 200。"
            "当前业务库仍为 SQLite，华为云 RDS 未接入；Redis 为 ECS 自建，不等同 DCS。"
            "CodeArts／Skills 已完成 12 月 8 日版本的自动部署；12 月 9 日镜像重建由 CloudShell 执行，不以 Skill 名义表述。\n",
        ),
    ]
    fill_text_cell(table.rows[14].cells[1], technical)

    showcase = table.rows[15].cells[1]
    fill_text_cell(
        showcase,
        [
            (
                "在线平台：",
                "https://123.249.20.89/demo/（园区概览、农事与天气、助农与产销、文献下载、AI 农技问答）",
            ),
            (
                "三维大屏：",
                "https://123.249.20.89/（Three.js 园区可视化）",
            ),
            (
                "评审演示账号：",
                "judge_demo；密码在提交时由队长单独提供，不写入公开发布材料。",
            ),
            (
                "部署与实测：",
                "华为云 Flexus L（Ubuntu 24.04／北京四）＋Docker Compose 后端＋宿主机 Caddy＋ECS 自建 Redis；"
                "登录、缓存 miss→hit、12 个地块查询及真实 AI 回答均已通过公网接口实测。"
                "12 月 9 日新增前后端均已发布；后端镜像 hejian-backend:20261209 为 running/healthy，"
                "农事天气、实况气象和动态定价接口均返回 HTTP 200。",
            ),
            (
                "材料位置：",
                "code/deploy-huawei（部署配置与说明）、.codeartsdoer（CodeArts 代码索引与接受记录）、"
                "code/infront/backend/tests（回归测试）、code/deploy-huawei/evidence/04-Skills部署日志"
                "（CodeArts真实任务/模型/用量记录）、code/deploy-huawei/evidence/08-Flexus部署验收（脱敏截图）。",
            ),
            (
                "交互特效：",
                "线上请求 fx.js?v=3；各业务页显示浮动叶片，点击产生 1 个涟漪和 5 至 7 个叶片，"
                "首页三层视差生效，浏览器控制台无错误。",
            ),
            (
                "当前边界：",
                "12 月 9 日前后端运行态已完成公网验收，后端镜像重建由 CloudShell 执行；"
                "官方 auto-deploy Skill 的成功记录对应 12 月 8 日版本。RDS、团队合照和双真机同步仍待补充。",
            ),
        ],
    )
    add_image(
        showcase,
        CONSOLE_IMAGE,
        2.30,
        "图1 华为云 Flexus L 实例记录（实例名、公网/私网 IP 已脱敏）",
    )

    # Keep long table rows expandable and avoid clipping the evidence.
    for row_index in (12, 13, 14, 15):
        row = table.rows[row_index]
        tr_pr = row._tr.get_or_add_trPr()
        if tr_pr.find(qn("w:cantSplit")) is not None:
            tr_pr.remove(tr_pr.find(qn("w:cantSplit")))

    doc.save(path)


def main() -> None:
    missing = [
        str(path)
        for path in (CONSOLE_IMAGE, VALIDATION_IMAGE)
        if not path.exists()
    ]
    if missing:
        raise FileNotFoundError("Missing evidence images: " + ", ".join(missing))

    if OUTPUT_DOC != SOURCE_DOC and not OUTPUT_DOC.exists():
        shutil.copy2(SOURCE_DOC, OUTPUT_DOC)
    update_doc(OUTPUT_DOC)
    SUBMISSION_DOC.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(OUTPUT_DOC, SUBMISSION_DOC)
    print(OUTPUT_DOC)
    print(SUBMISSION_DOC)


if __name__ == "__main__":
    sys.exit(main())

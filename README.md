# 港硕教秘 · AI 学习助手

一个本地优先的香港硕士课程学习助手：把每周 4 次、每次 3 小时的中英粤混讲课堂，自动整理成逐字稿、中文翻译、老师讲解、结构化笔记和复习题。

> 从真实痛点出发、自己定义产品、借助 AI 落地、并持续测试迭代的完整闭环作品。

## 解决什么问题

- **三语混讲**：课堂英语、普通话、粤语混着讲，通用转写工具识别差。
- **资料碎片**：录音、课件、板书、同传文档分散，课后整理要一整天。
- **整理低效**：逐字稿、笔记、复习题、考试重点需要反复手工梳理。

## 核心功能

- 按「课程 -> 周 / 课次」组织资料，上传音频、Word、PPT、PDF、图片。
- 本地 Whisper 转写：英文 + 口语粤语原字，按句分段、中英对照，支持中止重来。
- 本地 OCR：印刷文字、手写中文、图表文字，保留图片位置。
- 云端 DeepSeek 讲解：中文翻译、老师讲解、结构化笔记、复习题、考试重点。
- 质检校准：AI 稿与课堂同传文档交叉校准，确认后才替换，把 AI 幻觉挡在交付前。
- 导出 PDF / Word，并带出高亮、批注与笔记。

## AI 工作流

```mermaid
flowchart LR
  A[上传 录音 / 课件 / 板书] --> B[本地 Whisper 转写<br/>英文 + 口语粤语]
  A --> C[本地 OCR<br/>手写 / 图表文字]
  B --> D[云端 DeepSeek<br/>翻译 · 讲解 · 笔记 · 复习题]
  C --> D
  D --> E[质检校准<br/>AI 稿 vs 同传文档]
  E --> F[导出 PDF / Word]
```

本地与云端双通道：敏感、大体积的音频本地处理；低频、高质量的讲解走云端。

## 测试与迭代

第一课真实使用即发现 5 类问题，逐一定位、修复并回归验证：

| 问题 | 定位 | 修复与回归 |
|---|---|---|
| 逐句转写 | 整段连排，难以对照定位 | 按句分段、中英对照，支持中止 / 重来；全量重跑通过 |
| 繁体粤语 | 粤语口语与繁体混排识别差 | 补口语粤语原字处理与规范翻译；回归通过 |
| 模块故障 | 复盘模块生成中断、内容缺块 | 拆批生成 + 完整性校验；不再缺块 |
| 上传入口 | 上传后无反馈，容易重复传 | 增加进度、状态与失败重试；回归通过 |
| 质检校准 | AI 稿可能带幻觉 | AI 稿与同传文档交叉校准，确认后才替换；把幻觉挡在交付前 |

## 技术栈

- 后端：FastAPI + SQLite + faster-whisper + OCR + DeepSeek / OpenAI 兼容接口
- 前端：React + Vite + Tailwind CSS + lucide-react
- 辅助开发：Codex / Claude，负责产品定义、验收与迭代

## 项目结构

```text
hk-study-agent/
├── backend/          # FastAPI 后端：转写、OCR、LLM、导出、词汇、云端同步
│   ├── app/          # 路由、模型、服务
│   ├── scripts/      # 构建与重启脚本
│   ├── sql/          # 数据库结构
│   └── tests/        # 测试
├── frontend/         # React + Vite 前端
├── showcase/         # 展示页（在线预览）
└── .github/          # GitHub Actions 工作流
```

## 本地运行

```powershell
# 后端
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 前端（另开终端）
cd frontend
npm install
npm run dev
```

首次使用需在设置页配置 DeepSeek API Key，并选择本地 Whisper 模型大小。详见 `backend/cloud.env.example`。

## 在线预览

- 项目主页（README 即展示页）：<https://github.com/YoyO-Yy520/hk-study-agent>
- 在线展示页：<https://yoyo-yy520.github.io/hk-study-agent-showcase/>
- 展示页源码：[`showcase/index.html`](showcase/index.html)
- 移动端应用（已上线）：<https://yoyo-yy520.github.io/hk-study-agent/>

> 核心转写、OCR 与讲解能力依赖本地环境运行，在线可查看的是项目说明与移动端前端。

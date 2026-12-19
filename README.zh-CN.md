<p align="center">
  <img src="./public/brand/zhijing-horizontal.png" alt="知径" width="440" />
</p>

<h1 align="center">知径</h1>

<p align="center">
  把 AI 对话与文档沉淀为可持续演进、可追溯来源的知识图谱。
  <br />
  AI 提出图谱与知识卡片修改建议，由用户审核后再写入长期知识。
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="https://www.jobwindmark.bond">在线体验</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="./docs/项目核心算法竞品分析.md">算法分析</a> ·
  <a href="./CONTRIBUTING.md">参与贡献</a>
</p>

<p align="center">
  <img alt="状态：公开预览" src="https://img.shields.io/badge/状态-公开预览-2563eb" />
  <img alt="许可证：MIT" src="https://img.shields.io/badge/许可证-MIT-22c55e" />
  <img alt="Node.js 22.13 或更高版本" src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=nodedotjs&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white" />
  <img alt="人在回路" src="https://img.shields.io/badge/AI-人在回路-f59e0b" />
</p>

![知径对话与知识图谱工作台](./docs/assets/screenshots/workbench-conversations.png)

> [!IMPORTANT]
> 知径目前是面向本地评估和受控演示的公开预览项目。浏览器本地账户不等同于生产级认证，当前版本也不是可直接公网开放的多租户服务。
> 在线体验入口使用独立体验码，请从项目维护者或赛事材料获取。

## 为什么做知径

大多数 AI 对话最终沉没在时间线里，传统知识库则更擅长保存已经完成的文档，却很难解释知识如何产生和变化。知径把两者连接起来：

1. 与 AI 对话或导入一份文档。
2. 人工选择值得沉淀的对话或资料。
3. 由知识消化流程提出节点、关系与知识卡片修改建议。
4. 用户逐项编辑、采纳或否决。
5. 将审核后的变化原子写入图谱，同时保留来源证据和可回滚审计点。

因此，知径不是另一个聊天记录仓库，而是一张通过明确审核持续生长的知识图谱。

```mermaid
flowchart LR
    A[AI 对话与文档] --> B[上下文感知的知识消化]
    B --> C[图谱与知识卡片建议]
    C --> D{人工审核}
    D -->|采纳或编辑| E[可演进知识图谱]
    D -->|否决| F[不修改知识]
    E --> G[带来源知识卡片与有据问答]
```

## 核心能力

- **对话知识消化**：按语义边界拆分长对话，只召回相关图谱邻域，生成有界的增量修改建议。
- **人工控制写入**：新增、修改、关联、合并和删除都先审核，再进入正式知识。
- **来源可追溯的知识卡片**：保留被采纳知识对应的对话、文档、页码、段落或图片证据。
- **可编辑知识图谱**：从一个主题生成初始地图，并持续完善节点、层级、语义关系和知识卡片。
- **知识成果分享**：生成带完整性校验的分享码，只传递图谱结构和知识卡片，不包含私密对话或原始资料。
- **知识库内问答**：仅检索当前知识库并返回可查看来源；没有命中时不会调用模型编造答案。
- **本地恢复机制**：隔离不同知识库，校验备份，隔离损坏数据，撤销编辑，并回滚最近一次消化批次。

## 产品界面

| 审核 AI 提出的知识变更 | 查看知识卡片背后的历史对话来源 |
| --- | --- |
| <img src="./docs/assets/screenshots/digest-review.png" alt="审核 AI 提出的知识卡片变更" /> | <img src="./docs/assets/screenshots/knowledge-card-provenance.png" alt="带历史对话来源的知识卡片" /> |

截图来自项目真实的 AI 基础设施学习示例。公开测试数据和截图必须使用合成数据，或经过明确授权后再发布。

## 快速开始

环境要求：

- Node.js 22.13 或更高版本
- pnpm 11.24

```bash
git clone https://github.com/youngys012345-ai/zhijing.git
cd zhijing
corepack enable
pnpm install --frozen-lockfile
pnpm dev -- --port 3001
```

打开 `http://localhost:3001`。用户可以在界面中保存自己的模型配置，也可以为本地开发配置服务端模型：

```bash
cp .env.example .dev.vars
```

```dotenv
DEEPSEEK_API_KEY=
DEEPSEEK_MODEL=deepseek-flash

DASHSCOPE_API_KEY=
BAILIAN_MODEL=qwen-plus
```

不要提交 `.dev.vars`、浏览器导出的个人配置、体验码或真实 API Key。

## 知识消化算法

知径的主要技术创新不是一次性的实体抽取，而是一条带约束的知识变更流水线：

1. **上下文治理**：根据所选模型估算预算，按消息或语义边界拆分长内容，仅保留有界的滚动上下文。
2. **局部图谱召回**：基于节点标题、知识卡片语义和邻接结构选择候选节点，不把整张图谱发送给模型。
3. **实体对齐**：结合标准化名称、多语言模糊匹配、语义证据和已有卡片上下文，减少重复概念。
4. **图谱约束融合**：校验层级方向、本体定义域和值域、环路、冗余边、破坏性操作和不同类型操作的置信度门槛。
5. **证据绑定**：只接受能够在来源中验证的原文片段，并在跨分块合并和后续卡片更新时持续保留来源。
6. **原子审核提交**：通过图谱 revision、幂等键、审计快照和整批回滚，让重试与人工编辑保持安全。

详细设计见[知识图谱算法升级报告](./docs/knowledge-graph-algorithm-upgrade-2026-10.md)、[长对话上下文工程](./docs/digest-context-engineering.md)和[项目核心算法竞品分析](./docs/项目核心算法竞品分析.md)。

## 技术结构

```text
React 19 工作台
├─ 知识库、对话、图谱编辑与候选审核
├─ 本地快照、备份校验与整批回滚
└─ Playwright 功能和视觉回归
                 │
                 ▼
Vinext API
├─ /api/chat                       流式模型对话
├─ /api/knowledge-digests/*        消化预览与幂等提交
├─ /api/knowledge-qa               有界知识检索问答
├─ /api/documents/parse            PDF、DOCX、文本与本地 OCR
└─ /api/workbench/snapshot         受身份保护的快照契约
                 │
                 ├─ 复赛模式：带服务鉴权的 openJiuwen sidecar
                 │  └─ WorkflowAgent → LLMComponent → 脱敏轨迹
                 │
                 ▼
DeepSeek / 阿里云百炼 / 用户自带模型服务
```

仓库已在 [`integrations/openjiuwen`](./integrations/openjiuwen/) 固定 `openjiuwen==0.1.22`。调用契约、健康检查、服务鉴权、WorkflowAgent 构建、失败策略，以及使用三段脱敏演示对话的真实供应商浏览器 E2E 均已验证。仓库同时包含 PostgreSQL schema 和服务端快照契约，但当前前端仍主要依赖浏览器本地数据。跨设备同步和生产级认证仍属于后续工作。

可复用的 [`source-linked-knowledge-digestion`](./ecosystem/workswarm-skills/source-linked-knowledge-digestion/SKILL.md) Skill 已把这条“只生成审核预览”的流程封装为 WorkSwarm 生态资产。目录与发布 ZIP 均已使用官方 `workswarm==0.2.10` 导入成功；在公开仓库和发布账号准备完成前，项目不会宣称它已经上架 Hub。

## 质量检查

```bash
pnpm typecheck
pnpm lint
pnpm test:domain
pnpm test:quality
pnpm test:qa
pnpm test:documents
pnpm test:sharing
pnpm test:openjiuwen
pnpm test:workswarm-skill
pnpm test:openjiuwen:real
pnpm test:e2e:openjiuwen:real
pnpm test:data
pnpm test:server-data
pnpm test:e2e
pnpm build
```

真实模型测试会消耗额度，只应在显式配置密钥后运行。公开任何算法指标时，都必须同时说明数据集版本、指标定义、复现命令和局限性。

## 隐私与安全边界

- API Key 不进入备份，并由 Git 忽略。
- 分享码只包含图谱结构和知识卡片，不包含历史对话、原始资料、问答记录或消化审计。
- 上传文件和对话可能包含敏感信息，不得将真实用户数据用于公开 fixture 或 Issue。
- 浏览器本地身份不能抵御同设备上的恶意脚本或数据篡改。
- 公网部署前还需要真实认证、持久限流、数据归属、事务级提交、审计控制和恢复演练。

报告安全问题前请阅读 [SECURITY.md](./SECURITY.md)。

## 文档

- [项目技术亮点](./docs/项目技术亮点.md)
- [知识图谱算法升级报告](./docs/knowledge-graph-algorithm-upgrade-2026-10.md)
- [长对话上下文工程](./docs/digest-context-engineering.md)
- [真实对话消化功能设计](./docs/真实对话消化功能设计.md)
- [项目核心算法竞品分析](./docs/项目核心算法竞品分析.md)
- [开源发布边界](./docs/open-source-scope.md)
- [WorkSwarm 带来源知识消化 Skill](./ecosystem/workswarm-skills/source-linked-knowledge-digestion/SKILL.md)
- [第三方依赖声明](./THIRD_PARTY_NOTICES.md)

## 路线图

- 完成生产级认证和 PostgreSQL 跨设备同步。
- 将原始上传资料迁移到按账户隔离的对象存储。
- 让限流、消化任务和审计事件支持多实例持久化。
- 使用脱敏数据集发布可复现的知识消化质量基准。
- 在公开仓库和 Hub 发布主体准备完成后，发布已经完成官方导入验证的带来源知识消化 Skill。

## 参与贡献

欢迎提交 Issue 和 Pull Request。请先阅读 [CONTRIBUTING.md](./CONTRIBUTING.md) 与 [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)，不要提交私密对话、个人文档或凭证。

## 许可证

知径采用 [MIT License](./LICENSE) 开源。Copyright © 2026 [youngys012345-ai](https://github.com/youngys012345-ai)。

第三方组件仍遵循各自的许可证，详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

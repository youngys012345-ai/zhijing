# 知径 GitHub 开源发布与对外展示手册

> 文档状态：发布准备稿  
> 调研日期：2026-11-25  
> 适用对象：仓库维护者、产品展示负责人、文档与社区运营人员  
> 更新规则：每次公开 Release 前复核；每季度重新抽样同类高 Star 项目

## 1. 结论先行

知径适合以“可运行的开源产品”而不是“比赛作品代码包”的方式发布。推荐的公开定位是：

> **Zhijing turns AI conversations and documents into an evolving, source-linked knowledge graph.**  
> 知径把 AI 对话与文档沉淀为可持续演进、可追溯来源的知识图谱。

对外展示应围绕一条清晰主线展开：

```text
与 AI 对话或上传资料
        ↓
AI 提出知识图谱与知识卡片变更
        ↓
人工逐项审核、编辑或拒绝
        ↓
形成带来源、可继续演进和分享的个人知识图谱
```

发布前最重要的不是增加更多功能，而是完成四件事：

1. **明确开源许可和公开边界**：没有 LICENSE 的公开代码不等于开源项目。
2. **重做仓库第一屏**：用真实产品画面、简洁价值主张和五分钟 Quickstart 代替内部发布说明。
3. **清理内部文件**：比赛材料、工作看板、部署拓扑、日志和 Agent 临时目录不应默认公开。
4. **建立社区入口**：补齐 CONTRIBUTING、SECURITY、Issue/PR 模板、版本说明和维护状态。

## 2. 调研样本与可借鉴做法

Star 数为 2026-11-25 调研时的近似值，只用于说明样本影响力，不代表做法与 Star 数存在因果关系。

| 项目 | 约 Star | 首页表达 | 值得借鉴 | 不应照搬 |
|---|---:|---|---|---|
| [n8n](https://github.com/n8n-io/n8n) | 212k | 一句话定义产品，再列 Key Capabilities、Quick Start、资源与社区 | 产品价值、部署方式和生态规模在首屏内讲清；PR 标题规范可生成清晰变更记录 | n8n 使用 fair-code 许可，不能在知径选择标准开源协议后混用其表述 |
| [Dify](https://github.com/langgenius/dify) | 161.8k | Cloud / Self-hosting / Docs 快速入口；功能和 Docker Quickstart 紧随其后 | 用户路径短；贡献、安全、行为准则齐全；Release 包含升级和环境变量变化 | 复杂多服务部署结构不适合当前知径，不能为“看起来专业”而人为复杂化 |
| [LangChain](https://github.com/langchain-ai/langchain) | 150k | 极短定位、最小可运行代码、生态分层 | README 克制，先让开发者成功运行，再引导到生态文档 | 知径是完整产品，不应只展示 SDK 式代码而缺少真实界面 |
| [LobeHub](https://github.com/lobehub/lobehub) | 86.1k | 品牌标题、产品视频、多语言入口、功能叙事、自托管与社区 | 视觉门面和双语导航成熟；用用户旅程而非模块清单讲功能 | README 信息密度较高，知径首版不宜复制大量徽章和营销区块 |
| [Mem0](https://github.com/mem0ai/mem0) | 69.4k | 产品入口、Demo、研究与基准、Quickstart | 算法指标同时披露测试边界和可复现实验入口；PR 模板要求声明 AI 协助和真实测试 | 不能使用不可复现的算法数字或把内部实验结果包装成生产基准 |
| [Logseq](https://github.com/logseq/logseq) | 45.7k | privacy-first 定位、用户控制、下载、Roadmap、插件生态 | 与知径同属知识管理；强调隐私、长期可用和用户控制 | 知径当前是 Web 应用，不应暗示已经具备 Logseq 级别的跨平台与本地文件能力 |
| [Outline](https://github.com/outline/outline) | 41.4k | 真实产品图、托管版入口、自托管文档、架构文档 | 产品图和部署入口直接；开发者文档与用户文档分层 | Outline 使用 BSL，官方也明确其不是开源许可证；不能把 source-available 写成 open source |

这些项目反复出现的共同结构是：

1. **一句话价值主张**：说明谁使用、解决什么问题、产出什么，而不是罗列技术栈。
2. **真实产品证据**：首屏截图、短视频或可访问 Demo，优先于抽象架构图。
3. **最短成功路径**：Quickstart 控制在 3—6 条命令，先成功运行，再展开高级配置。
4. **分层文档**：README 负责导航；安装、架构、算法、安全、贡献细节进入 docs。
5. **明确项目状态**：稳定版、预览版、实验版和生产限制均直接写明。
6. **社区健康文件齐全**：LICENSE、CONTRIBUTING、CODE_OF_CONDUCT、SECURITY、Issue/PR 模板。
7. **Release 可升级**：除了功能清单，还说明 Breaking Changes、迁移、配置变化和安全修复。

## 3. 知径对外语言规范

### 3.1 推荐默认语言

- 根目录 `README.md`：英文为默认语言，便于全球搜索、引用和贡献。
- `README.zh-CN.md`：完整简体中文版本。
- 两份 README 顶部互相链接，不维护内容不一致的“摘要版翻译”。
- 代码、目录名、Issue/PR 模板和提交信息使用英文；面向中文用户的产品文档可以保留中文。

如果首发维护能力有限，可以先让 `README.md` 使用中文，但必须在第一屏提供英文一句话定位；长期方案仍建议英文默认、中文镜像。

### 3.2 推荐产品表达

| 场景 | 推荐写法 | 避免写法 |
|---|---|---|
| 英文一句话 | Turn AI conversations and documents into an evolving, source-linked knowledge graph. | A revolutionary AI-powered next-generation knowledge platform. |
| 中文一句话 | 把 AI 对话与文档沉淀为可持续演进、可追溯来源的知识图谱。 | 基于多模型与知识图谱技术赋能学习全过程。 |
| 核心差异 | AI proposes changes; you decide what becomes knowledge. | 全自动生成高质量知识库。 |
| 知识消化 | Convert selected conversations into reviewable graph and card updates. | 一键智能消化所有内容。 |
| 项目状态 | Public preview for local evaluation and demos; not yet a production multi-tenant service. | Enterprise-ready / production-ready（当前没有证据支持）。 |

语言风格统一采用：

- 先写用户结果，再写技术方法。
- 一句话只表达一个事实，使用主动语态。
- 用 `reviewable`、`source-linked`、`human-in-the-loop` 等可验证词，少用 `powerful`、`revolutionary`、`seamless`。
- 对算法指标同时给出数据集、运行条件、评价方法和复现入口。
- 不把“可配置多个模型”当成核心创新；突出知识消化、增量图谱变更、证据来源和人工审核。

## 4. GitHub 仓库第一屏设计

推荐顺序如下，详细模板见 [README 对外展示模板](./02-README对外展示模板.md)。

### 4.1 首屏内容

1. 知径 Logo 与项目名。
2. 中英文一句话定位。
3. 4—6 个克制徽章：Build、License、Release、Node、Docker/Deploy、Contributions welcome。
4. 入口：`Live Demo`、`Documentation`、`Quickstart`、`中文`、`Roadmap`。
5. 一张 16:9 真实产品主图或 20—45 秒无声循环演示。
6. 当前状态提示：Public Preview / Local-first / Not production multi-tenant。

项目已有 `public/brand/zhijing-social-card.png`，尺寸为 1200×630、约 194 KB，可直接作为 GitHub Social Preview 的首版素材。正式发布前应确认图中文字在深浅色分享卡片中均清晰。

### 4.2 README 主体

建议控制在以下结构：

```text
Hero / tagline / language / links / product media
Why Zhijing
How it works（4 步）
Core capabilities（5 项以内）
Quickstart
Architecture overview
Privacy and current limitations
Documentation map
Roadmap
Contributing / Security / License
```

README 不应承载：完整算法论文综述、部署运维手册、比赛材料、历史工作记录、全部环境变量、长篇测试日志。

### 4.3 产品画面规范

- 只使用真实产品截图，不使用与现有界面不一致的 AI 合成 UI。
- 第一张图展示“对话—知识消化审核—图谱/知识卡片”的核心差异，而不是通用聊天页。
- 推荐准备 4 张公开截图：
  1. 对话与资料输入；
  2. AI 生成可审核的知识变更；
  3. 知识图谱与知识卡片；
  4. 分享码导入或带来源问答。
- 使用公开样例数据，不出现真实用户名、API Key、内部域名、比赛账号或私人对话。
- 图片建议存放在 `docs/assets/screenshots/`；文件名用英文，如 `digest-review.png`。
- 每张图写清楚替代文本；PNG/WebP 单图尽量小于 800 KB。
- GitHub Social Preview 使用实色或经过验证的透明背景；GitHub 官方建议至少 640×320，1280×640 可获得更清晰展示。

## 5. 推荐的公开仓库结构

```text
.
├─ .github/
│  ├─ ISSUE_TEMPLATE/
│  │  ├─ bug_report.yml
│  │  ├─ feature_request.yml
│  │  └─ config.yml
│  ├─ workflows/
│  │  ├─ ci.yml
│  │  ├─ codeql.yml
│  │  └─ release.yml
│  ├─ PULL_REQUEST_TEMPLATE.md
│  └─ dependabot.yml
├─ app/                         # Web 工作台与 API
├─ db/                          # 数据模型与存储适配
├─ deploy/                      # 已脱敏的自托管说明
├─ docs/
│  ├─ getting-started/
│  ├─ architecture/
│  ├─ algorithms/
│  ├─ self-hosting/
│  ├─ security/
│  └─ assets/screenshots/
├─ examples/                    # 可公开的样例数据与演示
├─ public/                      # 品牌与运行时静态资源
├─ scripts/                     # 构建、质量与维护脚本
├─ tests/                       # 单元、契约、质量与 E2E
├─ AGENTS.md                    # 仅保留仓库级、可公开、可复现的 Agent 规则
├─ CHANGELOG.md
├─ CODE_OF_CONDUCT.md
├─ CONTRIBUTING.md
├─ LICENSE
├─ README.md
├─ README.zh-CN.md
├─ SECURITY.md
├─ SUPPORT.md
└─ THIRD_PARTY_NOTICES.md
```

### 5.1 文件分层原则

| 类型 | 处理方式 | 知径示例 |
|---|---|---|
| 产品运行必需 | 提交 | `app/`、`db/`、`public/`、锁文件、迁移文件 |
| 可复现质量证据 | 提交 | 测试代码、脱敏 fixture、评测脚本、基准方法说明 |
| 用户与贡献者文档 | 提交 | Quickstart、架构、算法、部署、贡献、安全 |
| 维护者内部材料 | 不公开或放私有仓库 | 比赛提交包、内部排期、开发接力记录、未公开路线图 |
| 本地运行数据 | 忽略 | `.env*`、`.dev.vars`、本地模型配置、日志、数据库卷 |
| 生成物 | 忽略 | `.next/`、`.vinext/`、`dist/`、`test-results/`、`tmp/` |
| Agent 临时工作区 | 默认忽略 | `.audit/`、`.codex-ppt-revision/`、`.codex-submission-review/` |

### 5.2 文档公开边界

建议把现有 `docs/` 先分为三类：

- **可直接整理为公开文档**：项目技术亮点、核心算法竞品分析、知识图谱算法升级、上下文工程、消化质量标注指南。
- **需要脱敏和改写后公开**：线上数据层设计、部署计划、共享模型测试模式、真实对话消化功能设计。
- **保留在私有空间**：比赛 PPT 交付包、提交材料、内部工作看板、开发接力记录、素材核验过程。

公开仓库中不保留“为什么某页 PPT 要这样改”“本地端口截图失败”等过程性信息；只保留对使用者、贡献者和研究复现真正有价值的结果。

### 5.3 Agent 文件

Dify、LobeHub、Mem0、n8n 等项目已经公开 `AGENTS.md` 或 Agent 专用目录，说明此类文件可以成为贡献规范的一部分。但知径只应公开：

- 仓库级编码、测试和文档约束；
- 可在他人环境复现的命令；
- 不依赖个人主目录或私有 Skill 的规则。

当前 `AGENTS.md` 中若包含 `~/.agents/...` 等本机路径，应改成仓库内说明或普通贡献规则后再公开。

## 6. 当前仓库发布差距审计

本节基于 2026-11-25 本地仓库只读盘点。

| 项目 | 当前状态 | 发布要求 | 优先级 |
|---|---|---|---:|
| Git 远程仓库 | 未配置 remote | 确定 GitHub owner/repo，公开前先在私有远程完成清理审查 | P0 |
| 文件纳管 | 27 个 tracked，70 个 untracked | 逐项决定提交/忽略/转私有，禁止直接 `git add .` 后公开 | P0 |
| 开源许可证 | 缺少 LICENSE | 明确选择标准开源许可并加入根目录 | P0 |
| 社区文件 | 缺 CONTRIBUTING、SECURITY、CODE_OF_CONDUCT、SUPPORT | 至少补齐贡献、安全和行为准则 | P0 |
| Issue / PR 模板 | 缺少 `.github/` | 添加结构化表单和 PR 验证清单 | P1 |
| 项目包名 | `site-creator-vinext-starter` | 改为 `zhijing` 或明确的包名 | P0 |
| `private: true` | 已设置 | 可保留，用于防止误发 npm；它不会阻止 GitHub 仓库公开 | P2 |
| README | 技术信息完整，但偏内部候选版说明 | 拆成英文门面、中文镜像和深层 docs | P0 |
| 社交预览 | 已有 1200×630 素材 | 复核文字、安全边距与品牌一致性后上传 GitHub Settings | P1 |
| 本地秘密 | `.env*` 等已忽略，tracked 中未发现 | 公开前仍需进行历史记录 secret scan | P0 |
| 临时目录与日志 | 本地存在多类未跟踪目录/日志 | 补充 `.gitignore`，清理公开包和 CI 上下文 | P0 |
| 版本体系 | package 仍为 `0.1.0`，无 CHANGELOG | 定义 `0.x` Public Preview 版本和 Release 模板 | P1 |
| 发布证据 | 测试较完整 | README 只展示稳定、可复现且有日期的核心门禁 | P1 |

## 7. 开源许可决策

公开前必须由项目所有者明确选择，建议在以下三条路线中决策：

### 路线 A：Apache License 2.0（默认推荐）

适合目标：最大化学习、二次开发、企业采用和生态集成，同时获得明确的专利授权条款。

- 优点：标准 OSI 开源许可，开发者和企业理解成本低。
- 代价：允许他人闭源商用，不能要求 SaaS 修改回馈。

### 路线 B：MIT

适合目标：以最短、最通用的规则最大化个人开发者使用、教学传播、二次开发和产品集成。

- 优点：标准 OSI 开源许可，条款简短，只要求保留版权和许可声明；允许商用、修改和再分发。
- 代价：允许他人闭源商用和提供闭源 SaaS；与 Apache-2.0 相比，没有同等明确的专利授权和专利诉讼终止机制。

### 路线 C：AGPL-3.0

适合目标：希望公开网络服务的修改版本也提供对应源代码。

- 优点：对网络部署的衍生修改有更强回馈要求。
- 代价：部分企业采用意愿较低，贡献和依赖兼容需要更谨慎。

如果选择限制多租户、禁止竞品托管、保留前端 Logo 等条款，这属于 source-available / fair-code 路线，不应继续对外称为标准“开源项目”。Outline 的 BSL 页面明确说明其不是开源许可证；Dify 和 n8n 也有各自的附加商业边界，不能直接复制其协议文本。

`THIRD_PARTY_NOTICES.md` 不能替代项目自身 LICENSE。选定协议前应确认字体、模型、图片、预制内容、OCR 数据和依赖的再分发条款。

## 8. 发布流程

### Phase 0：公开安全线

- [ ] 确认代码、设计、Logo、样例数据的著作权归属。
- [ ] 选择 LICENSE；完成第三方素材与依赖再分发复核。
- [ ] 对当前文件和完整 Git 历史做 secret scan。
- [ ] 删除或迁移比赛材料、内部工作看板、日志、真实用户数据和部署敏感信息。
- [ ] 修改包名，清理模板项目遗留品牌与注释。
- [ ] 从干净 clone 验证 `pnpm install --frozen-lockfile`、测试和构建。

### Phase 1：仓库门面

- [ ] 建立英文 `README.md` 和中文 `README.zh-CN.md`。
- [ ] 录制 20—45 秒核心流程演示；准备 4 张真实截图。
- [ ] 添加 Quickstart、架构图、隐私边界和当前限制。
- [ ] 设置 About 描述、网站、Topics 和 Social Preview。
- [ ] 建立公开 Demo；无法稳定提供时写明本地运行，不放失效链接。

### Phase 2：社区与质量

- [ ] 添加 CONTRIBUTING、CODE_OF_CONDUCT、SECURITY、SUPPORT。
- [ ] 添加 Bug、Feature、Documentation Issue Forms 和 PR 模板。
- [ ] 建立 `good first issue`、`help wanted`、`bug`、`enhancement`、`documentation`、`security` 标签。
- [ ] CI 至少执行 lint、typecheck、核心单元测试、构建和必要 E2E。
- [ ] 启用 Dependabot alerts；条件允许时启用 CodeQL、secret scanning 和 private vulnerability reporting。

### Phase 3：首个公开 Release

- [ ] 使用 `v0.1.0` 或更符合实际成熟度的 `v0.x` 标签，不直接发布 `v1.0.0`。
- [ ] Release 包含 Highlights、Screenshots、Install、Breaking Changes、Known Limitations、Checksums/Artifacts。
- [ ] 在 Release 中说明升级路径、配置变化和数据库迁移。
- [ ] 发布后从全新环境复测下载、安装、启动、核心流程和卸载/清理。

发布前逐项验收使用 [发布前检查清单](./03-发布前检查清单.md)，版本与社区文案使用 [Release 与社区运营模板](./04-Release与社区运营模板.md)。

## 9. GitHub 页面设置

### About

推荐描述：

> Turn AI conversations and documents into an evolving, source-linked knowledge graph with human-reviewed updates.

推荐 Topics（不超过 20 个）：

```text
knowledge-graph
knowledge-management
ai-learning
llm
rag
human-in-the-loop
conversation-memory
knowledge-base
local-first
react
typescript
self-hosted
```

### 建议启用

- Issues、Discussions、Releases。
- Private vulnerability reporting。
- Dependabot alerts 和 security updates。
- Branch protection：PR 合并、必需状态检查、禁止 force push。
- Squash merge；PR 标题遵循 Conventional Commits，以便生成 Changelog。
- GitHub Actions 最小权限，固定第三方 Action 的 commit SHA。

### 建议暂缓

- 在维护能力不足时开放大量 Discussions 分类。
- 未建立响应机制前承诺 SLA。
- 未验证部署脚本前发布一键部署按钮。
- 用 Star、Fork、下载量等动态徽章堆满第一屏。

## 10. 维护节奏与指标

### 维护节奏

| 周期 | 动作 |
|---|---|
| 每个 PR | 检查测试证据、截图、文档、Breaking Change 和安全影响 |
| 每个 Release | 更新 CHANGELOG、升级说明、已知限制、截图和版本支持范围 |
| 每月 | 清理 stale Issue、补充 good first issue、验证 Quickstart |
| 每季度 | 重新检查依赖、许可证、文档链接、Demo、Social Preview 和同类项目表达 |

### 不以 Star 为唯一目标

优先观察：

- README → Quickstart 的成功率；
- 新环境首次运行耗时；
- Issue 是否包含可复现信息；
- PR 首次通过 CI 的比例；
- 文档失效链接与安装失败数；
- Release 后回滚、迁移和安全问题；
- 外部贡献者的重复贡献率。

## 11. 参考资料

### 对标项目

- [Dify repository](https://github.com/langgenius/dify)；[Dify CONTRIBUTING](https://github.com/langgenius/dify/blob/main/CONTRIBUTING.md)；[Dify Releases](https://github.com/langgenius/dify/releases)
- [LobeHub repository](https://github.com/lobehub/lobehub)；[LobeHub CHANGELOG](https://github.com/lobehub/lobehub/blob/canary/CHANGELOG.md)
- [n8n repository](https://github.com/n8n-io/n8n)；[n8n CONTRIBUTING](https://github.com/n8n-io/n8n/blob/master/CONTRIBUTING.md)；[n8n PR title convention](https://github.com/n8n-io/n8n/blob/master/.github/pull_request_title_conventions.md)
- [LangChain repository](https://github.com/langchain-ai/langchain)
- [Mem0 repository](https://github.com/mem0ai/mem0)；[Mem0 PR template](https://github.com/mem0ai/mem0/blob/main/.github/PULL_REQUEST_TEMPLATE.md)
- [Logseq repository](https://github.com/logseq/logseq)
- [Outline repository](https://github.com/outline/outline)；[Outline license](https://github.com/outline/outline/blob/main/LICENSE)

### GitHub 官方规范

- [Best practices for repositories](https://docs.github.com/en/repositories/creating-and-managing-repositories/best-practices-for-repositories)
- [Creating default community health files](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file)
- [About issue and pull request templates](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/about-issue-and-pull-request-templates)
- [Licensing a repository](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository)
- [Classifying a repository with topics](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics)
- [Customizing the social media preview](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/customizing-your-repositorys-social-media-preview)

## 12. 文档维护记录

| 日期 | 变更 | 维护者 |
|---|---|---|
| 2026-11-25 | 首版：完成高 Star 项目调研、知径仓库差距审计与发布流程设计 | Codex |


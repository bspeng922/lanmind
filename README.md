# 智域协同（LanMind）

> 当前工程版本：**v0.2.6** · [最新安装包](https://github.com/bspeng922/lanmind/releases/latest) · Tauri 2 · React 19 · SQLite · Windows / macOS / Linux · [MIT License](LICENSE)

[核心能力](#核心能力概览) · [适用场景](#适用场景) · [界面预览](#界面预览) · [功能说明](#核心功能) · [产品架构](#产品架构) · [下载安装](#下载安装) · [本地构建与测试](#快速上手与开发构建) · [技术文档](#深入技术文档与项目规范)

智域协同（LanMind）是一款面向办公室、项目现场与隔离内网团队的**本地优先（Local-First）**去中心化协作桌面应用。它将工作区、项目、任务排期、桌面日历挂件、Wiki 知识库、局域网即时通讯、离线光学传输、加密密码库及 AI 智能体集中在一个跨平台客户端中，成员之间通过局域网直接同步数据，不依赖中心业务服务器。

每台设备都在本机 SQLite 中独立持久化业务数据。离线状态下仍可查看和编辑个人与已同步项目任务；设备回到同一局域网后，节点通过签名与加密通道自动交换授权范围内的增量变更。需要智能对话、自然语言建任务、文本润色或工作汇报时，可按需接入 Ollama、vLLM、SGLang、OpenAI 或 Anthropic 兼容模型服务。

---

## 核心能力概览

| 能力域 | 核心支持 |
| --- | --- |
| **任务与多维排期** | 列表、看板、月/周/日历、7/14 天时间线四视图；P1-P4 优先级、项目自定义状态、独立子任务与检查清单、结构化循环规则、多维筛选与 30 天任务回收站 |
| **桌面日历与快捷入口** | 跨平台桌面底层钉附、月历/3 日日程流双模式、农历节气调休、自定义透明度与液态玻璃效果、独立快速录入浮窗、`Ctrl/Cmd+K` 全局命令面板 |
| **Wiki 知识库** | 多级嵌套页面树、即时编辑与源码模式切换、实时标题大纲、LaTeX 公式与 Mermaid/PlantUML 图表、AI 划词/全文润色、历史版本对比、带附件 ZIP 导出与受控网页分享 |
| **局域网 P2P 与通讯** | 自动发现局域网节点并建立加密增量同步；全员广播、项目频道、群组与单聊；1 MiB 分块加密传输与实时共享目录；`@` 提醒、引用回复、任务引用与桌面截图涂鸦 |
| **AI 工作台与汇报** | 多模型连接与用途路由、流式回答与分支切换、结构化追问卡片、工作区/文件 Agent、受限 JS 脚本与定时只读任务、AI 日/周/月/季/年报及 16:9 PPTX 导出 |
| **离线安全工具集** | 光学文件传输（Zstd + AES-256-GCM + RaptorQ 动态二维码与离线 PWA 接收器）、独立密码库（Argon2id + XChaCha20-Poly1305、Ed25519 SSH 密钥与密文分享）、应用锁 |
| **主题与开放扩展** | 暗色（深蓝星空）/亮色（钛白明亮）/跟随系统、全局液态玻璃开关与可换应用图标；内置 Streamable HTTP MCP Server（25 项工具）、外部 MCP Client 及 `.lmpk` 网页插件中心 |

---

## 适用场景

- **同网络小型团队协同**：在同一办公室或园区局域网内开箱即用，无需搭建和运维中心服务器。
- **隔离内网与数据合规环境**：业务数据、AI 会话与凭据全量保存在本机，支持物理隔离下的单向光学文件传输。
- **跨设备交付与现场支持**：断网现场可继续处理任务与文档，恢复局域网连接后自动对齐增量日志。
- **高效汇报与沉淀**：基于真实任务记录自动提炼周期成果、风险阻塞与下周计划，一键生成汇报正文或 16:9 PPTX。

---

## 界面预览

以下界面由内置预览夹具在 1440×900 分辨率下直接渲染生成，覆盖主工作区、暗色/亮色双主题及液态玻璃样式。

### 工作台与多维排期

#### 1. 看板视图（Kanban Board）
按状态组或项目自定义状态自动成列，支持拖拽流转、工作项编号与项目色标、负责人头像、标签与优先级展示。

![看板视图](docs/images/01_kanban_view.png)

#### 2. 现代任务卡片与列表视图（Task Cards & List View）
支持标准/紧凑密度记忆；卡片内联展开格式化正文、提前提醒、循环规则、独立子任务、检查事项与本地附件清单。

![现代任务卡片与列表视图](docs/images/02_tasks_list.png)

#### 3. 月度日历排期（Calendar Schedule）
集中呈现月/周/日维度的任务到期节点、循环任务未来排期，并融合中国农历、二十四节气与法定节假日角标。

![月度日历排期](docs/images/03_calendar_view.png)

#### 4. 时间线视图与钛白明亮主题（Timeline View · Light & Liquid Glass）
支持 7/14 天跨度切换、跨期起止进度条、状态着色、休息日底纹、未排期任务区，以及钛白明亮主题与全局液态玻璃渲染效果。

![时间线视图与钛白明亮主题](docs/images/13_timeline_view.png)

#### 5. 半透明桌面日历挂件（Desktop Calendar Widget）
独立透明窗口常驻桌面底层，支持月历与 3 日日程流切换、自定义透明度与底色、农历节气、当天待办勾选以及双击单元格快捷录入。

![半透明桌面日历挂件](docs/images/06_desktop_calendar.png)

#### 6. 任务回收站与防误删保护（Task Recycle Bin）
删除任务前提供安全确认（可选择保留子任务或一并移入），删除记录在回收站保留 30 天，支持按项目/关键词筛选、只读详情预览、单项恢复与整组级联恢复。

![任务回收站与防误删保护](docs/images/12_task_recycle_bin.png)

### 知识库、AI 智能体与汇报

#### 7. Wiki 知识库与版本历史（Wiki Knowledge Base）
多级页面树与标签管理，支持即时所见即所得编辑与 Markdown 源码切换、全宽/居中阅读、实时标题大纲、历史版本差异恢复、AI 文本润色与带附件的 ZIP 归档导出。

![Wiki 知识库与版本历史](docs/images/09_wiki_knowledge_base.png)

#### 8. 多模型智能体与 AI 追问交互（AI Agent Workspace）
支持流式增量输出、多轮会话检索与分支切换；面对复杂指令时可发起结构化追问卡片（分组单选/多选、补充说明合并提交），并可将结果一键转为任务或 Wiki。

![多模型智能体与 AI 追问交互](docs/images/10_ai_agent_workspace.png)

#### 9. AI 工作汇报工作室（AI Report Studio）
按日/周/月/季/半年/年自动汇总周期内任务事实与完成度指标，调用大模型生成结构化汇报正文，并支持选择或导入自定义主题导出 16:9 PPTX 演示文档。

![AI 工作汇报工作室](docs/images/04_report_studio.png)

### 局域网协作、离线传输与安全

#### 10. 局域网即时通讯（LAN Chat）
在同一局域网内进行全员广播、项目频道、自定义群组与点对点沟通；支持按组织树分组显示在线节点、引用回复、`@` 成员提醒、任务链接引用与加密文件传输。

![局域网即时通讯](docs/images/07_lan_chat.png)

#### 11. 光学文件传输（Optical Air-Gap Transfer）
面向物理隔离与无网环境，在本地完成 Zstandard 分块压缩、可选 AES-256-GCM 加密与 RaptorQ 前向纠错编码并循环播放动态二维码，接收端通过摄像头、图片或录像单向还原文件。

![光学文件传输](docs/images/08_optical_transfer.png)

#### 12. 独立密码库插件（Password Vault）
本机跨工作区的个人零知识加密凭据库（Argon2id + XChaCha20-Poly1305），支持登录记录与 Ed25519/RSA SSH 密钥管理、多级目录、密码生成器、恢复密钥、`.lmvault` 备份及一对一聊天密文分享。

![独立密码库插件](docs/images/14_password_vault.png)

### 系统配置与工作区隔离

#### 13. 系统全域配置与模型中心（Settings & AI Providers）
统一管理基础偏好、主题与液态玻璃、快捷键、功能与插件启停、数据导入/导出/附件资源检查、多模型供应商（Ollama / vLLM / SGLang / OpenAI / Anthropic / 生图模型）、Skills、MCP 与定时任务。

![系统全域配置与模型中心](docs/images/05_llm_settings.png)

#### 14. 组织架构与工作区隔离管理（Workspace Settings）
支持多工作区独立存储与凭据隔离、多级组织架构树维护（一键展开/折叠），以及工作区成员角色分配（所有者/管理员/成员/访客）与跨模块成员联动。

![组织架构与工作区隔离管理](docs/images/11_workspace_settings.png)

---

## 核心功能

### 任务管理与循环排期
- **分层状态与优先级**：支持 `P1`–`P4` 优先级与项目自定义状态。状态归入 `backlog`（待办池）、`unstarted`（未开始）、`started`（进行中，含独立的「阻塞」状态）、`completed`（已完成）和 `cancelled`（已取消）五组，支持个人任务区与项目级独立状态配置。
- **富信息卡片与详情**：支持起止排期、具体时刻、提前提醒、标签、独立子任务（单层父子关系）、内联 Markdown 检查清单、本地附件与引用评论及操作动态分页。
- **多视图与组合筛选**：支持列表、看板、日历（月/周/日）和时间线（7/14 天）；按优先级、状态、日期、标签、负责人与项目多选筛选（同维度取「或」、跨维度取「且」），并按个人范围或项目独立记忆视图偏好。
- **结构化循环任务**：支持按天、每 N 天、每周指定星期几、每 N 周、每月指定日期（月末自动对齐）、每 N 月、每年指定月日和每 N 年执行；可绑定本地执行时刻与提前提醒，完成当期后自动推进下一期，逾期多期时不堆积历史周期。
- **安全删除与任务副本**：支持完整复制任务（保留正文、标签、附件与排期，重置状态与检查项）；删除确认框明确展示受影响子任务处理方式，移入任务回收站保留 30 天，支持单项及整组恢复。
- **数据导入、导出与附件维护**：支持版本化 LanMind 任务归档（JSON，支持多项目与附件导出）、CSV/普通 JSON 批量事务导入（失败整批回滚）、近 50 次导出历史记录，以及「附件资源」中心统一扫描缺失、待同步与未引用附件。

### 桌面日历挂件与系统级效率工具
- **跨平台桌面底层钉附**：
  - **Windows**：通过 Win32 Shell Window 归属机制固定于桌面层，`Win + D` 显示桌面不隐藏、不遮挡普通应用窗口。
  - **macOS**：通过 Cocoa 运行时绑定 `kCGDesktopWindowLevel` 壁纸层并跨 Spaces 常驻，进入调整/交互模式时临时浮升。
  - **Linux**：使用 `set_always_on_bottom(true)` 与跳过任务栏策略。
- **双模式与视觉定制**：支持月视图与精简 3 日日程流；融合农历月日、二十四节气、传统与法定节假日及调休角标；支持「跟随应用主题」或「自定义颜色」与透明度调节，开启全局液态玻璃时启用背景模糊与高光边框。
- **轻量交互**：支持鼠标穿透、拖拽定位记忆、右键快捷菜单，以及双击日期单元格弹出轻量待办录入窗（`Enter` 保存、`Esc` 退出，支持本地双语速记解析与 AI 解析）。
- **全局命令面板与速记窗**：`Ctrl/Cmd+K` 全局检索任务、项目、Wiki、AI 会话与快捷动作；全局快捷键可独立唤醒无边框 `quick-add` 窗口，主窗口隐藏在托盘时仍可快速记录。

### 工作区、项目与 Wiki 知识库
- **多工作区强隔离**：每个工作区拥有独立的同步边界与本地密钥；切区后旧上下文请求与外部授权即时失效；本地组织树与成员部门映射仅保留在本机，支持一键展开/折叠。
- **项目发现与权限**：局域网内可发现并申请加入协作项目，由项目管理员审批（无全局中心管理员）；项目任务可全员共享或限制为仅创建者与负责人可见，支持项目归档与所有权转让。
- **Wiki 知识库**：支持嵌套页面树、全文搜索、Markdown 即时编辑与源码切换、实时标题大纲、LaTeX 公式、Mermaid/Flowchart/PlantUML/Markmap/ECharts 图表、可折叠代码高亮块、AI 划词/全文润色与差异采纳、历史版本对比、未发布草稿保护、页面评论与带 `assets/` 的 ZIP 批量导出。

### 局域网 P2P 协作与即时通讯
- **零服务器发现与加密同步**：通过 UDP 广播/组播（端口 `45991`）发现节点，同工作区 v6 节点通过设备签名握手建立加密 TCP 会话，按权限分页拉取增量操作日志并在断线后从已确认游标续传；离线成员保留身份与指派关系。协作设备请一起升级并先完成备份。旧版未签名日志仅保留在本机，缺少大小或摘要的旧聊天文件需要重新发送。
- **局域网即时通讯**：支持全员广播、项目频道（随项目成员自动同步）、自定义群组与点对点单聊；支持群公告置顶与已读回执、消息引用、转发、会话内分页搜索、桌面截图涂鸦标注、`@` 成员与任务引用，以及一键将聊天消息转为任务。
- **分块文件与实时共享目录**：聊天文件采用 1 MiB 分块、断点续传、SHA-256 校验和 ChaCha20-Poly1305 加密；成员间可在当前工作区内开放只读或只增可写的本机共享目录，支持目录层级下载、单文件最大 2 GB 与中断续传。

### AI 工作能力与工作汇报
- **多供应商与模型管理**：支持维护多条 Ollama、vLLM、SGLang、OpenAI 兼容、Anthropic 兼容及 OpenAI 兼容生图连接；按用途（对话、Agent、快速解析、汇报）分别指定默认模型；支持在线模型发现、聊天/原生工具调用测试，密钥通过系统凭据存储保护。
- **对话、生图与结构化追问**：多轮会话保存在本机 SQLite（不参与局域网同步），支持停止、重新生成、回答分支切换与检索；使用通过工具测试的对话模型可直接触发文生图并本地保存下载；Agent 在需求不明确时可主动发起结构化追问卡片，回复可一键转化为任务或 Wiki。
- **工作区/文件 Agent 与自动化**：挂载业务工具、Skills 与外部 MCP 工具；授权目录读取/创建与文件写入需显式审批，支持冲突检查与加密备份恢复；支持从 PDF/DOCX/XLSX 提取文本并导出 TXT/Markdown/CSV/JSON/DOCX/XLSX；内置沙箱 JS 脚本与一次性/每小时/每天/每周只读定时任务。
- **AI 汇报与 PPTX 导出**：基于真实任务数据生成日/周/月/季/半年/年报，一键规划并导出 16:9 `.pptx` 演示文稿，支持内置或自定义 JSON 主题模板。

> Agent 工具调用依赖模型通过当前部署的原生工具测试；文档处理不包含 OCR、图像理解或原 Office 复杂排版的保真编辑。能力边界详见 [模型连接与 Agent](docs/ARCHITECTURE.md#模型连接与-agent)。

### 光学文件传输、密码库、插件与 MCP
- **光学文件传输（LMFT/1）**：将文件经过 Zstandard 分块压缩、可选 AES-256-GCM 加密与 RaptorQ 前向纠错编码后，以动态黑白二维码播放；支持摄像头实时扫描及图片/录像导入解码，接收进度支持持久保存与断点恢复，并附带可独立部署的离线 PWA 接收器；协议细节见 [LMFT/1 协议规格](docs/OPTICAL_TRANSFER_PROTOCOL.md)。
- **内置密码库（Vault）**：随客户端发布并可独立启停；主密码经 Argon2id 派生密钥并配合 XChaCha20-Poly1305 加密本地快照，提供一次性恢复密钥、30 秒剪贴板自动清理、密码生成器、Ed25519/RSA SSH 密钥、30 天回收站、`.lmvault` 加密备份、Bitwarden/CSV 导入及一对一聊天密文分享；详见 [密码库手册](docs/password-vault.md)。 表格查看版 CSV 仅含名称、用户名与文件夹，并将单元格按文本处理。完整 CSV 含明文密码，需妥善保管。
- **网页插件与局域网插件中心**：支持导入签名 `.lmpk` 包或源码/静态网页 ZIP，并通过局域网插件市场分发；插件运行在独立受限 WebView 中，按工作区申请任务、Wiki、AI 对话、桌面通知及双人局域网会话权限；详见 [网页插件与局域网插件中心](docs/web-plugins.md)。
- **MCP 双向接入**：内置 Streamable HTTP **MCP Server**（新配置默认仅本机访问，可开启局域网访问，默认端口 `45992`，提供 19 项只读 + 6 项写入工具，使用 256-bit Bearer Token 鉴权并绑定启停时工作区上下文）；内置 **MCP Client** 可在 AI 设置中以表单或 JSON 方式接入外部 Streamable HTTP 或可信 stdio 服务；详见 [MCP 接入手册](docs/MCP.md)。
- **网页任务访问与桌面应用锁**：支持在本地启停只读/鉴权网页任务伺服（`web_server.rs`）；应用锁支持设置空闲自动锁定时间并同步锁定所有辅助窗口。

---

## 产品架构

智域协同将交互界面、桌面运行时、SQLite 持久化、P2P 网络与扩展运行时打包在同一跨平台客户端内，无需独立中心业务服务器：

```text
┌──────────────────────── 桌面客户端 (Windows / macOS / Linux) ───────────┐
│                                                                        │
│  任务工作台 / 看板 / 日历 / 时间线 / Wiki / 聊天 / 光学传输 / 密码库 / AI │
│                    │                                                   │
│                    ▼                                                   │
│  桌面核心与扩展运行时 (Tauri 2 · Rust)                                  │
│  窗口生命周期 · 托盘 · 快捷键 · 应用锁 · 权限校验 · MCP 服务 · Web 伺服   │
│          │                                        │                    │
│          ▼                                        ▼                    │
│  SQLite 本地数据库                         局域网 P2P 加密通信          │
│  工作区隔离 · 业务数据 · 增量操作日志       UDP 发现 · 同步 · 聊天 · 共享 │
└──────────┬────────────────────────────────────────┬────────────────────┘
           │                                        │
           │ 签名加密增量同步                        │ 按需调用
           ▼                                        ▼
      其他 LanMind 节点                 Ollama / vLLM / SGLang / OpenAI / Anthropic
```

| 层级 | 技术与位置 | 职责 |
| --- | --- | --- |
| **渲染层** | React 19、TypeScript、Vite、Tailwind CSS v4，`lanmind/src/` | 工作台、多视图排期、Wiki、AI 工作台、聊天、主题/液态玻璃与汇报工作室 |
| **业务接口** | `lanmind/src/services/api.ts`、`components/ai/aiClient.ts` | 封装工作区上下文与 Tauri IPC；网页任务页回退至 Rust HTTP API |
| **桌面组合根** | Tauri 2、Rust，`lanmind/src-tauri/src/lib.rs` | 命令注册、窗口管理、托盘、快捷键、通知、Web 伺服与 MCP Server |
| **本地数据层** | SQLite，`lanmind/src-tauri/src/db.rs` | 本地持久化、事务、权限过滤、风险扫描、汇报数据集与增量操作日志 |
| **AI 运行时** | `lanmind/src-tauri/src/ai_*.rs` | 多模型路由、消息链与分支、工具调用循环、审批、文件/JS 沙箱、MCP Client 与调度 |
| **网络与共享层** | UDP / TCP，`lanmind/src-tauri/src/network.rs`、`shared_files.rs` | 节点发现、签名握手、加密增量同步、聊天、分块文件与实时共享目录 |
| **插件体系** | `lanmind/plugins/`、`lanmind/src-tauri/src/plugins/` | 预装插件（光学传输、密码库）与 `.lmpk` 网页插件沙箱、市场与局域网会话 |
| **共享契约** | `lanmind/src/types.ts`、`lanmind/src-tauri/src/models.rs` | TypeScript 与 Rust 两端统一的 camelCase JSON 数据结构 |

---

## 下载安装

从 [GitHub Releases](https://github.com/bspeng922/lanmind/releases/latest) 下载适用于你的系统和架构的安装包。也可从 [历史版本](https://github.com/bspeng922/lanmind/releases) 选择指定版本，或按下方说明从源码构建。

| 平台 | 推荐安装包 | 说明 |
| --- | --- | --- |
| **Windows (x64)** | `_x64-setup.exe` | NSIS 安装向导，适合个人桌面安装 |
| **Windows (x64)** | `_x64_zh-CN.msi`、`_x64_en-US.msi` | 中英文 MSI 安装包，适合内网批量静默部署 |
| **Linux (x86_64)** | `_amd64.deb` | 适用于 Ubuntu / Debian 发行版 |
| **Linux (x86_64)** | `_amd64.AppImage` | 免安装便携运行 |
| **Linux (x86_64)** | `.x86_64.rpm` | 适用于 Fedora / RHEL 系发行版 |
| **macOS（Apple 芯片 / Intel）** | `_aarch64.dmg`、`_x64.dmg` | 选择对应架构的镜像，将应用拖入“应用程序” |

> 升级前请先完全退出正在运行的应用并备份完整应用数据目录（含 SQLite 数据库与加密密钥）。v0.2.5 及更早版本需手动下载安装。局域网协议 v6 与 v5 不互通，请协调升级同一工作区的所有设备。应用启动后会自动完成工作区、任务状态与 AI 配置迁移；兼容边界见 [架构说明](docs/ARCHITECTURE.md)，发版流程见 [发布指南](RELEASE.md)。

### 应用内更新

带更新公钥的桌面版在主窗口解锁后自动检查 GitHub 正式版，并在后台下载当前系统对应的安装包。支持 Windows x64（NSIS、MSI）、macOS（Apple 芯片或 Intel）及 Linux x86_64 AppImage。使用 DEB、RPM 时请通过系统包管理器升级。

下载时显示进度，验签通过后提示新版本。保存编辑内容并完成文件传输，再选择「安装并重启」。选择「稍后提醒」可从「设置 → 关于」重新打开提示。GitHub 不可达或没有可用的更新清单时，更新入口自动隐藏，恢复联网后重试。应用不显示安装向导，系统可能要求授权写入受保护的安装位置。

### macOS 首次打开

将 LanMind 拖入「应用程序」后，首次打开时，macOS 可能提示 Apple 无法验证 LanMind。确认安装包来自 LanMind 官方 GitHub Releases 后，可按以下步骤打开。

1. 在「应用程序」中打开 LanMind。出现「未打开“LanMind”」提示时，点击「完成」。

   ![macOS 首次打开 LanMind 时的验证提示与「完成」按钮](docs/images/macos-lanmind-first-launch.png)

2. 打开「系统设置 → 隐私与安全性」，向下滚动到「安全性」。找到 LanMind 的拦截记录，点击「仍要打开」。

   ![macOS 隐私与安全性中的 LanMind 拦截记录与「仍要打开」按钮](docs/images/macos-lanmind-open-anyway.png)

3. 在再次出现的提示中确认打开。系统要求验证身份时，按提示完成。

参见 [Apple 支持：在 Mac 上安全地打开 App](https://support.apple.com/zh-cn/102445)。

---

## 快速上手与开发构建

### 环境要求

- **通用工具**：Node.js 22+ 与 Rust stable（2021 edition）
- **Windows**：Visual Studio C++ 生成工具（MSVC）与 WebView2 Runtime
- **macOS**：Xcode 命令行工具（`xcode-select --install`）
- **Linux（Ubuntu / Debian）**：
  ```bash
  sudo apt-get update && sudo apt-get install -y \
    build-essential pkg-config libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
    librsvg2-dev patchelf libssl-dev libxcb1-dev libxcb-randr0-dev libxrandr-dev \
    libdbus-1-dev libpipewire-0.3-dev libspa-0.2-dev libwayland-dev libgbm-dev \
    libdrm-dev libegl-dev libegl1-mesa-dev libclang-dev
  ```

### 本地启动与打包

进入工程目录 `lanmind/` 安装依赖：

```bash
cd lanmind
npm ci
```

**Windows：**

```powershell
npm run desktop        # 启动桌面端开发模式（Tauri 2 + Vite 热重载）
npm run desktop:build  # 本地打包 Windows 安装包（NSIS .exe 与 .msi）
```

**macOS / Linux：**

```bash
npm run desktop:unix        # 启动桌面端开发模式
npm run desktop:build:unix  # 本地构建安装包（.dmg / .app / .deb / .AppImage / .rpm）
# 或直接执行: bash scripts/build-desktop.sh
```

### 测试、质量检查与截图生成

首次运行 Playwright 浏览器回归前，请在 `lanmind/` 中执行 `npx playwright install chromium`：

```bash
npm run check:i18n          # 生成并校验中英文语言资源
npm run lint:all            # TypeScript 常规检查与生产代码 strict 检查
npm test                    # 运行 src、plugins 与 scripts 下的全部单元测试
npm run test:i18n           # 国际化、日期格式与双语速记解析测试
npm run test:optical        # 光学传输核心编码/纠错与容量测试
npm run test:task-content   # 任务正文、链接、检查项与副本测试
npm run test:ai-questions   # AI 追问解析、选择提交与交互测试
npm run test:plugins        # 插件清单、打包签名与运行时测试
npm run build               # 构建前端与离线光学接收端生产资源
npm run check:bundles       # 校验主入口、网络页与接收端的首次 JS gzip 上限
npm run test:theme          # 运行 Playwright 主题与界面回归用例
npm run test:optical:browser # 离线接收端、manifest 与 Service Worker 测试
npm run screenshots:generate # 重新生成 docs/images 中的界面预览截图
cd src-tauri && cargo test --locked --lib  # Rust 数据层、工作区、P2P、MCP、Vault 与 AI 测试
```

> 浏览器测试夹具仅用于验证界面渲染与前端交互，不能替代桌面 SQLite、局域网 P2P 与真实推理服务的联调验收；完整测试指南见 [测试与验证手册](docs/TESTING.md)。

### 自动云端构建（GitHub Actions）

仓库内置多平台发版流水线 [`.github/workflows/release.yml`](.github/workflows/release.yml) 与质量检查流水线 [`.github/workflows/quality.yml`](.github/workflows/quality.yml)：

- 完成版本核对与测试验收后推送新的 `v<version>` 标签（不可重复创建或覆盖已有标签），详细规范见 [发布指南](RELEASE.md)；
- Release 流水线并行构建 Windows、macOS 及 Linux 安装包，统一发布签名、更新包和 `latest.json`。打标签前按发布指南配置更新签名。

---

## 深入技术文档与项目规范

- [版本发布指南](RELEASE.md)：发版前检查清单、多平台本地打包与 GitHub Actions 发布流程
- [架构设计说明](docs/ARCHITECTURE.md)：数据模型、P2P 传输边界、同步语义、WebView 兼容与桌面生命周期
- [功能与插件开发规范](docs/feature-modules.md)：模块边界、启停生命周期、国际化与跨窗口同步规范
- [插件开发教程](docs/plugin-development.md)：以密码库为例说明源码集成预装插件的完整结构
- [网页插件与局域网插件中心](docs/web-plugins.md)：`.lmpk` 签名打包、局域网发现与安装、网页 SDK 与运行隔离
- [测试与验证手册](docs/TESTING.md)：单元测试、多节点联调、原生桌面回归与安全审计命令
- [LMFT/1 协议规格](docs/OPTICAL_TRANSFER_PROTOCOL.md)：二维码分包格式、压缩、AES-256-GCM 加密与 RaptorQ 校验规范
- [MCP 局域网生态](docs/MCP.md)：MCP Server 工具列表与外部 MCP Client 配置及安全边界
- [密码库手册](docs/password-vault.md)：主密码派生、加密快照存储、备份恢复、SSH 密钥与一对一分享
- [主题与排版维护](lanmind/src/styles/themes/README.md)：亮暗主题、液态玻璃样式、共享排版与组件语义变量
- [仓库忽略规则](.gitignore)：本地构建产物、SQLite 数据、凭据与临时文件约束

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。

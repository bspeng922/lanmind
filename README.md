# 智域协同（LanMind）

> 项目版本：v0.2.5 · Tauri 2 · React 19 · SQLite

智域协同是一款面向办公室、项目现场和隔离内网团队的本地优先协作桌面应用。它把工作区、项目、任务、Wiki、AI 助手、沟通、文件传输和桌面日历集中在一个跨平台（Windows / macOS / Linux）客户端中，通过局域网直接连接团队成员，不依赖中心业务服务器。

每台设备都保存自己的本地数据。即使暂时离线，成员仍可查看和维护已有任务；设备重新出现在局域网后，应用会继续交换授权范围内的增量变更。需要智能对话、任务解析、文件处理或工作汇报时，可以按需连接 Ollama、vLLM、SGLang 或 OpenAI、Anthropic 兼容模型服务。

## 适用场景

- 同一办公室或园区网络内的小型团队协作
- 无法使用公有云、需要本地保存业务数据的内网环境
- 临时项目组、交付现场和跨设备任务协同
- 希望把任务事实快速整理成日报、周报、月报和汇报 PPT 的团队

---

## 界面预览

以下为核心界面预览，覆盖任务卡片、Wiki 知识库、多模型智能体追问、组织架构及任务回收站等模块。

### 1. 看板视图（Kanban Board）
直观的泳道化卡片流转、优先级标记、协同成员与实时局域网节点在线感知。

![看板视图](docs/images/01_kanban_view.png)

### 2. 现代任务卡片与列表视图（Task Cards & List View）
卡片支持标准/紧凑密度，展示编号、自定义状态、优先级、负责人、起止排期、提前提醒与任务进度条；支持独立子工作项、检查清单与本地附件的内联展开与快速打卡，按工作区与项目记忆显示偏好。

![现代任务卡片与列表视图](docs/images/02_tasks_list.png)

### 3. 半透明桌面日历挂件（Desktop Calendar Widget）
独立半透明桌面挂件窗口，支持贴附桌面底层（Pinned to Desktop）或始终置顶，深度融合农历、节气与法定调休，双击单元格快捷录入待办。

![桌面日历挂件](docs/images/06_desktop_calendar.png)

### 4. 月度日历排期（Calendar Schedule）
集中展示团队任务到期节点、循环任务未来排期与中国农历传统节假日。

![月度日历排期](docs/images/03_calendar_view.png)

### 5. AI 工作汇报工作室（AI Report Studio）
一键汇总周期任务事实，借助大模型自动萃取关键成果与论点，支持直接导出规范精美的 16:9 PPTX 演示文档。

![AI 工作汇报工作室](docs/images/04_report_studio.png)

### 6. 系统全域配置中心（Settings & LLM）
支持私有化、OpenAI 与 Anthropic 兼容大模型接入、在线拉取模型列表；提供桌面日历透明度/底色调节、提示音多音效试听、局域网 MCP 服务管理与本地数据安全清理。

![系统全域配置中心](docs/images/05_llm_settings.png)

### 7. 局域网即时通讯（LAN Chat）
在同一局域网内直接进行全员广播、点对点会话、项目频道和自定义群组沟通。支持文字、图片、文件与桌面截图涂鸦标注，支持 `@` 成员提醒、任务引用与关联协作项目自动同步群组成员。

![局域网即时通讯](docs/images/07_lan_chat.png)

### 8. 光学文件传输（Optical Air-Gap Transfer）
面向断网、物理隔离和保密网络环境，通过发送端循环播放动态二维码，由另一台设备使用摄像头、图片或录像恢复文件；文件内容不上传网络，也不依赖下载链接。

![光学文件传输](docs/images/08_optical_transfer.png)

### 9. Wiki 知识库与版本历史（Wiki Knowledge Base）
支持多层级文档树、页面图标、全宽与居中阅读、编辑预览分屏，以及自动快照、历史版本对比恢复、未发布草稿恢复和引用评论。文档可保留目录树与本地图片附件导出为 ZIP。

![Wiki 知识库与版本历史](docs/images/09_wiki_knowledge_base.png)

### 10. 多模型智能体与 AI 追问交互（AI Agent Workspace）
接入 Ollama / vLLM / SGLang / OpenAI / Anthropic 兼容接口等多模型供应商，支持实时流式增量响应、回答分支版本切换与本地文件 Agent。模型在执行复杂任务时可自主发起结构化追问卡片（支持分组单选、多选、说明补充与快捷提交），会话回复一键转化为任务待办或 Wiki 知识库，深度集成 MCP 客户端与工作区定时自动化任务。

![多模型智能体与 AI 追问交互](docs/images/10_ai_agent_workspace.png)

### 11. 组织架构与工作区隔离管理（Workspace Settings）
支持多工作区独立存储与数据沙箱隔离；提供多级组织架构树管理，支持一键全部展开/折叠，并与协作项目成员挑选、角色分配（管理员/成员/只读）及群聊人员实现层级联动。

![组织架构与工作区隔离管理](docs/images/11_workspace_settings.png)

### 12. 任务回收站与安全防误删（Task Recycle Bin）
删除任务前统一安全确认，默认保留子任务并可勾选级联删除；删除后自动移入任务回收站保留 30 天。支持按关键字与所属项目快速检索、查看只读历史快照，提供单项一键恢复、同次删除整组级联恢复以及到期自动清理或彻底销毁保护。

![任务回收站与安全防误删](docs/images/12_task_recycle_bin.png)

---

## 核心功能

### 任务管理
- 管理个人任务和项目任务，支持 P1-P4 优先级与项目自定义状态。状态归入待办池、未开始、进行中、已完成、已取消五类；阻塞是进行中组下的独立状态。
- 设置负责人、截止日期、具体时刻、提前提醒、标签和子任务清单。
- 我的任务和协作项目使用卡片列表，可切换标准/紧凑密度；独立子任务、检查事项和附件分区展开，任务进度与两类完成数量分别展示。
- 新建表单按需展开更多属性；编辑表单在宽屏并列展示正文和属性，窄屏通过页签切换。删除时显示任务名称并确认子任务处理方式，失败可重试。
- 任务回收站集中管理已删除任务，默认保留 30 天；支持多条件搜索、项目筛选、只读详情预览、单项恢复与整组恢复，保障协同数据安全。
- 使用全部任务、今日安排、近期节点、列表、看板和日历等视图组织工作。
- 按标题、描述、标签、优先级和状态快速搜索或筛选任务。
- 在“系统设置 → 导出任务”保存当前账号可见任务的版本化 JSON 归档，在“导入任务”中恢复归档。重复任务不会覆盖本机记录。
- CSV 和普通 JSON 以批次导入，一条失败会回滚整批。CSV 与 JSON 文件导出按工作区和用户记录最近 50 次的时间、范围、格式及任务数量。
- 新任务被指派时在应用内提示，主窗口隐藏或最小化时发送带微动效与声画同步的系统通知，支持 5/10/15/30 分钟稍后提醒。

### 循环任务
- 支持每天、每 N 天、每周指定一个或多个星期、每 N 周、每月指定日期、每 N 月、每年指定月日和每 N 年。
- 支持“每周一”“每周一至周五”“每两周的周一和周三”“每月 1 号”“每年 8 月 12 日”等日历规则。
- 循环规则可以绑定本地执行时刻（例如“每周一 08:00”），并沿用任务的提前提醒设置。
- 首次到期日期会自动对齐到最近的规则日期；每月 29-31 号及每年 2 月 29 日在无对应日期时按当月最后一天执行。
- 完成当前任务后生成下一条任务；逾期多期时跳到未来最近一期，不堆积已经错过的周期。
- 编辑当前循环任务会更新当前及后续规则，已完成的历史任务真实留痕。

### 桌面日历（桌面挂件）
- **跨平台桌面底层钉附**：
  - **Windows**: 采用 Win32 Shell Window 归属机制，`Win + D` 显示桌面不丢失、不遮盖；
  - **macOS**: 采用 Cocoa 运行时直接绑定 `kCGDesktopWindowLevel` 壁纸桌面层，跨 Spaces 虚拟桌面常驻，调整与交互时智能浮升；
  - **Linux**: 标准化 `set_always_on_bottom(true)` 与跳过任务栏；
- **农历与节假日体系**：支持农历月日、二十四节气、中国传统与法定节假日，以及调休/补班角标与悬浮详细提示。
- **个性化半透明底色配置**：支持“跟随应用主题”或“自定义颜色”（系统原生 1677 万色拾色器 + 6 款质感色卡），底色透明度 0%~100% 自由平滑调节，智能自适应前景文字明暗对比度。
- **快捷创建待办**：双击日历日期单元格弹出极简轻量录入弹窗；支持自然语言与 AI 智能语义分析；支持纯键盘极速盲打（`Enter` 保存，`Esc` 退出）。
- **桌面交互**：支持鼠标穿透（防误触）、自由拖拽移动与位置记忆、原生右键菜单（快捷锁定、图层切换、刷新、快捷设置等）。

### 项目与权限
- 创建局域网协作项目，设置项目说明、标识色、成员和项目管理员。
- 发现同一局域网中的可加入项目，通过申请和审批进入项目。
- 项目管理员负责成员审批与权限管理，不设置全局中心管理员。
- 项目任务可对全体项目成员共享，也可限制为创建者和负责人可见。

### 工作区与 Wiki
- 创建和切换本机工作区，维护工作区资料、时区、成员及本地组织目录；项目隶属工作区，状态可按项目单独配置。
- 工作区切换会使旧上下文请求和外部授权失效；从本机移除工作区不会广播删除其他设备的数据。
- Wiki 支持嵌套页面、全文搜索、Markdown 编辑和预览、项目关联和导出。文章菜单中的「导出文章与附件（ZIP）」包含 Markdown 和 `assets/` 目录，批量导出保留页面层级。收藏、展开与选择状态属于个人视图。
- Wiki 支持划词与全文 AI 润色、差异对比与草稿采纳、实时标题大纲，以及公式、图表和可折叠的高亮代码块。
- 解散工作区需二次确认，并清理其关联数据。
- 旧多工作区数据库首次迁移生成备份，不能判断归属的历史记录保留到隔离区，详见 [工作区数据边界](docs/ARCHITECTURE.md#概念层级)。

### 局域网协作
- 自动发现局域网节点，展示在线状态，并保留暂时离线的成员身份。
- 同一工作区的 v5 节点通过签名和加密连接分页同步项目、任务、成员资料和协作状态，断线后从已确认游标继续。

### 局域网即时通讯
- 提供全员广播、点对点单聊、项目频道和自定义协作群组，支持群公告、成员管理、管理员设置及群主转让。
- 当前工作区所有者或已准入管理员可以创建群组，创建时至少选择一名其他协作成员。
- 发送文字、图片和文件消息；文件采用 1 MiB 分块传输，支持偏移续传、SHA-256 完整性校验和 ChaCha20-Poly1305 加密。
- 聊天记录保存在本机，支持会话内全文搜索、未读消息聚合、已读状态、消息引用、转发和从消息快捷创建任务。
- 支持聊天窗口最大化、图片预览和聊天文件集中查看；成员暂时离线后仍保留会话身份与本地历史记录。
- 用户旁的共享按钮可浏览对方实时共享的文件和目录；“我的共享”用于添加本机文件、目录和停止共享。目录下载保留层级和空目录，支持进度、取消与中断后续传。
- 共享仅限当前工作区，默认只读；目录可设为可写，允许上传新文件和新建目录，同名内容不会覆盖。单个文件最多 2 GB，共享者需保持应用运行。

### 光学文件传输
- 在没有网络连接或网络不允许跨域传输时，将文件内容编码为动态黑白二维码，通过屏幕和摄像头建立单向离线数据通道。
- 发送端支持 Zstandard 分块压缩和可选 AES-256-GCM 密码保护，二维码可暂停、继续、逐帧回看或从头播放。
- 接收端支持摄像头实时扫描，也可以导入二维码图片或录像；可从任意帧开始采集，并利用 RaptorQ/FEC 自动补齐丢包。
- 使用 CRC32C、SHA-256 和对象级校验阻止损坏数据生成最终文件，接收进度可持久保存并在应用重启后恢复。
- 提供可独立部署的离线 PWA 接收器，预缓存二维码识别、解码和解压所需资源，安装后可在断网环境运行。
- 协议与边界详见 [LMFT/1 协议规格](docs/OPTICAL_TRANSFER_PROTOCOL.md)。

### AI 工作能力
- 配置多条模型连接，每条维护多个模型；支持 Ollama、vLLM、SGLang、OpenAI 和 Anthropic 兼容接口预设，按连接分组选择模型。
- 对话、工作区 Agent、快速解析和报告分别设置默认模型；支持模型发现、连接参数与模型参数、聊天和原生工具调用测试，密钥通过系统保护存储。
- 多轮对话保存到本机 SQLite，支持停止生成、重新生成、回答版本切换、会话搜索及旧记录迁移；个人 AI 会话不参与局域网同步。
- 在“系统设置 → 模型供应商”添加“OpenAI 兼容生图”连接并选择默认生图模型。用已通过工具调用测试的对话模型发送绘图请求，即可自动生成一张图片。服务需通过 `/images/generations` 返回 `data[0].b64_json`。生成的图片随会话保存在本机，可在对话中预览和下载。
- 使用自然语言快速创建任务，自动提取标题、日期、时刻、优先级、项目、负责人、标签和结构化循环规则。
- 扫描逾期、阻塞和高优先级任务，集中展示风险与待处理事项。
- 基于真实任务记录生成日报、周报、月报、季度、半年或年度工作汇报。
- 将生成的汇报直接导出为规范精美的 16:9 PPTX 演示文档，支持选择或导入自定义主题。
- 工作区和文件 Agent 可调用业务工具、所选 Skills 及外部 MCP 工具。目录读取和创建需要授权，修改已有文件需要审批，并提供冲突检查、加密备份和恢复入口。
- 提取 PDF、DOCX、表格和文本附件，生成 TXT/Markdown/CSV/JSON/DOCX/XLSX；纯 JavaScript 在受限子进程中处理 JSON，不开放 Shell、网络或文件 API。
- 定时任务支持一次性、每小时、每天、每周，在应用运行、解锁且所属工作区为当前工作区时只读执行，结果保存为会话。

Agent 模型需要先通过当前部署的工具调用测试。文档处理不包含 OCR、图像理解或原 Office 复杂排版的保真编辑。配置与能力边界见 [模型连接与 Agent](docs/ARCHITECTURE.md#模型连接与-agent)，验证步骤见 [测试手册](docs/TESTING.md)。

### 插件与密码库
- 在“系统设置 → 功能与插件”启停内置模块和预装插件。网页插件通过签名 `.lmpk` 包本地导入或局域网插件市场安装，支持更新、启停、卸载及按工作区授权。
- 密码库使用独立主密码，支持密码生成、登录记录与 SSH 密钥、多级文件夹、搜索、回收站、加密备份和一对一聊天分享。
- 插件类型及接入方式见 [功能与插件规范](docs/feature-modules.md)，主密码、备份和恢复说明见 [密码库手册](docs/password-vault.md)。

### MCP Agent 接入
- **MCP Server**：向外部客户端提供 25 项任务、项目、成员、评论与 Wiki 工具（19 项只读、6 项写入），不暴露删除任务或模型密钥；完整清单见 [MCP 接入手册](docs/MCP.md#工具)。
- Server 使用启用时固定的工作区及用户授权，复用 SQLite 权限、版本冲突检查、操作日志和 P2P 同步；切换工作区后需重新配置授权。
- **MCP Client**：在 AI 设置中连接外部 Streamable HTTP 或可信 stdio 服务，发现并选择工具，按工具授予只读访问，其余操作进入审批。
- 配置、传输和信任边界见 [MCP 接入手册](docs/MCP.md)。

---

## 产品架构

智域协同采用本地优先的点对点架构。交互界面、桌面能力、本地数据库和网络通信共同打包在客户端内，不需要部署独立的中心业务服务。

```text
┌──────────────────────── 桌面客户端 (Windows / macOS / Linux) ───────────┐
│                                                                        │
│  任务 / 循环排期 / 项目 / 桌面日历 / 聊天 / 汇报界面                     │
│                    │                                                   │
│                    ▼                                                   │
│  桌面能力与业务编排 (Tauri 2)                                            │
│  窗口 · 托盘 · 快捷键 · 通知与提示音 · 权限校验 · 文件读写                │
│          │                                        │                    │
│          ▼                                        ▼                    │
│  SQLite 本地数据库                         局域网 P2P 通信               │
│  任务规则 · 业务数据 · 操作日志             节点发现 · 同步 · 聊天 · 文件   │
└──────────┬────────────────────────────────────────┬────────────────────┘
           │                                        │
           │ 加密增量同步                            │ 可选调用
           ▼                                        ▼
      其他 LanMind 节点                      OpenAI / Anthropic 兼容模型服务
```

### 应用分层

| 层 | 技术与位置 | 职责 |
| --- | --- | --- |
| 渲染层 | React 19、TypeScript、Vite，`lanmind/src/` | 工作台、Wiki、AI、任务、日历、聊天、主题与汇报界面 |
| 业务接口 | `lanmind/src/services/api.ts`、`components/ai/aiClient.ts` | 封装工作区上下文与 Tauri IPC；AI 生产功能需要桌面端，网络任务页使用 Rust HTTP 服务 |
| 桌面核心 | Tauri 2、Rust，`lanmind/src-tauri/src/lib.rs` | 命令注册、权限编排、窗口生命周期、托盘、快捷键、系统通知与 MCP 服务 |
| 数据层 | SQLite、`lanmind/src-tauri/src/db.rs` | 本地持久化、事务、权限过滤、风险扫描、汇报数据集和操作日志 |
| AI 运行时 | `lanmind/src-tauri/src/ai_*.rs` | 模型路由、会话与运行、原生工具循环、审批、文件、Skills、MCP 客户端、脚本及定时任务 |
| 网络层 | UDP/TCP、`lanmind/src-tauri/src/network.rs` | 节点发现、加密同步、聊天、邀请和文件分块传输 |
| 共享契约 | `lanmind/src/types.ts`、`models.rs` | TypeScript 与 Rust 的 camelCase JSON 数据结构 |

---

## 下载安装

稳定版安装包见 [GitHub Releases / v0.2.4](https://github.com/bspeng922/lanmind/releases/tag/v0.2.4)。发布页中的 `<version>` 为 `0.2.4`，Tag 和 Release 名称带 `v` 前缀。

| 平台 | 推荐产物 | 说明 |
| --- | --- | --- |
| Windows | `LanMind_0.2.4_x64-setup.exe` | NSIS 安装向导，适合普通用户 |
| Windows | `LanMind_0.2.4_x64_zh-CN.msi`、`LanMind_0.2.4_x64_en-US.msi` | 中英文安装包，适合内网批量部署 |
| Linux | `LanMind_0.2.4_amd64.deb` | Ubuntu / Debian |
| Linux | `LanMind_0.2.4_amd64.AppImage` | 免安装便携运行 |
| Linux | `LanMind-0.2.4-1.x86_64.rpm` | Fedora 等 RPM 系统 |
| macOS | 从源码构建 | CI 不提供 macOS 安装包 |

升级前请退出正在运行的应用并备份完整应用数据目录。应用启动时自动迁移工作区、任务状态及 AI 配置和会话；兼容范围见 [架构说明](docs/ARCHITECTURE.md)，发布和构建步骤见 [发布指南](RELEASE.md)。

---

## 快速上手与开发构建

### 环境要求

- **通用环境**：Node.js 22+ 与 Rust stable (2021 edition)
- **Windows**: Visual Studio C++ 生成工具 (MSVC) 与 WebView2
- **macOS**: Xcode 命令行工具 (`xcode-select --install`)
- **Linux (Ubuntu/Debian)**: `sudo apt install -y build-essential pkg-config libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev libxcb1-dev libxcb-randr0-dev libxrandr-dev libdbus-1-dev libpipewire-0.3-dev libwayland-dev libgbm-dev libegl-dev libegl1-mesa-dev libclang-dev`

### 本地启动与调试

进入工程目录 `lanmind/`：

```bash
cd lanmind
npm install
```

#### Windows:
```powershell
npm run desktop        # 启动桌面端开发模式（Tauri 2 + Vite 实时热重载）
npm run desktop:build  # 本地构建 Windows 安装包（NSIS .exe 与 .msi）
```

#### macOS / Linux:
```bash
npm run desktop:unix        # 启动桌面开发模式
npm run desktop:build:unix  # 本地构建安装包（.dmg / .app / .deb / .AppImage）
# 或直接运行: bash scripts/build-desktop.sh
```

#### 测试与质量检查：

首次运行浏览器用例前，先在 `lanmind/` 执行 `npx playwright install chromium`。

```bash
npm run check:i18n          # 生成并校验中英文语言资源
npm test                    # 自动发现 src、plugins 和 scripts 下的全部单元测试
npm run test:i18n           # 国际化、日期格式和双语速记测试
npm run test:optical        # 光学传输核心算法测试
npm run test:task-content   # 任务正文、链接、检查项和副本测试
npm run test:ai-questions   # AI 追问解析、选项、文本回答与浏览器交互
npm run lint                # TypeScript 类型检查 (tsc --noEmit)
npm run build               # 构建前端与离线接收端生产资源
cd src-tauri && cargo test  # Rust 后端测试（SQLite、工作区、网络、MCP 与 AI；含默认跳过项）
```

AI 界面运行 `npx playwright test tests/theme/ai-agent.spec.ts`；任务卡片、删除确认、编辑器及 Wiki 历史的定向用例见 [测试手册](docs/TESTING.md)。工作区用例和原生脚本测试命令也在该手册中。浏览器 fixture 只验证界面，不能代替桌面数据库、推理服务和系统功能验收。

### 自动云端构建（GitHub Actions）

仓库已内置多平台 CI/CD 流水线 [`.github/workflows/release.yml`](.github/workflows/release.yml)：

- 完成版本更新与验收后推送新的 `v<version>` 标签，正式流程见 [发布指南](RELEASE.md)；不得重复创建或覆盖已有标签；
- 矩阵环境自动并行运行 `windows-latest` 与 `ubuntu-24.04`；macOS 当前从源码构建；
- 自动打包并在 GitHub Releases 生成当前支持的发布物：
  - Windows: `*-setup.exe`, `*.msi`
  - Linux: `*.deb`, `*.AppImage`

流水线负责构建和发布，完整测试需事先执行；`workflow_dispatch` 用于明确选择引用后的手动构建。

---

## 深入技术文档与项目规范

- [版本发布指南](RELEASE.md)：发版前检查清单、多平台构建命令与 GitHub CI/CD 自动化发版
- [架构设计说明](docs/ARCHITECTURE.md)：数据模型、P2P 传输边界、同步语义与桌面生命周期
- [功能与插件开发规范](docs/feature-modules.md)：模块边界、插件启停、国际化和生命周期约定
- [插件开发教程](docs/plugin-development.md)：以 Password Vault 为例，包含最小插件代码与第三方源码集成步骤
- [网页插件与局域网插件中心](docs/web-plugins.md)：签名打包、局域网发现与安装、网页 SDK、工作区授权和运行隔离
- [测试与验证手册](docs/TESTING.md)：单元测试、多节点联调、桌面回归与构建验证
- [LMFT/1 协议规格](docs/OPTICAL_TRANSFER_PROTOCOL.md)：二维码 packet、对象、压缩、加密与完整性规则
- [MCP 局域网生态](docs/MCP.md)：Model Context Protocol 工具规范与配置方式
- [模型连接与 Agent](docs/ARCHITECTURE.md#模型连接与-agent)：运行时、工具授权、恢复与实现边界
- [工作区隔离](docs/ARCHITECTURE.md#概念层级)：数据归属、凭据、迁移与网络协议
- [密码库手册](docs/password-vault.md)：主密码、加密存储、备份恢复与聊天分享
- [主题维护](lanmind/src/styles/themes/README.md)：亮暗主题、共享排版和组件语义变量
- [仓库忽略规则](.gitignore)：本地产物、运行数据、凭据与临时文件

---

## 开源协议

本项目采用 [MIT License](LICENSE) 开源协议。

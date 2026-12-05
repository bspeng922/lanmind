# 架构说明

除非另行标明，以下源码路径相对应用目录 `lanmind/`。

## 工作台与导航

- `src/app/AppShell.tsx` 组织标题栏、全局导航、次级导航、内容区及上下文抽屉挂载点。
- `src/app/AppRail.tsx` 提供 Work、Wiki、AI、Chat、光学传输和设置入口；`CommandPalette.tsx` 提供本地 `Ctrl/Cmd+K` 命令面板。
- `src/components/wiki/WikiView.tsx` 负责文档树和编辑界面；`wikiPersistence.ts` 串行提交带版本的页面增量，`wiki_data.rs` 在 SQLite 事务内检查版本与权限并同步。浏览器存储承担缓存、个人视图状态和冲突草稿；冲突后暂停保存，由用户导出草稿或重新载入。
- `src/components/ai/AIWorkspace.tsx` 仅重新导出 `AgentWorkspace.tsx`，使用 `aiClient.ts` 访问专用 AI IPC。兼容测试渲染器位于 `tests/theme/legacyAIWorkspace.tsx`，旧 store 提供兼容数据读取。
- `src/components/LanChatModal.tsx` 承载聊天界面；`TaskModal.tsx` 渲染任务详情。`IssuePeekDrawer.tsx` 目前仅由浏览器 fixture 引用。
- `src/components/task/`、`workitem/` 复用任务正文、属性、子工作项、动态和状态等显示；项目创建、项目设置与工作区设置分别维护各自范围。

界面导航不另建业务事实来源。任务、Wiki、聊天和 AI 的持久状态最终由桌面数据库与对应权限服务决定。

## 运行模型

多语言资源位于 `lanmind/src/i18n/locales/<locale>/<module>.json`，React 与 Rust 共用。桌面语言偏好保存在本机 SQLite 设置中，通过 `i18n://changed` 通知所有窗口；浏览器按来源保存并同步。报告生成显式携带语言，Rust 使用任务局部上下文隔离并发请求。新增语言流程见 [多语言维护](../lanmind/src/i18n/README.md)。

智域协同是跨平台（Windows / macOS / Linux）的 Tauri 2 桌面应用。React 渲染层负责交互和视图状态，Rust 桌面核心负责受信任能力。两者打包在同一个进程体系中，通过 Tauri IPC 通信，不存在必须部署的中心业务服务器。

| 层 | 目录 | 主要职责 |
| --- | --- | --- |
| 渲染层 | `src/` | React 视图、表单状态、主题、看板和日历交互 |
| IPC 门面 | `src/services/api.ts` | 统一封装 Tauri command；浏览器模式才回退到 HTTP API |
| AI IPC 与运行时 | `src/components/ai/aiClient.ts`、`src-tauri/src/ai_*.rs` | 多模型路由、会话运行、工具循环、审批、目录能力和扩展；生产环境仅桌面端 |
| 桌面组合根 | `src-tauri/src/lib.rs` | 初始化数据库和网络、注册 commands、托盘、窗口与快捷键 |
| 本地数据 | `src-tauri/src/db.rs` | SQLite schema、CRUD、权限过滤和增量操作日志 |
| P2P 传输 | `src-tauri/src/network.rs` | 节点发现、加密同步、聊天事件和文件分块传输 |
| 共享模型 | `src-tauri/src/models.rs`、`src/types.ts` | Rust/TypeScript 两端的数据契约 |

```text
用户操作
  -> React component
  -> ApiService
  -> Tauri command
  -> SQLite transaction + sync operation
  -> P2P peer
  -> apply_operation（幂等）
  -> Tauri event
  -> React 刷新视图
```

## 目录结构

```text
lanmind/
  src/          # React 界面、服务门面、共享类型与样式
  src-tauri/    # Rust 桌面核心、数据库、网络与桌面配置
  plugins/      # 预装插件、清单及语言资源
  scripts/      # 开发、构建、打包与校验脚本
  tests/        # 浏览器 fixture 与交互测试
```

## IPC 边界

- React 通过 `ApiService` 或专用 `aiClient` 调用桌面 commands，组件不直接拼装数据库路径或网络协议。
- command 参数和返回值使用 camelCase JSON，Rust 模型通过 Serde 映射。
- Rust 通过事件推送 `chat://message`、`sync://operation`、`shortcut://triggered` 和 `quick-add://opened` 等瞬时状态。
- command 用于请求/响应，event 用于异步通知；持久状态最终仍以 SQLite 为准。

## 数据与权限

- 每台设备拥有独立 SQLite 数据库，SQLite 是本机事实来源。
- 首次启动只创建本机身份，不生成示例项目、任务、节点或同步日志。
- 局域网发现提供工作区邀请候选，项目和聊天候选只含正式工作区成员。用户申请进入具体项目时，由该项目管理员批准。
- 未批准成员可以发现项目，但不能读取或创建该项目任务。
- SQLite 开启 WAL、外键和单调版本日志；远端操作按 ID 幂等应用，并按项目成员关系过滤。
- 用户离线后保留节点身份并标记离线，任务指派人不会因为对方退出而丢失。
- 本机清空聊天只删除当前工作区内可见会话，不创建删除同步操作，因此不会影响其他节点。

## 概念层级

数据模型分三层，工作项是最小可执行单元：

| 层 | 实体 | 表 | 说明 |
| --- | --- | --- | --- |
| 工作区 | `Workspace` | `workspaces` | 组织边界，也是 P2P 同步与加密信道的分区单位 |
| 项目 | `Project` | `projects` | 产品线或持续性的工作流，隶属某个工作区 |
| 工作项 | `Task` | `tasks` | 一条具体任务，隶属某个项目或个人任务区 |

工作区成员角色为 `owner` / `admin` / `member` / `guest`，准入状态为 `member` / `pending`。

**工作区标识与凭据决定同步边界。** `workspaces` 保存本机可访问的注册信息，`settings.workspaceId` 只表示当前活动工作区；每区 token 保存于本机 `workspace_credentials`，切换时重建网络运行时，不能复用旧区密钥。首次迁移保留原活动区 token，其他工作区使用独立凭据。`WorkspaceContext { workspaceId, userId, revision }` 在同一数据库锁内校验，A→B→A 后旧请求仍失效。

Work、Wiki、Chat 及关联数据按工作区归属；个人 AI、收藏、视图和模型绑定再按用户区分。14 张业务表具有必填工作区列，已知 UUID 不能代替访问检查。迁移和多节点验收要求见 [测试手册](TESTING.md)。

**成员由工作区所有者或管理员添加。** 局域网发现仅登记设备，不自动加入或分发工作区凭据；顶栏提供新建与切换入口，成员管理统一在工作区设置中进行。管理端将签名授权和工作区凭据通过设备公钥加密后定向发送，接收方新增列表项，保持当前工作区。邀请提示显示邀请人，切换列表显示工作区及其所有者。切入受邀工作区后，有可用的同区节点即可自动拉取授权历史，顶栏和切换菜单显示首次同步状态。离线设备在双方再次互相发现后补发，管理端切换工作区不影响补发。业务同步同时校验成员资格及固定设备身份签名，项目成员仍须单独授权。

设备身份首次发现时固定公钥（TOFU），随后拒绝同一用户 ID 的密钥替换。协作设备均需使用 v5 协议，首次发现依赖可信局域网。管理员持有委托管理密钥，撤销后接收端清除本地委托，尚不支持针对已复制密钥的轮换。

## 工作项状态模型

状态分两层：

- **状态组**固定为 5 个，决定行为：`backlog` / `unstarted` / `started` / `completed` / `cancelled`。
  只有 `completed` 组计入完成、周期、模块与统计；只有 `completed` 与 `cancelled` 组可被自动归档。
- **状态**由项目自定义，决定名称、颜色与组内顺序，存放在 `states` 表。

`states.project_id` 为空表示该状态属于工作区级的个人任务状态列表，此时 `owner_id` 记录归属用户。每个项目（及个人状态区）在每个组内至多有一个默认状态，新建工作项时使用。

工作项保存 `state_group` 与 `state_name`，筛选与统计在 Rust 侧使用这两个字段。状态颜色从状态定义读取，不保存在任务行中。

`tasks.status` 列保留为兼容镜像，旧归档和历史同步载荷仍可能携带该字段。业务逻辑优先使用状态 ID 与状态组；缺少新字段的旧记录仍通过旧 `status` 映射到状态组及名称，写入时维护兼容值。历史操作日志不重写，读取时按映射翻译，使跨迁移期的工作汇报保持正确；这不表示接受旧版本网络协议。

「阻塞」是 `started` 组下的一个独立状态，按**名称**识别。

## 聊天会话模型

聊天类型由接收字段唯一确定，渲染层和 SQLite 必须使用同一规则：

| 会话 | `groupId` | `receiverId` |
| --- | --- | --- |
| 全员广播 | 空 | 空 |
| 单聊 | 空 | 明确的接收用户 ID |
| 群聊/项目频道 | 明确的群 ID | 空 |

单聊筛选必须要求消息明确发给当前用户或对方，不能把 `receiverId` 为空的广播消息归入发送者的单聊。

当前工作区所有者或已准入管理员可创建群组，创建时至少选择一名其他协作成员。群组管理权限按群主和群管理员身份检查。

## 局域网传输

- UDP `45991` 用于节点发现，同时使用子网广播与 `239.255.45.91` 组播，提高不同网卡环境下的发现成功率。
- TCP 监听端口由系统动态分配并写入发现报文，用于增量同步和文件请求。
- 同工作区的 v5 节点通过签名握手建立加密 TCP 会话。每对节点复用一个双向连接，按当前权限拉取业务记录。异区发现用于设备登记和定向投递成员授权。
- SQLite 按本地写入顺序分配投递序号。业务版本继续用于冲突判断，因而中继后来收到的低版本操作仍可投递。每页最多 128 条操作，普通页最多 1 MiB，大记录使用认证分片。接收端将业务记录和游标一并提交后确认，访问权限或模块开关变化时按当前权限重新投影。
- 文件按 1 MiB 分块传输，支持偏移续传、SHA-256 校验和 ChaCha20-Poly1305 加密。TCP 校验所属聊天及参与者，HTTP raw/preview/Range 需签名且限时的授权；磁盘路径为 `storage/workspaces/<ws>/projects/<project>/<file>`。
- 实时文件共享由 `src-tauri/src/shared_files.rs` 承担，复用工作区加密 TCP 通道，以 256 KiB 请求块传输。共享配置使用本机 `settings` 中的工作区及用户作用域键保存，不加入同步日志；绝对路径不发给远端。共享面向持有当前工作区凭据的节点，不提供指定成员 ACL。
- 共享源使用 `cap-std` 目录句柄约束访问，拒绝路径穿越、符号链接及 Windows 重解析点，并校验源身份。每个请求重新校验工作区上下文与共享权限。只读允许浏览和下载；可写仅允许上传新文件和新建目录。上传以 SHA-256 验证临时文件，再原子提交且不覆盖已有文件；连接关闭、停止共享或切区清理未完成上传。
- `src/components/SharedFilesModal.tsx` 提供共享管理和按需加载的目录树，`src/services/sharedFiles.ts` 封装专用 IPC。下载保留目录及空目录，通过临时文件和目录归属标记支持重试续传；完成前校验摘要。支持进度事件和取消，单文件上限 2 GB。Windows 下共享目录句柄会阻止目录被移动或替换，停止共享后释放。

节点无法发现时，优先检查两台设备是否位于同一二层网络、Windows 网络类型是否为“专用”、防火墙是否允许应用通信，以及 AP/VLAN 是否启用了客户端隔离。

## 桌面生命周期

- 单实例插件保证同一主机只运行一个 LanMind 实例；再次启动会聚焦主窗口。
- 主窗口关闭默认隐藏到系统托盘；用户选择“退出程序”后会结束整个进程和附属窗口。
- 托盘右键菜单可显示主界面或退出进程。
- 系统级快速创建快捷键只显示独立的 `quick-add` 无边框窗口，不强制显示主窗口。
- 快速创建完成或关闭后窗口重新隐藏，主程序继续在托盘运行。
- 外部消息仅在主窗口隐藏或最小化时触发系统通知。

### 跨平台窗口与桌面层级适配

- **桌面日历常驻底层**：
  - **Windows**: 使用 `GWLP_HWNDPARENT` 挂载到 Shell Window，避免 `Win + D` 导致透明日历被最小化；
  - **macOS**: 通过 Cocoa 运行时设定 `setLevel: kCGDesktopWindowLevel` (`-2147483603`) 并配置 `NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorStationary`，使透明日历常驻于壁纸桌面层且跨虚拟桌面可见，在调整/交互模式下恢复至 `0` 级普通窗口；
  - **Linux**: 使用标准的 `set_always_on_bottom(true)` 并跳过任务栏。
- **界面自适应**：
  - 前端通过 `get_platform` 原生调用识别宿主系统；
  - macOS 下将窗口控制按钮（红黄绿交通灯）置于左上角，全局搜索显示 `⌘ K`，快捷键录制与展示使用 `⌘ / ⌥ / ⇧`；
  - Windows 与 Linux 下维持右上角无边框窗口按钮与 `Ctrl / Alt / Shift` 提示。

## 网络任务页与浏览器测试

桌面内置的 Rust HTTP 服务（`web_server.rs`）提供网络任务页。任务操作复用 SQLite 数据层，浏览器会话限定在授权工作区。浏览器用例使用夹具验证界面，`tests/theme/aiFixture.tsx` 在测试页替换 AI 的 IPC 调用。原生行为由 Rust 测试与桌面验收覆盖。

### Wiki 网页分享与附件

开启网页访问不会自动公开 Wiki 列表。用户在页面分享弹窗中显式创建链接，选择仅当前页或当前已有的子页面；随机 token 按本机用户和工作区持久化，可单独撤销。页面内容随后跟随已保存版本更新，新建子页面不会自动加入已有链接。旧的无 token 公共链接需要重新创建。

`wiki_access.rs` 在每次公共读取时检查 token、工作区、页面权限及当前引用。附件以工作区和名称登记，实际文件使用 UUID，重复上传只允许相同内容；私人读取需会话或受控 IPC，公共读取需所选分享页面引用该附件。公共内容和附件不使用浏览器缓存绕过撤销检查。

浏览器附件缓存按工作区及用户分区，导出通过 IndexedDB 的作用域索引只读取当前作用域；导出等待期间切换工作区会使请求失效。未使用的 Blob URL 会释放；已释放 URL 的字符串映射保留 Markdown 路径还原能力。迁移仅认领旧页面中归属明确的附件；有歧义、无引用及仅历史版本持有的旧文件保留为私人文件。

### 前端加载与后台刷新

设置、日历、公开 Wiki 和 AI 页面、PDF/PPT 导出以及光学接收解码按需加载。`measure-bundles.mjs` 按 Vite manifest 的静态依赖图计算主页面、网络页及独立接收端的首次 JavaScript gzip 体积，上限分别为 520,000、470,000 和 280,000 字节。独立接收端的离线缓存包含按需加载的脚本及带内容哈希的 WASM。

主窗口和 Agent 在隐藏时停止轮询定时器，显示后恢复并立即补齐，并合并执行中的刷新请求。表格由 Worker 解析，只转换所选工作表前 1,000 行；横向仅挂载可见列及缓冲列。

### WebView 与界面交互

- 桌面使用 WebView2、WKWebView 和 WebKitGTK，网络任务页及独立接收端使用浏览器。新 Web API 按运行时能力检测，不支持时使用已有兼容实现。
- 自定义输入快捷键使用 `isComposingKeyboardEvent`，检查输入法组合状态及 WebKit 的 `keyCode === 229`；输入法确认不触发提交、重命名、选项切换或焦点移动。
- 任务标题和 AI 输入区使用 `field-sizing: content`，不支持时使用 JavaScript 高度计算。控件宽度和最小、最大高度由各自样式约束。
- 持续动画通过 `motion-safe:` 响应系统动态效果偏好；平滑滚动通过 `preferredScrollBehavior` 读取当前偏好。
- 滚动条优先使用标准 CSS 属性，旧 WebKit 样式置于条件回退中。强制色模式使用系统滚动条颜色和 outline 焦点提示。
- 图表放大预览使用原生 dialog 和表单关闭，关闭及会话销毁时释放临时 URL。SVG 和 MathML 使用 DOMPurify 专用清理策略。
- 光学批量编码和 PDF 导出循环通过 `scheduler.yield()` 让出主线程，不支持时回退到定时器。
- 共享字号、间距和尺寸位于 `src/styles/layout-tokens.css`，控件与容器布局位于 `src/styles/layout.css`；使用方式见 [主题与排版规范](../lanmind/src/styles/themes/README.md#共享排版与布局)。

## 模型连接与 Agent

模型连接属于本机用户，模型启用绑定、用途默认值、会话、扩展和定时任务属于工作区及用户。模型身份使用 `{ connectionId, modelEntryId }`，远端模型 ID 和密钥只在 Rust 中解析；同名模型不会合并。旧单连接配置、浏览器会话和凭据在首次使用时迁移，旧整份会话快照写入随版本切换被拒绝。

| 模块 | 职责 |
| --- | --- |
| `ai_types.rs`、`ai_models.rs`、`ai_secrets.rs` | 版本化契约、连接/模型/用途路由、参数继承、部署能力测试、系统凭据保护 |
| `ai_store.rs`、`ai_runtime.rs` | SQLite 消息链与分支、幂等请求、单会话运行约束、流式事件、检查点、取消和审批 |
| `ai_provider.rs`、`ai_provider/anthropic.rs` | 共用 OpenAI / Anthropic 兼容传输，处理分块 UTF-8、SSE、完整 JSON、原生工具调用与网络取消；Anthropic 适配 system、tool_use / tool_result、停止原因及模型列表分页 |
| `ai_files.rs`、`ai_documents.rs` | 授权目录能力、路径边界、冲突检查、备份恢复、文本提取与实际 OOXML 导出 |
| `ai_extensions.rs`、`ai_mcp_client.rs` | Skill 版本快照与按需加载、外连 MCP HTTP/可信 stdio、工具选择和授权 |
| `ai_script.rs`、`ai_api.rs` | 纯 JavaScript 子进程、资源限制、统一作用域 IPC 和应用内只读调度 |
| `mcp_tools.rs`、`mcp_task_filter.rs` | Agent 与 MCP Server 共用的 25 项业务工具、参数定义、权限与筛选；六类写入的预览校验 |

普通对话不提供执行工具。Agent 需要模型通过当前部署的原生工具往返测试；工作区 Agent 默认挂载全部 25 项业务工具。任务、评论和 Wiki 写入先在回滚保存点中生成真实预览，审批后在同一数据库锁内重新检查版本和预览内容；文件写操作沿用具体审批或已有目录创建授权。工具内容不能授予新权限。内部写入和执行证据在同一 SQLite 事务中保存；外部写入结果不明时标记 `outcome_unknown` 并停止自动重发。重新生成/继续回答禁止写入。外部 MCP Server 使用同一业务实现，鉴权后直接执行，不使用桌面对话审批。

事件携带工作区、用户、上下文 revision、runId 和 seq。数据库检查点固定原归属，切区/锁定/撤销会取消相关运行；重启将未结束运行标记为中断。加密终态恢复记录只更新原归属下已有对象，不恢复执行。Skills 固定版本但不自动执行包内脚本；可信 stdio 子进程与纯 JavaScript 沙箱有不同的信任边界。

AI 会话、运行、模型密钥、目录授权、MCP 配置和定时任务不参与 P2P 同步。文件授权只在当前应用和工作区上下文内有效；调度只处理当前已解锁工作区。验证范围见 [测试手册](TESTING.md)，外部工具接入见 [MCP 手册](MCP.md)。

### Anthropic 兼容接口

在“系统设置 → 模型供应商”选择“Anthropic 兼容”，配置服务地址、API 密钥和模型。默认地址为 `https://api.anthropic.com/v1`，支持兼容网关、分页模型发现和手动填写模型 ID。服务根地址自动补 `/v1`；完整 `/messages`、`/models` 地址会规范化，并保留网关路径前缀。

获取模型使用表单当前的服务类型、地址及凭据，不保存供应商或修改已保存配置。保留凭据时仅使用当前用户可访问的供应商密钥。模型列表先使用 `x-api-key` 鉴权，返回 HTTP 401 或 403 时，对同一个模型列表地址尝试 Bearer 鉴权；会话请求继续使用 `x-api-key`。鉴权失败、接口缺失、返回网页与网络超时分别提示，可手动填写模型 ID 后保存。

请求使用 `/messages`、`x-api-key` 和 `anthropic-version: 2023-06-01`。会话转换为顶层 `system`、assistant `tool_use` 与 user `tool_result`；多个工具结果合并为相邻的 user 回合。支持 SSE、完整 JSON、分段工具参数、token 用量、取消及错误脱敏。

`max_tokens` 未设置时为 4096，通用 `stop` 映射为 `stop_sequences`；不支持的 OpenAI 专用参数返回错误。连接测试使用模型默认温度。密钥使用本机系统保护存储，配置读取不返回明文；Agent 模型须通过当前部署的工具往返测试。

## 主题与状态语义

主题入口为 `src/styles/themes/registry.ts`，注册 `light` 和 `dark`；`system` 是偏好，由系统明暗模式解析。兼容主题 ID 经 `migrateThemePreference` 映射到亮/暗主题。启动预加载与 React 共用偏好解析和应用逻辑。

布局和组件使用语义 token；状态组、阻塞和优先级颜色由 `state-tokens.css` 统一，保持跨主题语义。主题目录与新增方式见 [主题维护](../lanmind/src/styles/themes/README.md)。


## 工作区切换与外部授权

切换验证成员资格、更新 revision、停止旧运行时并启动目标运行时；失败回滚上下文。旧后台工作持有永久取消标记，主窗口、速记、桌面日历、通知窗口收到事件后重载。AI 回调和 Wiki 延迟保存固定原上下文；通知校验工作区及 revision。

MCP 和 Web 服务在启用/配置时固定工作区、用户及 revision，授权归属持久化，重启不自动改绑。桌面切换后旧授权失效，Web 旧 cookie 返回 401；需重新启用或配置服务绑定目标工作区；MCP 改绑自动轮换 Token。用户资料更新保留身份 ID，不能通过资料接口切换用户。工作区移除仅清理本机记录，不生成共享删除。

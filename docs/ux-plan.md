# Kustos 用户操作流程与 UI 方案

状态：设计稿。对应前端 Phase F1/F2 的落地目标；UI 文案使用英文，字段和操作含义可中英对照。

## 1. 设计原则

1. **默认只读、默认不选、默认不执行**：扫描和筛选不产生副作用；页面上不存在“一键清理”。
2. **每个有后果的动作都有来源**：候选来自哪条规则、哪个 Preset、哪次扫描，必须在界面可追。
3. **摩擦与风险成比例**：勾选本身可逆，不弹窗；执行、永久删除、提权、导入和批量操作才增加确认层级。
4. **没有死路**：空状态、警告、失败状态都带一个明确的下一步（重新扫描、查看规则、返回审查等）。
5. **退出路径默认安全**：危险确认框的默认焦点在 Cancel；不提供“记住本次授权”；不自动执行。
6. **只使用本地数据**：页面不出现云端状态、登录或上传入口。

借鉴 SillyTavern、VS Code、Obsidian、Linear、Raycast 的交互模式，但不照搬它们的扩展执行模型。

## 2. 全局 Shell

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Window title bar: Options / Window controls (global chrome)            │
│ Sidebar              │ Top bar: Back / Title / Context actions        │
│ Kustos               │                                                │
│  ├ Overview          │                                                │
│  ├ Scan              │                                                │
│  ├ Review            │  Page content                                  │
│  ├ History           │                                                │
│  ├ Regelwerk         │                                                │
│  └ Community         │                                                │
│                      │                                                │
│ Profile: Both        │                                                │
│ Volume: C:            │                                                │
│ Local only  v0.2.0   │  Status bar: scan/plan/execute job / warnings   │
└──────────────────────────────────────────────────────────────────────┘
```

### 全局元素

- **Sidebar**：只放 4 个工作区目的地：Overview、History、Regelwerk、Community；Community 当前是预留窗口。Scan 和 Review 是任务页，不作为一级标签；待审计划从 Overview 的待审提示进入。Settings 不进入主导航，通过窗口标题栏的三点 Options 菜单进入。顶部使用 Kustos logo/品牌，导航标签左对齐并带线性图标（英文标签长度不一致，左对齐更稳定）；底部显示当前 Profile、卷选择、本地状态和版本。
- **Top bar（主页面层级）**：位于右侧主页面内部，左侧是返回按钮和当前页面标题/面包屑；右侧放当前页面的主操作、Profile/卷选择器和 `Ctrl+K` 命令入口。返回按钮靠近侧边栏，只在主页面层级内工作。
- **Window title bar（窗口级 chrome）**：纯自绘、视觉淡化的 42px 顶栏；左侧是空闲的窗口拖动区域，品牌已经移入 Sidebar；右侧是常驻三点 Options 菜单和最小化、最大化/还原、关闭。标题栏空白区域用于拖动窗口，按钮区域不触发拖动。`Local only` 只保留在侧边栏底部，避免标题栏重复。
- **两个系统**：侧边栏负责品牌和 4 个工作区一级入口；右侧主页面负责页面标题、层级返回和内容。窗口标题栏是第三个全局层，只承载全局 Options 和窗口控制；品牌不在这里重复。
- **Status bar**：显示扫描/计划/执行状态、警告数量、是否需要管理员、`Local only`。点击任务状态跳转到对应页面。
- **Command palette**：`Ctrl+K`；只列出当前状态可用的命令，例如 Start scan、Open Regelwerk、Open review。不可用命令显示原因，不安静消失。
- **导航原则**：一级入口保持少量（当前 4 个）；扫描和方案审查属于任务页，从 Overview 进入并通过主页面返回按钮退出；详情页从列表进入，返回时保留筛选/滚动位置；所有跳转都使用 hash 路由，支持刷新后恢复。
- **页面层级**：
  1. Sidebar 工作区页：Overview / History / Regelwerk / Community。
  2. 任务页：Scan 和 Review，主页面内显示 `Task` 标识和返回按钮；不作为 Sidebar 标签。
  3. 更高层确认：`Confirm this plan` 使用模态对话框，避免把高风险确认混在审查列表中；扫描中的二次确认也优先使用模态层，而不是新增侧栏页。
- **Overview 与 Regelwerk 分工**：Overview 是聚合和快照层，只显示已安装 pack 的精简列表与 `Manage Regelwerk` 入口；Regelwerk 标签页是唯一的管理层。Overview 不再重复完整预设表和 `Open Regelwerk` 主按钮，避免两个地方同时承担管理职责。

### 参考与取舍（酷狗音乐、腾讯云控制台、Epic Launcher）

- **酷狗音乐**：左侧是持久化的库导航，右侧是内容区，顶部搜索/分类属于当前内容区的局部工具，底部播放器是全局层；首页的卡片和推荐是快捷入口，不替代“我的音乐”等库页面。
- **腾讯云控制台**：顶部是全局账户/搜索/工具层，下面产品域用页签，工作台首页用资源卡和“最近访问”做聚合；真正的资源管理留在对应产品页。首页快捷入口与管理页可以有交叉，但不会在首页重建一套完整管理表。
- **Epic Launcher**：参考其高对比的扁平深色表面、粗体大写导航/分区标题、实心选中态和稀疏边框，而不是照搬其蓝色、游戏封面或商店卡片。Kustos 保留自己的暖金和 serif 品牌，只把导航和内容标题改成更硬朗的大写节奏。
- **Kustos 当前方案**：
  - L0 窗口 chrome：无品牌，只有 Options 和窗口控制；
  - L1 Sidebar：logo + 工作区四个入口；
  - L2 任务页：Scan / Review，主页面返回；
  - L3 模态：方案确认；
  - Overview 只做快照和快捷入口，Regelwerk 是唯一管理页；Scan 不是 Sidebar 标签，从 Overview 进入，避免保留一个厚重的常驻扫描页。

### 路由与跳转

| 路由 | 页面 | 入口 |
|---|---|---|
| `#/overview` | 首页 | 启动默认页、Sidebar |
| `#/scan` | 扫描任务：设置和结果 | 首页主 CTA、命令面板；不是 Sidebar 标签 |
| `#/scan/:scanId` | 某次扫描任务 | 扫描完成、历史详情 |
| `#/review` | 待审计划任务 | 首页待审提示、Build plan 后 |
| `#/review/:planId` | 计划审查 | Build plan 后 |
| `#/execute/:executionId` | 执行进度/结果 | 确认执行后 |
| `#/history` | 历史与审计 | Sidebar、执行完成页 |
| `#/history/:executionId` | 执行详情 | 历史列表、执行结果 |
| `#/regelwerk` | Preset 列表 | Sidebar、Overview 快照入口 |
| `#/regelwerk/:packId` | Pack 详情 | Regelwerk 列表、扫描结果中的规则链接 |
| `#/community` | 社区窗口预留页 | Sidebar；当前无网络能力 |
| `#/settings` | 设置 | 标题栏 Options 菜单（不占 Sidebar） |

## 3. Overview 首页

首页不让用户面对一片空白，而是永远回答三个问题：**现在是什么状态、下一步做什么、数据是否可信**。

当前预览阶段的实现刻意减少卡片：构建信息用开放式 metric band，流程用无边框行，Regelwerk 用紧凑快照和 `Manage Regelwerk` 入口；不把每个区域都做成独立卡片。

### 有最近一次扫描时

```text
Overview                         [Run scan]  Ctrl+K
┌─────────────────────────────────────────────────────────────┐
│ Pending: 1 plan needs review                 [Review plan] │
├─────────────────────────────────────────────────────────────┤
│ C:  [used 82%]  Total / Free / Last scan: 10 min ago        │
│ D:  [used 61%]  Total / Free / Last scan: never            │
├─────────────────────────────────────────────────────────────┤
│ Last scan: 42 candidates · 3.4 GB · 3 warnings  [Details]  │
│ Risk: safe 18 / caution 22 / dangerous 2 / protected 0      │
│ Categories: office 12 · dev 24 · browser 6                  │
├─────────────────────────────────────────────────────────────┤
│ Regelwerk: 3 packs enabled · builtin.core 0.1.0 ... [Manage] │
├─────────────────────────────────────────────────────────────┤
│ Recent activity: last plan approved, last execution ...     │
└─────────────────────────────────────────────────────────────┘
```

元素分配：

- **主 CTA**：`Run scan`。打开 Scan 页面并沿用当前 Profile；不是立即清理。
- **待审计划横幅**：只有存在 plan 时出现；点击进入 Review，不提供“直接执行”。
- **卷卡片**：每卷总容量、已用/剩余、最近扫描时间；点击可筛选该卷的扫描结果。没有扫描过的卷显示 `never`，不伪造数据。
- **最近扫描摘要**：候选数、预计可释放空间、风险分布、分类分布、警告数；`Details` 跳转到该次 scan。
- **Regelwerk 状态**：启用的规则包、版本和可查看风险的入口；点击进入管理页。
- **最近活动**：最近几条 plan/execution/audit 事件，点击进入 History。
- **安全条**：固定说明 `Nothing is changed without a reviewed plan`；这不是宣传语，而是状态说明。

### 首次启动 / 没有扫描时

首页显示一个窄的引导卡片，而不是空图表：

1. 选择 Profile：`Office` / `Developer` / `Both`（可跳过，设置中可改）。
2. `How it works` 五步：Scan → Plan → Review → Confirm → Execute → Verify/Undo。
3. 主 CTA：`Run a read-only scan`。
4. 次操作：`Browse Regelwerk`（查看规则）、`Settings`（先设置根目录/保护项）。

没有最近活动时，最近活动卡片显示解释文字和 `Run your first scan`，不显示空列表。

## 4. Scan：设置、进度、结果

### 4.1 扫描设置

- Profile 选择（Office / Developer / Both）和 `Packs` 多选；默认跟随设置。
- 卷/根目录：默认 `System and current user`，其他固定盘需要用户显式勾选；网络盘和可移动盘默认不勾。
- 显示将使用的规则包版本、规则数量、预计扫描范围；提供 `Open Regelwerk` 链接。
- 主按钮 `Start read-only scan`；页面明确写 `No files are changed during this step`。

### 4.2 扫描进行中

- 阶段条：`Discovering → Matching → Aggregating → Complete`；每个阶段可展开统计。
- 当前路径只显示尾部摘要，不刷屏；提供取消按钮；取消后显示已完成的部分结果和 `Rescan`。
- 顶部小字：`Read-only`；进度事件批量刷新。
- 取消扫描不产生 plan，也不保留任何执行权限。

### 4.3 扫描结果页

```text
Scan results: 42 candidates · 3.4 GB       [Rescan] [Build plan (0 selected)]
[Search path/rule…] [Risk v] [Category v] [Pack v] [Only warnings]
┌──┬──────────────┬────────────┬───────┬────────┬────────────┬──────────┐
│☐ │ Name / Path  │ Category   │ Risk  │ Size   │ Modified   │ Action   │
├──┼──────────────┼────────────┼───────┼────────┼────────────┼──────────┤
│☐ │ npm-cache    │ dev        │caution│ 1.2 GB │ 2026-12-18 │ …        │
│  │ %LOCALAPPDATA%\...                                      │
└──┴──────────────┴────────────┴───────┴────────┴────────────┴──────────┘
```

表格列：

- 选择框：默认全部未选；点击行打开详情，不切换勾选。
- Name / Path：名称优先，路径作为次行；长路径省略中间，详情中显示完整路径。
- Category：`temp / browser / office / dev / system / other`。
- **Risk**：同时承担“重要程度”语义：`Safe / Caution / Dangerous / Protected`；字体颜色加图标/文字，不只靠颜色区分。P0 数据没有独立 priority 字段，先不伪造“重要性”列；后续用户 pin/重要标记作为 policy 功能加入，并明确它不会降低 Risk。
- Size、Files、Modified。
- 结果较多的表使用虚拟滚动，后端分页；表格不一次加载全部候选。

**文件列表选项**（行内操作 + 右键菜单）：

- `Reveal in Explorer`：在资源管理器中跳到所在位置/选中文件。
- `Inspect`：打开详情抽屉，展示命中规则、证据、路径、大小、修改时间、应用关闭/提权要求。
- `Copy path`。
- `Add to selection` / `Remove from selection`。
- `Open rule`：跳到 `Regelwerk` 中对应规则详情。
- 不出现 `Delete`、`Clean now`、`Run` 作为直接行操作。

**详情抽屉**：

- 显示全部 Path、Rule ID、Preset ID/版本、风险、条件、`requires`、`Evidence`。
- 提示 `This is a candidate, not an authorization`。
- 跳转链接：`Open rule`、`Open pack`、`View scan warnings`。

**选择与底部操作栏**：

- 选择后固定显示：`N selected · X GB · Risk: safe N / caution N / dangerous N / protected N`。
- 主按钮 `Build plan`（不是 Execute）；它把选择交给 Go 计划层，跳转 Review。
- `Select all visible` / `Select by filter` 属于批量选择，需在菜单里明确范围（当前筛选/当前分类/仅 Safe 等），并弹出摘要确认；不允许隐式全选。
- Protected 项不可勾选，显示锁图标与原因。
- `requires.appClosed` 的项在详情/风险列中显示需要关闭的应用；扫描时不自动杀进程。

## 5. Review：计划审查

```text
Review plan #K-7F3A                   [Back to results] [Cancel]
┌─────────────────────────────────────────────────────────────┐
│ 7 items · 2.4 GB estimated · Requires elevation: No         │
│ Risk: safe 3 / caution 4 / dangerous 0                      │
│ Packs: builtin.dev 0.1.0 · builtin.core 0.1.0               │
├─────────────────────────────────────────────────────────────┤
│ Preflight: 2 warnings · 0 apps need closing                 │
├─────────────────────────────────────────────────────────────┤
│ Item list (grouped by risk/category)                         │
│ [Inspect] [View rule] [Reveal in Explorer]                   │
├─────────────────────────────────────────────────────────────┤
│ Dry-run summary / warnings                                   │
├─────────────────────────────────────────────────────────────┤
│ ☐ I reviewed the plan and understand the listed effects     │
│ [Execute plan]  (disabled until confirmation is complete)   │
└─────────────────────────────────────────────────────────────┘
```

- 计划 **不可变**：要改选择，点击 `Back to results` 重新选择并生成新 plan；不在 Review 页直接编辑。
- 风险、预计释放、提权需求、需要关闭的应用、警告和规则包版本放在最上方。
- 执行按钮只有在用户完成确认后才启用；默认焦点在 Cancel。
- 确认挑战按风险升级：
  - Safe：审查勾选 + 选择动作策略（回收站/隔离区）。
  - Caution：输入计划 ID 或确认短语；显示该计划摘要。
  - Dangerous：输入完整确认短语，要求确认风险项清单；如果有永久删除选项，必须明确选择。
  - 需要管理员：启动独立的权限辅助进程，UAC 提示绑定到当前计划；不在主应用内静默提权。
- **二次确认内容**：项目数、总大小、危险项数量、是否永久删除、是否需要管理员、受影响的应用；确认框不隐藏细节。
- 确认通过后进入执行页；取消返回 Review，不消耗授权。

## 6. Execute：进度、结果、撤销

- 执行页显示计划 ID、逐项状态、已处理/总数、已释放空间、跳过/失败数量。
- 可取消剩余项目；取消不会伪装成“已全部完成”。
- 执行完成后自动进入 Verify 结果：
  - 成功 / 失败 / 跳过数量；
  - 实际释放空间；
  - 回收站/隔离区可撤销入口；
  - `Open history`、`Scan again`。
- 回收站和隔离区明确区分：**移入回收站并不等于空间立即释放**，界面显示对应的说明。
- 永久删除、不可撤销的项在执行后不能提供 Undo 按钮，只能显示审计信息。
- 直接关闭执行页不丢失执行记录；从 History 可以继续查看/撤销可用项。

## 7. History 历史与审计

- 列表字段：时间、来源（UI/CLI）、Profile、规则包版本、计划 ID、执行状态、释放空间、可撤销状态。
- 筛选：日期、状态、卷、分类、规则包；详情：
  - 计划快照、确认记录、执行逐项结果、警告、校验结果；
  - `Undo`（仅策略支持时）、`Reveal in Explorer`、`Export audit JSON`；
  - 不可撤销的项目明确标注。
- 历史记录来自本地日志，不提供上传或云端同步入口。

当前实现：History 列出本地持久化的扫描会话和有效计划，支持重新打开扫描或计划；执行记录、审计导出、撤销和详细筛选仍待实现。

## 8. Regelwerk：预设显示、导入、修改

### 8.1 Pack 列表

```text
Regelwerk                                      [Import pack] [Open folder]
[Search] [Source v] [Risk v] [Profile v]
┌──────────────────────────────┬────────┬─────────┬──────────┬────────┐
│ Pack                         │ Version│ Rules   │ Trust    │ Status │
├──────────────────────────────┼────────┼─────────┼──────────┼────────┤
│ builtin.core                 │ 0.1.0  │ 4       │ built-in │ enabled│
│ builtin.office               │ 0.1.0  │ 3       │ built-in │ enabled│
│ community.acme-office        │ 2.0.0  │ 12      │ unverified│ disabled│
└──────────────────────────────┴────────┴─────────┴──────────┴────────┘
```

每行/卡片的选项：

- `Inspect pack`：规则表、来源、许可证、版本、需要的最低引擎版本。
- `Reveal in Explorer`：定位到 `preset.json` 所在目录。
- `Copy path`。
- `Enable / Disable`：启用包不是执行；有危险规则时先显示摘要确认。
- `Pin version` / `Check for update` / `View diff`：更新前展示变更；不静默覆盖用户修改。
- `Fork to user pack`：复制内置包为可编辑副本，原包保持只读。
- `Delete user pack`：需确认；内置包不可删除。

### 8.2 Pack 详情与规则文件

规则列表列：Rule Name / ID、Category、Risk、Scope、Conditions、Requires、Paths、Source、Enabled、Actions。

- `Reveal rule file`/`Reveal in Explorer`：定位 `preset.json`。
- `Copy rule path`/`Copy JSON`。
- `Test rule`：选择目录后只读测试匹配结果，链接到“查看候选”；不执行删除。
- 内置规则只读；编辑入口指向 `Fork to user pack`。
- `Dangerous` 规则启用/导入需要摘要确认；`Protected` 路径始终显示为硬保护，不能通过 UI 绕过。
- 规则列表可按 category/risk/importance 筛选；“重要程度”展示 Risk，并可额外显示用户 pin/保护标记（后续 policy 功能）。

### 8.3 导入 Preset

流程固定为：

1. 选择文件 → 2. 解析/校验 → 3. 展示完整规则清单 → 4. 用户选择启用的规则 → 5. 明确确认导入 → 6. 导入后默认 **disabled**。

导入预览必须显示：

- Pack ID、版本、作者/来源、许可证、schema 版本；
- 每条规则的路径、条件、风险、建议动作、`requires`、测试状态；
- 校验错误、受保护路径、重复规则 ID、缺失许可证、未知动作；
- 不支持的格式/动作标红，不能导入。

不提供“一键按推荐全部启用”；导入和启用是两个动作。社区包显示 `unverified`，内置/已验证包有不同标记；需要时可扩展签名验证，但签名永不等于执行授权。

### 8.4 修改用户 Preset

- 从内置包 Fork 后编辑；编辑页提供 JSON 预览和字段校验。
- 保存前再次校验；保存后重载匹配器，下一步扫描才使用新规则。
- 修改/删除用户包、修改影响现有扫描结果的规则，需要摘要确认；旧 plan 自动失效并提示重新生成。
- 规则变更以版本/修订号记录，过程文档和 changelog 同步记录。

## 9. Settings（通过 Options 菜单进入）

Settings 不占 Sidebar 一级入口；窗口标题栏的三点 Options 按钮打开一个菜单，包含 Settings、Reload workspace data 和 About Kustos。进入 Settings 后，右侧主页面顶栏的返回按钮回到上一级页面。

### Options 与直接 Settings 按钮的取舍

- 如果菜单里**只有 Settings**，直接使用一个齿轮/Settings 按钮更清楚，点击层级更少。
- Options 的价值在于承载**应用级动作**，而不是换一种方式进入设置：目前至少包括 Settings、Reload workspace data、About Kustos；后续还可扩展键盘快捷键、打开本地数据目录、导出诊断、更新检查（仅用户主动）。
- 因此当前保留 Options；如果未来菜单缩减到只剩 Settings，应改回直接 Settings 按钮，避免为了保留菜单而保留菜单。
- Kustos logo 放在 Sidebar 顶部作为静态品牌，不承担菜单或首页导航功能。

当前实现：本地 `settings.json` 保存 Profile、确认等级、执行策略、扫描根 Allow-list、保护扩展、规则启用/禁用覆盖和风险提高覆盖；Regelwerk 页面可编辑风险并重置，Settings 页面可选择 Office / Developer / Both、确认等级、Kustos quarantine / Windows Recycle Bin、保存扫描根和保护扩展，并显示数据目录、settings 版本和覆盖数量。风险阈值、永久删除策略和保留策略仍待实现。

- Profile（Office / Developer / Both）及默认 Preset；显示启用包的影响范围。
- 扫描根/卷、保护路径扩展、风险阈值、确认等级、回收策略、保留期、审计导出。
- 用户 pin/“重要”标记列表；始终在引擎硬保护之上叠加。
- UI 密度、主题、减少动效；无障碍设置。
- `Reset to defaults` 需要二次确认；无遥测并默认无网络访问。

## 10. 菜单与二次确认矩阵

| 动作 | 立即执行 | 二次确认 | 额外摩擦 |
|---|---|---|---|
| 切换页面、打开详情、筛选、排序 | ✓ | | |
| 勾选单行、取消勾选 | ✓ | | 勾选不产生执行 |
| `Select all visible` / 按条件批量选择 | | ✓（范围、数量、大小、风险摘要） | 不能让“全选”隐式发生 |
| `Reveal in Explorer` / `Copy path` / `Inspect` | ✓ | | 只读 |
| `Build plan` | | 不需要弹窗；进入 Review | Review 页是摩擦点 |
| 在 Review 中修改选择 | | | 返回 Scan 重新选择；新建 plan |
| `Execute` | | ✓ 计划摘要 + 风险清单 | Caution/Dangerous 输入挑战短语；管理员走 helper |
| 永久删除 | | ✓ | 最高等级、不可撤销提示 |
| 启用/禁用单个规则 | ✓（风险 Dangerous 时确认） | | 受保护规则不可禁用覆盖 |
| 启用新 Pack | | ✓（规则数/风险摘要） | 导入后默认 disabled |
| 导入 Pack | | ✓（预览后） | 校验失败不可确认 |
| Pack 更新 | | ✓（diff） | 不自动覆盖用户修改 |
| 删除用户 Pack / Reset to defaults | | ✓ | 不可恢复提示 |
| 空回收站 | | ✓ | 建议独立动作，不混入普通清理 |
| `Cancel scan` / `Cancel execution` | ✓ | | 取消不等于回滚已完成项 |

所有确认框：

- 标题写清具体对象（如 `Execute plan K-7F3A`），不只写 `Confirm`。
- 展示数量、大小、风险、规则来源；危险项单独列。
- 默认焦点在 Cancel；Enter 不能误触确认。
- 不提供 `Always allow`、`Remember my choice` 或静默定时执行。

## 11. 空状态、加载、错误

- **首次启动**：Profile 选择 + 只读说明 + 开始扫描。
- **无扫描**：`No scan yet` + CTA，不显示 0 容量图。
- **无候选**：说明可能原因（规则包未启用/路径无匹配/条件太严），提供 `Scan again`、`Open Regelwerk`。
- **无待审计划**：说明需要先在 Scan 选择，提供 `Go to Scan`。
- **无历史**：说明执行后会记录，提供 `Start scan`。
- **后端不可用**：提示 `Kustos backend is not reachable`，给出重启/启动方式；不要显示假成功。
- **部分成功/失败**：结果页保留每一类数量与原因，不能只显示绿色成功。
- **加载中**：骨架/进度条，不闪烁假数据。

## 12. 键盘与命令面板

- `Ctrl+K`：打开命令面板；命令来自 Command Registry，动态按当前状态显示。
- 常用：`Start scan`、`Open review`、`Open Regelwerk`、`Open history`、`Toggle sidebar`、`Reload results`。
- 不可用命令显示 disabled 原因（例如 `No confirmed plan`）。
- 所有主要操作可键盘完成；焦点可见；Esc 关闭抽屉/对话框；确认框支持键盘但不允许 Enter 误执行。
- 快捷键在设置/帮助中可查，不在主界面堆满提示。

## 13. 与后端的接口对应

| UI 动作 | 需要的能力 | 状态 |
|---|---|---|
| Scan setup / progress / results | `StartScan`、`CancelScan`、`GetScanPage`、progress events | P0 待补 session/分页与绑定 |
| Build plan | `PlanBuild` | P1 |
| Review preflight | `PlanGet` / `PlanPreflight` | P1 |
| Confirm | `PlanChallenge`、`PlanConfirm` | P1 |
| Execute | `ExecStart`、`ExecCancel`、`ExecStatus` | P1 |
| Verify/Undo | `ExecVerify`、`ExecUndo` | P1 |
| History | `HistoryList`、`HistoryGet` | P1 |
| Regelwerk | `RulesList`、`RulesSave`、`RulesTest`、`PresetImport` | F4/P1 |
| Settings | `SettingsGet`、`SettingsUpdate` | P1 |

## 14. 验收清单

- [ ] 首页在“首次启动 / 无扫描 / 有扫描 / 有待审计划”四种状态下都有明确下一步。
- [ ] 任意位置都无法绕过 Review 直接触发 Execute。
- [ ] 扫描结果默认零勾选；全选/批量选择必须确认并显示范围。
- [ ] 候选行可以打开详情、Reveal in Explorer、查看规则；没有直接删除入口。
- [ ] Review 页确认前执行按钮禁用；确认框默认焦点在 Cancel。
- [ ] 导入 Pack 默认 disabled；必须经历校验 → 预览 → 显式启用。
- [ ] 内置 Pack 只能 Fork 后编辑；更新不会静默覆盖用户修改。
- [ ] 危险/管理员/永久动作具有升级摩擦与审计记录。
- [ ] 所有空状态、加载失败、部分失败都有可见解释和回退路径。
- [ ] 大结果集使用分页/虚拟化；事件进度批量刷新。
- [ ] UI 测试使用 fake bridge；Go 安全测试仍是最终依据。

## 15. 视觉、仪表盘与个性化

### 15.1 功能入口与侧边栏的分层

成熟桌面工具的共同点不是“入口越多”，而是**一级入口少、主动作随上下文出现、高级功能可搜索**：

- **Sidebar**：只放 4 个一级入口：Overview、History、Regelwerk、Community；其中 Community 是预留窗口，当前只展示本地占位说明，不联网。Scan/Review 是任务页，不作为 Sidebar 标签。Settings 放在标题栏 Options 菜单里，不占主导航。顶部是 logo/品牌；导航文字更大、左对齐并配线性图标；每条都有当前态；侧边栏可折叠，折叠后保留图标和 tooltip。
- **顶栏**：放当前页面的主操作（Overview 的 `Run scan`、Review 的 `Review plan`、执行页的 `Cancel`），避免主按钮散落在内容区。
- **Overview 就是 Dashboard**：不新增“Dashboard”与“Overview”两个重复入口。
- **高级功能**：命令面板（`Ctrl+K`）、设置、详情抽屉中的上下文操作；不把每个规则开关做成侧边栏项目。
- **分组与固定项**：Sidebar 底部固定 Profile、当前卷、Local only、版本、帮助/快捷键入口；这些是状态而不是功能。
- **禁止**：超过两层的主导航、为每个 Pack 建一个侧边栏项、在侧边栏堆叠设置细项。

参考：VS Code 的 Activity/Sidebar 分层、Obsidian 的本地工作区与主题、Linear 的克制侧栏与命令体系、Raycast 的命令优先入口。Kustos 保留稳定的一级结构，把自由度放到 **主题、密度、背景和命令面板**，而不是重新排列信息架构。

### 15.2 仪表盘与图表美化原则

Overview 的数据区采用“数字优先、图表辅助”：

- **卷卡片**：环/条图只表达 usage，旁边必须有总量、已用、剩余、最近扫描时间这些文字数字；没有扫描时显示 `Never scanned`，不画假环。
- **风险分布**：优先用横向 stacked bar + 文本计数；风险颜色固定语义（safe/caution/dangerous/protected），不随主题变化。
- **分类分布**：横向条形图，按空间降序，默认只显示前 5 类 + `Other`；可展开全部；图例和数值同时存在。
- **历史趋势**：只有足够历史后才出现 sparkline（如每次扫描的候选空间、实际释放空间）；没有数据时显示说明，不画零线。
- **克制原则**：不使用 3D、旋转饼图、密集网格、彩虹渐变或装饰性无意义动画；每张图都必须能在 5 秒内回答一个问题。
- **可读性**：数值使用 tabular numbers；图表支持键盘/读屏文本替代；深色/浅色主题都检查对比度；空状态显示“为什么没有数据”和下一步 CTA。
- **技术**：优先 visx/d3 绘制 SVG 图表，颜色来自设计令牌；避免默认图表库主题直接覆盖品牌视觉。图表组件统一封装空状态、加载、错误和响应式尺寸。

### 15.3 壁纸、主题与品牌表达

允许个性化，但只在**不影响安全与数据阅读**的区域：

- **主题**：提供 Graphite（默认深色）、Parchment（浅色/纸张感）、Midnight（深蓝）；支持单一强调色选择（品牌金、青、紫等有限预设）。
- **壁纸**：
  - 范围：Overview 顶部 hero、Sidebar 背景或整个 shell 的底层环境；**不放在**扫描结果表、Review、执行进度和确认对话框后面，或至少这些区域使用高对比不透明面板。
  - 用户选择本地图片，复制到应用本地数据目录；不联网、不自动下载；取消失败不影响应用。
  - 控件：图片、模糊 0–24px、暗化 0–70%、重置为默认；只能在设置或 Overview 的 `Customize` 中修改。
  - 所有壁纸必须叠加 scrim；文字/风险色以可读性为准；用户可一键恢复默认专业主题。
  - 安全确认框始终不透明，不受壁纸影响。
- **品牌**：Kustos 的衬线字标、方形/盾形 K 标记、深色底 + 暖金强调色保持稳定；吉祥物 Heinzel 只用于装饰、空状态和社区，不进入确认/执行关键路径。
- **动效**：页面切换、抽屉和进度使用 120–220ms 的克制过渡；尊重 `prefers-reduced-motion`；不自动循环播放装饰动画。
- **密度**：支持 Compact / Comfortable；默认 professional 布局优先，艺术化通过主题/壁纸/品牌图形，而不是牺牲信息密度。

参考：Obsidian 的主题/CSS 片段、Notion 的封面图、SillyTavern 的主题/背景自定义；但 Kustos 的壁纸范围更窄，安全操作区永远保持不透明。

### 15.4 列表的“选择”交互：行焦点与勾选分离

对“第一次点击选行，第二次点击勾选”的建议，产品上采纳其**核心意图**，但不强制用户在同一控件上点两次：

- **第一次点击行**：设置 row focus / 打开详情抽屉/Pane，行高亮只表示“当前查看”，不等于已选中。
- **点击 checkbox**：勾选/取消勾选，进入“待计划选择”；checkbox 始终可见，悬浮只是强化 affordance，不隐藏它。
- **直接点击 checkbox**：允许一次完成选择；这是成熟邮件客户端/文件管理器的常见做法，避免让用户困惑“为什么点两下才选中”。
- **行焦点与勾选必须视觉分离**：focus 用边框/背景，selected 用 checkbox + 弱强调色；底部选择摘要只统计 selected。
- **单选场景**：用 radio 或“打开详情后选择此项目”按钮；不要用 checkbox 伪装单选。
- **多选**：Shift/Ctrl 作为可选快捷操作；`Select all visible` 等批量操作必须走范围摘要确认。
- **键盘**：方向键移动行焦点，`Enter` 打开详情，空格只在 checkbox 获焦时切换；不可用 `Ctrl+A` 静默全选。
- **不可选项目**：protected 项 checkbox 显示锁和原因；reparse/locked 项同样不可选。
- **本质**：选择不是授权；无论一次还是两次点击，最终都必须经过 `Build plan → Review → confirm`。

验收：

- [ ] Sidebar 只有 4 个一级入口（Community 为预留占位）；Scan/Review 是任务页；Settings 通过标题栏 Options 菜单进入，Overview 同时承担 Dashboard 职责。
- [ ] Options 至少包含两个应用级动作时才保留为菜单；只剩 Settings 时改为直接 Settings 按钮。
- [ ] 每个 Dashboard 图表都有数字、标签、空状态和加载/错误状态。
- [ ] 行焦点与 checkbox 选中具有不同视觉状态；勾选不会被行点击误触发。
- [ ] 壁纸仅使用本地图片；可模糊/暗化/重置；安全确认区和数据表保持可读。
- [ ] 主题/壁纸/密度设置不影响 Risk 颜色语义和键盘可达性。

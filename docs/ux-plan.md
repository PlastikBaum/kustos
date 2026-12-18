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
│ Sidebar              │ Top bar: Breadcrumb / Title / Context actions  │
│ Kustos               │                                                │
│  ├ Overview          │                                                │
│  ├ Scan              │                                                │
│  ├ Review            │  Page content                                  │
│  ├ History           │                                                │
│  ├ Regelwerk         │                                                │
│  └ Settings          │                                                │
│                      │                                                │
│ Profile: Both        │                                                │
│ Volume: C:            │                                                │
│ Local only  v0.2.0   │  Status bar: scan/plan/execute job / warnings   │
└──────────────────────────────────────────────────────────────────────┘
```

### 全局元素

- **Sidebar**：固定 6 个一级入口；底部显示当前 Profile、卷选择、本地状态和版本。Review 有待处理计划时显示一个小红点/数字，不使用弹窗打断。
- **Top bar**：左侧是当前页面标题和面包屑；右侧放当前页面的主操作、Profile/卷选择器、`Ctrl+K` 命令入口。
- **Status bar**：显示扫描/计划/执行状态、警告数量、是否需要管理员、`Local only`。点击任务状态跳转到对应页面。
- **Command palette**：`Ctrl+K`；只列出当前状态可用的命令，例如 Start scan、Open Regelwerk、Open review。不可用命令显示原因，不安静消失。
- **导航原则**：一级入口不超过 6 个；详情页从列表进入，返回时保留筛选/滚动位置；所有跳转都使用 hash 路由，支持刷新后恢复。

### 路由与跳转

| 路由 | 页面 | 入口 |
|---|---|---|
| `#/overview` | 首页 | 启动默认页、Sidebar |
| `#/scan` | 扫描设置和结果 | 首页主 CTA、Sidebar、命令面板 |
| `#/scan/:scanId` | 某次扫描结果 | 扫描完成、历史详情 |
| `#/review` | 待审计划 | Review 徽标、首页待审提示 |
| `#/review/:planId` | 计划审查 | Build plan 后 |
| `#/execute/:executionId` | 执行进度/结果 | 确认执行后 |
| `#/history` | 历史与审计 | Sidebar、执行完成页 |
| `#/history/:executionId` | 执行详情 | 历史列表、执行结果 |
| `#/regelwerk` | Preset 列表 | Sidebar、首页规则卡 |
| `#/regelwerk/:packId` | Pack 详情 | Regelwerk 列表、扫描结果中的规则链接 |
| `#/settings` | 设置 | Sidebar、页面右上角 |

## 3. Overview 首页

首页不让用户面对一片空白，而是永远回答三个问题：**现在是什么状态、下一步做什么、数据是否可信**。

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

## 9. Settings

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

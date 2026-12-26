# TeaMCP

在 **Antigravity** 的原生会话里把任务交给 **Codex**，收到交付后由原主会话验收。也支持反向派发。

两个客户端直接使用同一个本地项目目录。任务可以在执行方的原生会话中继续讨论，主会话用 `history` 读回续聊，用 `delegate` 将返工交回同一条会话。无需新聊天界面、常驻网页或 Git worktree。

[让 Agent 安装](./INSTALL.md) · [下载 Windows ZIP](https://github.com/RaySnow/teamcp/archive/refs/tags/v1.1.3.zip) · [离线安装说明](./安装说明.txt) · [MIT License](./LICENSE)

## 在另一台电脑上安装

把这段话发给新电脑上能运行 PowerShell 的 Agent。

> 请按 https://github.com/RaySnow/teamcp/blob/v1.1.3/INSTALL.md 安装 TeaMCP。Antigravity 主控，Codex 执行。请检查脚本，补齐依赖，完成注册和自检，保留已有配置。请在结果中给我子任务设置链接。需要我登录或确认权限时再提醒我。

也可以手动把 ZIP 解压到固定可写目录，双击 **install.cmd**，或在程序目录运行以下命令。

```powershell
.\install.cmd --with-deps
```

安装或升级时会尝试打开[子任务设置](http://127.0.0.1:47631/)。本版本的页面还没在前台成功显示时，MCP 首次实际派工会再尝试一次。随时可以在主会话说「**用 teamcp 打开子任务设置**」，或双击 [start.cmd](./start.cmd)。

安装程序复用已有的 Node.js 和 Codex CLI。缺少时尝试用 WinGet 安装 Node.js LTS，用 npm 在本目录安装 Codex CLI 0.177.4。请自行登录 [Antigravity App](https://antigravity.google/download/) 和 [Codex 桌面版](https://chatgpt.com/codex?app-landing-page=true)，并按自检提示完成 CLI 登录。当前验证环境为 Windows x64、Node.js 24.6.0 和 Codex CLI 0.177.4。

在 Windows 上使用 Codex 执行任务时，请确认自检中的「Codex 编辑权限」和「PowerShell 沙箱写入」均已通过。升级旧版后，请在主客户端重新加载 TeaMCP，让新代码生效。

## 第一次派发

1. 在 Antigravity 中打开一个本地项目。已打开的客户端可能需要重新加载 MCP 服务。新安装的服务名是 `teamcp`。同一安装路径下的旧版 `relay` 或 `paigong` 保留原名称和权限，请以 [check.cmd](./check.cmd) 的输出为准。
2. 请主会话「用 teamcp 的 history 列出当前项目的子任务，不要创建任务」。首次返回空列表即可确认已接入。
3. 发出下面的任务。Codex 最近会话里可按 `TeaMCP` 或任务编号前八位查找。执行过程使用你自己的客户端和账号额度。

> 用 teamcp 把当前项目的代码检查交给 Codex。只读检查，列出最值得修复的三个问题和对应文件位置。收到结果后，请你逐条核验。

> 用 teamcp 查询刚才的子任务，看看我在 Codex 里续聊后有没有新结论。

> 把第二个问题交回原子任务修复，允许修改项目文件。完成后核查改动和测试结果。

双击 [start.cmd](./start.cmd) 打开[子任务设置](http://127.0.0.1:47631/)，可以更换执行方、选择模型和思考强度、开关自动补建项目。保存后可双击 [stop.cmd](./stop.cmd) 停止网页服务。MCP 由主客户端通过标准输入输出启动，独立于网页运行。

## 指定子任务模型和思考强度

在[子任务设置](http://127.0.0.1:47631/)选择执行方、子任务模型和思考强度，点「保存设置」。两端各自记住一组新任务默认值。「跟随客户端」表示 TeaMCP 省略该参数。主会话继续使用它自己的模型设置。

只想指定一次时，直接在主会话里说下面这样的话。模型 ID 和可用档位以本机设置页为准。

> 用 teamcp 把当前项目的代码审查交给 Codex，使用默认模型，思考强度 high，只读检查。完成后你来验收。

> 让刚才那个子任务用 xhigh 再检查一次边界条件，复用原会话。

这些选项分别对应 `delegate` 的 `model` 和 `effort`。明确指定的参数优先，续聊和返工沿用该任务上次的选择。更换模型时请重新指定强度，否则 TeaMCP 省略强度参数。工具返回的 `requested` 只记录 TeaMCP 传入的选项。

- Codex 的选项从本机 App Server 获取。可只指定强度。当前模型不支持该强度时会停止并列出可用值。
- 选择 Antigravity 后，TeaMCP 通过 [agy models](https://antigravity.google/docs/cli/reference/) 读取 CLI 当前账号的可用模型。带 High、Medium 等标记的选项各有独立 ID，派发时原样传给 Sidecar 的 `--model`。思考强度无需再选。请确保 CLI 和桌面端登录同一账号，切换账号后点击「刷新模型」。
- 缺少 CLI 时，可在设置页按需安装 Google 官方 Antigravity CLI 1.6.4 到 `.tools/antigravity-cli`。下载约 320 MB，校验 SHA-512，不改系统 PATH。已有 CLI 可设置 `TEAMCP_AGY_EXE` 指向 `agy.exe` 后重启设置服务。也可直接跟随客户端，或手填模型 ID（包括旧版的 `flash_lite`、`flash`、`pro`）。无效 ID 可能触发客户端回退。
- 已打开的旧客户端需要刷新 TeaMCP 的 MCP 服务后才能识别新参数。旧版 Antigravity 执行桥接若提示不支持指定模型，需要更新并重启派工自动化。

## 项目和执行方

- **Antigravity 派发给 Codex**。主会话向工具提供本地项目根目录，TeaMCP 从主客户端读取项目名称。按规范化后的目录匹配 Codex 项目。找到就复用，保留原名和全部已有设置。找不到时，只用项目名称和当前工作目录调用 Codex App Server 的 `project/create`。任务会话绑定返回的项目 ID。Codex 桌面项目侧栏可能与 App Server 的项目列表不同步，尤其是已有项目内的子目录。可以通过「最近会话」找到任务，需要侧栏分组时在桌面端添加该文件夹。
- **Codex 派发给 Antigravity**。在设置页改选 Antigravity 并保存，随后在 Codex 主会话调用。新工作目录会生成本机 Sidecar 配置，名称取自源项目，目录权限仅请求该工作目录。请在 Antigravity 的「自动化」中核对并启用，再让主会话重试。之后复用已启用的桥接。Antigravity 的 `agentapi` 将会话放进自动化专属项目，专属项目的内部名称由客户端决定。已有普通项目保留原设置，TeaMCP 用同一目录和单独的自动化运行，无法直接向它的普通会话列表插入新会话。
- 关闭自动补建后，只允许使用已有的 Codex 项目或已配置的派工 Sidecar。不会修改项目规则、环境变量、密钥、权限策略、模型选择或 Git 设置。不会把文件拷到其他位置。多目录项目每次只选一个根目录。同目录多项目时用 `project_name` 指明原名称。仅支持本机存在的目录。
- 新的执行方选择对下次派发生效。历史配置仍留在原客户端，原客户端可查自己派发的记录。要返工需切回原方向。只连接 Codex 和 Antigravity。

## 工具和数据边界

| 工具 | 参数 | 行为 |
| --- | --- | --- |
| `delegate` | `workspace`、`task`，可选 `model`、`effort`、`mode`、`task_id`、`project_name` | 新任务创建原生会话。带派工工具返回的 `task_id` 时复用原会话。`read` 为默认，明确允许修改时使用 `edit`。 |
| `history` | `workspace`，可选 `task_id`、`project_name`、`before` | 不带任务编号时每页列出 20 项。带编号时从原生会话实时读取最近 12 条可见文本，每条最多 2400 字。带上返回的 `before` 读取更早记录。 |
| `open_settings` | 无 | 尝试打开本机设置页并返回链接。无需指定项目，不创建任务。 |

- **查看进度**。Codex 子任务的原生标题会标注「运行中」，本轮结束后标注「已回复」「已取消」或「已中断」。已回复的任务仍需主会话验收。自定义标题在结束时恢复。TeaMCP 独立运行 Codex App Server，桌面端可能提示会话被占用，或没有原生转圈。标题可能延迟刷新，异常退出时可能残留。可通过 `history` 或设置页顶部核对运行状态。设置页在前台时每 4 秒刷新，只显示执行方、短编号和时长，不展示会话正文。
- `delivered` 表示已从原生会话核对到本轮交付，验收由主会话完成。工具最多返回 24000 字交付，截断时有 `truncated` 标识。Codex 作为主会话时，较长的调用约 35 秒返回 `running`，主会话应继续用 `history` 和 `task_id` 等待。同目录一次只执行一个 MCP 子任务。单轮上限 20 分钟。取消或中断后先检查原生会话，已经发出的操作可能还在运行。
- 原生续聊按需读取。主会话不会自动收到逐条聊天副本。只查询本主项目通过 MCP 发起的子会话，不导入无关历史、工具过程、推理、附件或新分支。执行中请避免同时在另一端编辑。
- `workspace` 必须匹配主客户端的本地项目。客户端声明 MCP roots 时还会核对根目录。未声明 roots 时无法独立确定前台会话，需在工具调用中核对路径。Codex 使用 `read-only` 或 `workspace-write` 沙箱，不自动批准额外权限。Antigravity 的只读要求写入任务提示，实际权限由其专属项目控制。
- 本机 `.relay/route.json` 存选择，`.relay/mcp` 保存任务标题、状态、项目与会话 ID 等关联信息。桥接使用 `.relay/bridge` 或 `.relay/inboxes` 临时传递任务。请勿上传 `.relay`。任务及必要的上下文会经原客户端发送给相应模型服务，避免在任务中包含密钥。
- 保存设置时只注册当前主客户端的 `teamcp`。Antigravity 合并 `~/.gemini/config/mcp_config.json`，对非空原配置先保留 `.before-teamcp` 备份。Codex 通过 `codex mcp add` 注册。遇到其他同名配置会停止。可在客户端的 MCP 设置里禁用 TeaMCP。

## 检查与卸载

- **编辑任务被拒绝**。每次允许改动项目时，包括返工，主会话都应显式传 `mode: "edit"`。TeaMCP 向 Codex 请求 `workspace-write`，默认的 `read` 只请求 `read-only`。在未指定 Windows 沙箱实现或 MXC 偏好时，TeaMCP 仅为子会话启用 `features.prefer_mxc`，由 Codex 检查设备兼容性和管理策略。实际权限不匹配时会在发送任务前停止。无需关闭沙箱或全局放行 PowerShell。详见 [Codex Windows 沙箱说明](https://developers.openai.com/codex/windows/)。
- **原会话被占用**。提示 `active writer` 时，先等占用它的客户端完成并释放该会话，再让主会话用原 `task_id` 重试。
- **编辑权限自检**。Codex 作为执行方时，`check.cmd` 会在安装目录创建不发送消息的临时会话，确认实际返回的沙箱类型。在 Windows 上还会通过 Codex 沙箱运行 PowerShell，写入、核对并清理独立临时目录中的测试文件。每次派发前都会重新核对目标项目的沙箱类型。
- 在安装目录运行 `node check.mjs` 自检。它不会创建真实任务。自检完成后，在主客户端中调用一次 `history` 验证加载和权限。
- 在主客户端的 MCP 设置中禁用或移除指向本安装目录的服务。反向派发时，另在 Antigravity「自动化」中停用为相关项目创建的 Sidecar。移除前核对路径和服务名，保留其他配置。
- 已完成的原生会话留在各客户端。需要保留任务关联时，请保管好本机 `.relay`，不要把配置备份、聊天或账号数据上传到仓库。停止设置服务、移除对应注册后即可移走程序目录。
- 本项目以 [MIT](./LICENSE) 许可发布。安装时下载的客户端与工具各自遵循其原许可。

## 命令行

```powershell
node cli.mjs mcp                # 查看执行方和注册状态
node cli.mjs mcp codex          # 注册到 Antigravity，开启自动补建
node cli.mjs mcp antigravity    # 注册到 Codex，开启自动补建
npm.cmd test                    # 本地单元测试，不调用真实模型
```

参考 [Antigravity MCP](https://antigravity.google/docs/mcp/)、[Sidecar 权限和专属项目](https://antigravity.google/docs/sidecars/) 和 [Codex App Server](https://developers.openai.com/codex/app-server/)。

---

## 旧版 Relay Desk（可选）

原有[会话和任务看板](http://127.0.0.1:47631/desk)仍然保留。下文只适用于旧工作台，包含它独立的任务记录和工作目录。MCP 模式不需要这些步骤。

### 旧工作台的使用步骤

1. 双击 [start.cmd](./start.cmd) 再访问 [旧工作台](http://127.0.0.1:47631/desk)。建议使用 Node.js 24 LTS。关闭服务可以双击 [stop.cmd](./stop.cmd)。停止前先暂停尚未完成的任务。
2. 工作目录默认是本项目的 [work](./work) 文件夹。把需要协作的文件放进这里，或按下文切换到现有项目。用 Codex 桌面端打开该文件夹，确保 Codex CLI 的 `codex login status` 显示已登录。
3. 首次使用旧版工作台时，请先运行 [setup-antigravity.cmd](./setup-antigravity.cmd) 安装对应的 Sidecar。登录 Antigravity 桌面端，打开「自动化」，在「接力 · Relay Desk」右边点「恢复」。核对只申请了工作目录，确认后点「启用」。不需要设置远程自动化。保持 Antigravity 桌面端打开。
4. 在「客户端」点「重新检查」。两端都接入后，到「新会话」选择主 Agent，输入目标与验收条件，点「开始调度」。
5. 只想讨论时选「单独聊天」，只要求所选客户端在线。可以在输入框写好明确目标后点「转为协作任务」。右上角「本地演示」使用模拟回复，只验证界面和调度流程。

建议先用一个无文件操作的任务验证两端。例如「由执行者计算 17 加 25，交付算式和结果。主 Agent 核对等式，不使用工具、不读写文件。」

### 会话与任务

- 「会话」记录目标、分工、交付、验收和普通消息。「任务看板」独立展示任务状态。打开任务详情可以查看执行者、验收依据、两个原生会话的 ID。
- 每个协作任务在两个原客户端各有一个独立会话。名称以「接力」和 8 位任务编号开头，方便搜索。执行者在收到分工后才新建会话。Codex 使用工作目录的项目历史，Antigravity 使用自动化专属项目。客户端可能需要切换项目或刷新列表。
- 主 Agent 生成任务，执行者交付，调度器将交付内容发回主 Agent **原会话** 验收。第一次退回会在执行者原会话返工。再次退回则暂停，等你决定是否继续。调度器在同一个工作目录里一次只运行一个步骤。
- 原客户端直接续聊后，服务通常约 6 秒检查一次消息。也可点击聊天顶部的同步按钮。只关联调度器创建的会话 ID，原生续聊只增加聊天记录，不执行里面的调度指令。切换客户端前请等当前轮次结束。新建分支、其他历史会话、工具调用、内部思考和附件不在同步范围内。
- 本地聊天是对两端文本的汇总。每个原生客户端保留自己收到的请求和回复。不会把另一端的历史逐条伪装成用户发言。跨端执行时传递目标、当前交付与最近 10 条普通对话摘要，每条最多 600 字。过长的交付会截取前 6800 字供验收，实际产物应放在工作目录。
- 「暂停」停止后续调度，已交给桌面端的操作可能还在运行。请在对应客户端核对后再点「继续」。单轮 20 分钟超时。重启时对未完成任务只恢复记录，不自动重复调用。主 Agent 返回不符合约定的结果时保留原文并暂停。

### 切换现有项目

先关闭服务，在 Antigravity 里暂停接力。将同一个项目文件夹依次拖到 [setup-antigravity.cmd](./setup-antigravity.cmd) 和 [start.cmd](./start.cmd) 上。然后重启 Antigravity，在自动化的专属项目中核对目录、去掉旧工作区并启用接力，同时在 Codex 打开该项目。不同工作目录的会话记录分开保存。不要选择用户主目录、系统盘根目录或含敏感文件的文件夹。

也可以在调度器根目录使用 PowerShell。

```powershell
node cli.mjs sidecar "D:\Projects\example"
node server.mjs --open "D:\Projects\example"
```

### 数据与权限

- 调度器仅监听 `127.0.0.1:47631`。静态文件白名单、Host、同源限制和启动时随机令牌用于阻止其他网页读取会话或发送指令。本机同一用户下的程序仍可访问这些数据。请使用可信电脑和可信工作区。
- `.relay` 以明文 JSON 保存在本机，包含任务内容、会话 ID 和同步的文本。`.relay/bridge` 用于 Sidecar 收取临时请求并确认会话 ID。不要上传这些目录。停止服务不会删除任何原生会话。
- 调度器没有外部运行时依赖。调用原客户端时，文本会按客户端设置发送给相应模型提供方。不要提交密钥或无权共享的内容。执行者可能修改工作目录，重要项目建议先提交或备份。
- Codex 使用 App Server 的标准输入输出协议。执行时采用 `workspace-write`，分工、聊天和验收采用 `read-only`。没有自动批准额外权限。
- Antigravity 使用官方 Sidecar 与 `agentapi`，安装目录为 `~/.gemini/config/sidecars/relay-desk`。安装脚本不代替用户启用权限，不写入账号配置。只允许向该 Sidecar 自己创建的会话续发。执行和审批遵循 Antigravity 专属项目设置。同步读取指定会话的本地日志，不写客户端数据库。若日志格式变化或模型没有返回结束标记，请先检查原会话。
- 默认关闭 Claude Code。已有的可选适配器不参与双端任务。只在之后确实需要三端模式时才配置 `RELAY_WITH_CLAUDE=1` 并重启服务。

### 诊断和测试

```powershell
node cli.mjs doctor
npm.cmd test
```

测试覆盖双向派发、原会话验收、退回、暂停、重启保护、隔离与同步去重。自动化测试使用测试替身，不消费真实模型额度。切换客户端版本后建议先运行上面的无文件操作任务。

实现依据见 [Codex App Server](https://developers.openai.com/codex/app-server/)、[Antigravity Sidecars](https://antigravity.google/docs/sidecars/) 和 [Antigravity 会话日志](https://antigravity.google/docs/hooks/)。

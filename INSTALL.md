# 让 Agent 安装 TeaMCP

适用于 Windows 上的 TeaMCP v1.1.3。把下一段发给新电脑上可以运行 PowerShell 的 Agent。

> 请按 https://github.com/RaySnow/teamcp/blob/v1.1.3/INSTALL.md 安装 TeaMCP。用 Antigravity 做主会话，Codex 执行。请下载固定版本，检查安装脚本，补齐依赖，注册 MCP 并自检。保留已有配置，请在结果中给我子任务设置链接。遇到账户登录或权限确认时再提醒我。

## 1. 确认位置

在使用两个桌面客户端的 Windows 用户下安装。请先确认本机已有 [Antigravity App](https://antigravity.google/download/) 和 [Codex 桌面版](https://chatgpt.com/codex?app-landing-page=true)。安装脚本能在登录前注册服务。要在两个客户端查看会话，需分别登录，并在 Antigravity 中打开一个普通本地项目。

- 首先确认主客户端已有的 `teamcp`、`relay` 或 `paigong` 是否指向 TeaMCP。只核对命令与路径，避免打印其他 MCP 服务的环境变量或凭据。
- 如果已经安装，优先复用原位置。确认它来自此仓库，检查本地修改和版本。相同版本可直接执行第 2 步。旧版升级请保留安装位置、`.relay`、`.tools` 和本机配置，先结束运行中的任务。遇到无关目录、同名服务或本地改动时保留原文件，报告冲突。
- 旧版升级到 v1.1.3 时，停止本目录的设置服务，核对来源后在原目录更新程序文件。Git 安装可获取对应标签，确认当前提交是该标签的祖先、工作区干净后再快进。ZIP 安装请先下载到独立目录并核对版本，再将程序文件更新到原注册位置。不要使用强制重置或清理未跟踪文件。升级后重新运行安装命令并重新加载主客户端里的 MCP。
- 全新安装推荐放在 `%LOCALAPPDATA%\TeaMCP`。MCP 注册使用绝对路径，安装后请保留该目录。无需 SSH 密钥、管理员终端或把项目放进安装目录。

在 PowerShell 中任选一种下载方式。下列命令仅用于全新安装。

```powershell
$dest = Join-Path $env:LOCALAPPDATA 'TeaMCP'
if (Test-Path -LiteralPath $dest) { throw '目标已存在，请先核对已有安装。' }
git clone --depth 1 --branch v1.1.3 https://github.com/RaySnow/teamcp.git $dest
if ($LASTEXITCODE -ne 0) { throw '下载失败。' }
Set-Location -LiteralPath $dest
```

没有 Git 时，直接下载同一版本的 [ZIP](https://github.com/RaySnow/teamcp/archive/refs/tags/v1.1.3.zip)。

```powershell
$dest = Join-Path $env:LOCALAPPDATA 'TeaMCP'
if (Test-Path -LiteralPath $dest) { throw '目标已存在，请先核对已有安装。' }
$zip = Join-Path $env:TEMP ('TeaMCP-' + [guid]::NewGuid().ToString('N') + '.zip')
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/RaySnow/teamcp/archive/refs/tags/v1.1.3.zip' -OutFile $zip -ErrorAction Stop
Expand-Archive -LiteralPath $zip -DestinationPath $dest -ErrorAction Stop
Set-Location -LiteralPath (Join-Path $dest 'teamcp-1.1.3') -ErrorAction Stop
```

## 2. 安装并自检

检查 `install.cmd`、`install.mjs`、`check.mjs` 和 `lib/registration.mjs`，核对下载来源、将要运行的命令与注册路径。在解压后的程序目录运行一条命令。

```powershell
.\install.cmd --with-deps
```

- 仅在缺少 Node.js 时尝试用 WinGet 安装 `OpenJS.NodeJS.LTS`。没有 WinGet、系统请求授权或已有 Node.js 低于 22.13 时，按提示安装或升级 [Node.js LTS](https://nodejs.org/en/download)，重新打开终端再试。
- 复用检测到的 Codex CLI。缺少时用 npm 将 `@openai/codex@0.177.4` 安装到 `.tools\codex-cli`，禁用包安装脚本。已有自定义 CLI 可将用户环境变量 `TEAMCP_CODEX_EXE` 指向受信任的 `codex.exe`，重新打开主客户端。已有依赖时也可使用 `.\install.cmd --no-deps`，该模式不会安装软件。
- 全新安装默认向 Antigravity 注册 `teamcp`，执行方为 Codex。只合并 `%USERPROFILE%\.gemini\config\mcp_config.json` 中的服务条目。非空原配置首次写入前在旁边备份为 `mcp_config.json.before-teamcp`。保留现有执行方、模型、思考强度和自动补建选项。同路径的旧注册可继续使用原服务名。若原方向与需求不同，在 `start.cmd` 的设置页修改。
- 在 Windows 桌面安装或升级时会尝试打开[子任务设置](http://127.0.0.1:47631/)。即使原服务已注册，也要运行安装命令。页面成功加载并在前台可见后，TeaMCP 才记下当前版本。未确认时，这个 MCP 进程第一次派工会重试一次。无桌面环境可设置 `$env:TEAMCP_NO_OPEN="1"` 禁止本进程启动浏览器。
- **安装报告中请直接附上[子任务设置](http://127.0.0.1:47631/)和打开方法**。如果未确认页面可见，请明确说明。在主客户端重新加载 MCP 后，可说「用 teamcp 打开子任务设置」，也可以双击 `start.cmd`。
- 脚本自动运行 `node check.mjs`。它核对注册、MCP 握手、工具、项目配置目录、CLI 登录和项目接口，不发起模型任务。返回码为 0 表示本机自检通过。非零时根据具体待处理项继续，勿重置用户配置或自动批准权限。
- Windows 上使用 Codex 执行时，确认输出包含 **TeaMCP v1.1.3**，且「Codex 编辑权限」和「PowerShell 沙箱写入」均通过。前者检查临时会话的实际权限，后者只在安装目录下新建临时工作区，通过 Codex 沙箱写入测试文件，核对后清理。不会改动业务项目。
- 如果检查失败，先核实 CLI 是否支持项目及沙箱接口，再按 [Codex Windows 沙箱说明](https://developers.openai.com/codex/windows/) 检查系统兼容性、沙箱配置和组织策略。解决后重跑 `node check.mjs`。请明确告知用户哪项未通过，不要关闭沙箱、全局放行 PowerShell 或在沙箱外重试写入测试。

## 3. 完成客户端验证

1. 若 Codex CLI 未登录，请用户在自己的终端运行检查输出的登录命令，完成浏览器授权。不要读取、搬运或打印账号文件。Antigravity 缺少项目配置时，请用户登录并打开本地项目。完成后在安装目录执行 `node check.mjs`。
2. 如果主客户端已打开，刷新该 MCP 服务，或等用户当前任务完成再重新打开客户端。不要强行结束应用或关闭安全设置。
3. 若当前 Agent 就是主客户端，且工作目录是用户打开的本地项目，在工具列表里确认 `delegate`、`history`、`open_settings`，调用 `history`，只传项目根目录 `workspace`。空列表也是成功。若没有该客户端的工具访问权，请把下句交给用户在主会话执行，服务名以自检输出为准。

> 用 teamcp 的 history 列出当前项目的子任务，不要创建任务。

最后报告安装目录、版本、主客户端、执行方、服务名、自检和客户端验证结果。区分“已注册”“本机自检通过”和“客户端已加载”。无需主动派发测试任务。

选择 Antigravity 专门执行子任务时，设置页会通过 `agy models` 读取 CLI 的模型目录。缺少 CLI 时可点「安装 Antigravity CLI」，再按提示登录和刷新。只使用 Codex 执行时无需下载它。

反向使用、模型选择、数据保存位置和卸载步骤见 [README](./README.md)。

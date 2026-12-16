# Codex 本机额度同步试点

成员继续使用 Codex 桌面端。桌面的本地项目定时任务通过 `$aiw-codex-quota` 调用本机 MCP。本机程序查询额度并直接上报到 Workbench。任务记录只收到上报状态和采样时间。

Workbench 的「账户与用量 → Codex 额度」展示个人 Codex 快照。每位成员保留一份最新快照和一个有效期为 30 天的上传密钥。换发会使旧密钥失效，撤销保留上次快照。快照仅本人可见。窗口过了重置时间或快照超过 24 小时后，当前可用量显示「未知」。模拟模式仅在隔离实例显式启用 `AIW_CODEX_CONNECTOR_ALLOW_MOCK=true` 后可用。

## Linux

### Arch Linux x86_64 插件

在「Codex 额度 → 本机同步设置 → Linux」下载 codex-cost 0.1.1。在下载目录运行网页给出的校验和安装命令。首次配对前先登录官方 Codex CLI，复制网页上的配对命令并在终端隐藏提示中输入上传密钥。首次同步成功后执行 `codex-cost enable`。已配对的插件直接升级即可。由下方脚本迁移时先暂停旧定时器并保留设备编号。

插件按官方主周窗口的重置时间往前取 7 天，在本机用响应时间筛选并去重。网站接收套餐名和本周期汇总，只用每日模型汇总计入团队排行。用量分析的自然周从周一开始，可能跨越两个额度周期。

页面将本机周期用量除以已用比例，粗估相同用法下整周可用的 Token 和响应数。仅当已用达到 2%、至少有 10 次有效响应且窗口匹配时估算。低于 10% 会提示波动较大。Token 含缓存输入，模型、缓存比例、其他设备和日志缺失都会影响结果。快照失效、重置或额度耗尽后停止估算。旧客户端只显示已上报的窗口。

### 仓库脚本

在仓库根目录使用 Node.js 22.19 及以上版本和项目锁定的依赖。先运行以下命令检查当前登录账号的实际额度和用量。预览通过本机官方 [Codex App Server](https://learn.chatgpt.com/docs/app-server#auth-endpoints) 查询额度，不需要网站密钥，不向 Workbench 上传，也不会调用模型。

```bash
npm run codex-connector -- preview
```

- 按北京时间统计今天和前 7 个自然日。只统计 `CODEX_HOME`（默认 `~/.codex`）下 `sessions` 和 `archived_sessions` 中，归属当前用户和工作区的 OpenAI 会话。已在 Codex CLI 0.177.4 验证。仅有旧版 `token_count` 或缺少归属信息的日志会跳过。
- 每条有用量的 `token_usage_record` 按响应 ID 去重，工具调用期间的多次模型响应会分别计数。缓存输入和推理输出属于输入与输出的子集。上传随机设备编号及每日每个模型的请求数与 Token 汇总。同一设备、日期、模型的上报会覆盖旧值，重试不会累加。不要把同一份日志复制到多台设备重复上报。
- 额度和积分仅本人可见。用量进入个人分析，请求数和 Token 总量计入团队排行。上报内容不含对话、路径、响应 ID、邮箱、Codex 用户标识或登录凭据。此脚本只上报 Plus 名称，其他支持的个人套餐（例如 `prolite`）显示为 Codex 或未知，额度窗口按官方实际返回展示。

### 脚本配对与管理

下面的安装命令会立即向指定网站上传一次，并启用当前 Linux 用户的定时器。将地址换成已启用接收端的实例。先在该实例的「账户与用量 → Codex 额度」生成个人上传密钥，在终端隐藏输入提示中粘贴。密钥有效期 30 天，重新生成会使原密钥失效。

```bash
./scripts/codex-sync-linux.sh setup-usage http://127.0.0.1:3119
```

只需要额度时把 `setup-usage` 换成 `setup-quota`。既有仓库 CLI 的 `setup local` 配对默认仍只同步额度。用量模式绑定当前 Codex 用户和工作区，切换时拒绝上报。安装包和权限为 0600 的配对文件保存在 `~/.ai-workbench-codex/`，后台运行无需打开仓库或启动 MCP。保留该目录的 `device-id`，以便重新配对时沿用设备编号。

定时器 `aiw-codex-upload.timer` 每 5 分钟检查一次，有变化时上报，无变化时每小时更新一次。失败后下次重新采样。使用代理时，需要让 systemd 用户服务也能访问官方额度接口和网站。如需停止，先暂停定时器，再在网站撤销密钥。

```bash
./scripts/codex-sync-linux.sh status
./scripts/codex-sync-linux.sh sync
./scripts/codex-sync-linux.sh pause
./scripts/codex-sync-linux.sh resume
```

## 1. 连接隔离 Workbench

试点接收端由 Web 进程的 `AIW_CODEX_CONNECTOR_ENABLED=true` 启用，默认关闭。模拟快照上传另外需要设置 `AIW_CODEX_CONNECTOR_ALLOW_MOCK=true`；生产环境保持关闭。测试时可以新建空目录，使用独立账号和端口。在仓库目录运行以下命令（macOS 或 Linux）。

```bash
export AIW_DATA_DIR="$(mktemp -d)"
export AIW_CODEX_CONNECTOR_ENABLED=true
export AIW_CODEX_CONNECTOR_ALLOW_MOCK=true
npm ci
npm run user -- add quota-test
npm run dev -- --port 3119
```

打开 `http://127.0.0.1:3119/ai/codex-connector`，用测试账号登录，再按下面的 Windows 配置说明测试本机 MCP。Worker 无需启动。

## 2. 验证模拟上报

在隔离实例的「模拟额度」卡片下载 Windows 配置程序并复制命令。检查网络后，用该卡片签发的上传密钥完成配对。启用模拟模式的实例会把结果显示在独立的模拟卡片中。

```powershell
$file = "$HOME\Downloads\ai-workbench-codex-quota.ps1"
Unblock-File -LiteralPath $file -ErrorAction Stop
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File $file -Action setup -Mode mock -WorkbenchUrl "http://127.0.0.1:3119"
```

仓库版 CLI 也可用于 Linux、macOS 和已有检出的设备。在仓库中运行 `npm ci`，然后执行 `npm run codex-connector -- setup mock http://127.0.0.1:3119` 和 `npm run codex-connector -- sync mock`。真实额度使用 `local` 模式及该模式独立签发的密钥。

## 3. 从 Codex 桌面端验证定时任务

Windows 配置程序将 Skill 安装到 `~/.agents/skills/aiw-codex-quota/SKILL.md`，首次配对通过官方 `codex mcp add` 注册 STDIO MCP。重新配对时沿用同一启动配置和已有工具审批。安装后重启 Codex，在新的本地项目对话运行 `$aiw-codex-quota 同步一次`，按客户端提示确认 `sync_codex_quota`。确认页面收到新采样后，再将同一句话设为几分钟后运行的本地定时任务。保持电脑、桌面应用及所需的 SSH 隧道运行，观察任务是否等待授权，核对采样时间。模型额度耗尽时可用下方 PowerShell 手工同步。[Codex 定时任务](https://developers.openai.com/codex/app/automations) · [MCP 文档](https://developers.openai.com/codex/mcp)

测试电脑从 `mock` 切换到 `local`，若 Codex 提示同名服务使用不同的启动参数，可先在客户端核对并移除自己的测试条目 `aiw-codex-quota`，再运行个人配对命令。

## 4. 用自己的 Plus 验证真实额度

### Windows 桌面客户端

1. 登录 Workbench 并打开「账户与用量 → Codex 额度」。在「本机同步设置」选择 Windows，点击「下载 Windows 配置程序」，把 `ai-workbench-codex-quota.ps1` 保存到 Windows「下载」文件夹，保留文件名。
2. 确认 Windows 电脑能打开页面填写的 Workbench 地址，在该电脑的 PowerShell 运行整段配置命令。
3. 程序先检查网络连接和官方 Codex Plus 登录。看到隐藏输入提示后，回到网页生成并复制上传密钥，再粘贴进 PowerShell 提示中。用先前保存的上传密钥也可以。密钥只显示一次，请勿粘贴到普通命令行或聊天。程序会上传一次快照、保存配对并配置本机 MCP 和 Skill。
4. 安装成功后刷新 Workbench，在「总览 → 当前余额与额度」或同步页查看本人的采样时间、额度和积分，并与同一 Plus 账户的官方页面核对。重启 Codex 桌面端，在新的本地项目对话运行 `$aiw-codex-quota 同步一次`。[Codex 官方用量](https://chatgpt.com/codex/settings/usage)

#### 让 Windows 访问 AIOT SSH 隧道

如果 Workbench 地址显示 `127.0.0.1:13100`，需要在运行 Codex 的 Windows 电脑上建立并保持隧道。展开「通过 Windows SSH 隧道连接」，填写获授权的 SSH 用户和主机，把生成的命令复制到另一个 PowerShell 窗口运行。

```powershell
ssh.exe -N -o ExitOnForwardFailure=yes -L 127.0.0.1:13100:127.0.0.1:3100 'user@server.example.com'
```

隧道接通后，在 Windows 打开 `http://127.0.0.1:13100`，再继续上面的配置步骤。

个人模式需要同一 Windows 用户下的官方 Codex CLI 能识别 Plus 登录。可在终端检查 `codex login status`。如果 CLI 尚未登录，请通过 `codex login` 完成官方浏览器授权。若程序找不到原生可执行文件，可在配置命令的 `-WorkbenchUrl` 参数后追加 `-CodexExe 'C:\完整路径\codex.exe'`。[Codex CLI 官方安装说明](https://developers.openai.com/codex/cli)

若要手动同步，在 Windows PowerShell 运行：`powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "$env:LOCALAPPDATA\AI Workbench\Codex Quota\ai-workbench-codex-quota.ps1" -Action sync -Mode local`。撤销授权时，先暂停 Codex 桌面任务，在 Workbench 点击「撤销上传密钥」，再执行 `Remove-Item "$env:LOCALAPPDATA\AI Workbench\Codex Quota\local.json"` 删除本机配对。

OpenAI 的 App Server 认证文档限制商业或托管服务使用该认证。此试点在成员本机调用 App Server，Workbench 只接收最小快照。扩大试点前需核对最终部署形态的授权范围。应使用官方登录流程，不直接读取或搬运 `auth.json`、浏览器 Cookie、OAuth token。启用用量统计时只在本机解析会话日志，不上传会话原文或代码。[App Server 认证说明](https://learn.chatgpt.com/docs/app-server#auth-endpoints)

## 停止上报与命令行验证

在 Workbench 撤销当前模式的凭据，同时暂停桌面定时任务。可以删除对应的本机配对文件。额度耗尽时，Codex 定时任务可能无法启动模型来调用 MCP。可单独运行已配对的 `npm run codex-connector -- sync local` 检查读取链路，此命令不发起模型对话。

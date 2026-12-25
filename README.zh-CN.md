# PreQA · iOS 提测前自测

**提测前，先跑一遍关键流程。** 让 AI 操作 iOS 模拟器，或导入已有的 XCUITest 结果。PreQA 在本地生成 HTML 报告，区分测试失败和证据不足，并保留复测记录。

[**在线查看示例报告 ↗**](https://lmmzzh.github.io/preqa/)　·　[快速安装](#一次安装)　·　[设备准备](docs/ios-setup.md)　·　[English](README.md)

[![22 秒演示，先看 PocketDemo 真实模拟器导航，再看合成案例中记录丢失和截图缺失的区别。点击打开在线报告。](assets/demo-zh.gif)](https://lmmzzh.github.io/preqa/)

前半段回放 [PocketDemo](examples/PocketDemo) 的实测截图，后半段使用 **Pocket Lists 合成数据**。无需安装，[打开报告](https://lmmzzh.github.io/preqa/)就能看到为什么丢失记录（`retain`）判为失败，而缺少截图（`cancel`）判为证据不足。

[iOS · v0.1.1](https://github.com/lmmzzh/preqa/releases/tag/v0.1.1) · macOS · Node.js 22.14+ · [MIT](LICENSE) · [证据格式](docs/evidence.md)

## 一次安装

在 Mac 上先运行 `node -v`，缺少运行环境时到 [Node.js 官网](https://nodejs.org/en/download) 安装。使用普通用户执行下面一条命令。它下载固定版本的脚本，核对 SHA-256 后运行。脚本保留在临时目录供检查。

```sh
(set -eu; d=$(mktemp -d); cd "$d"; curl -q -fsSL --proto '=https' --proto-redir '=https' https://github.com/lmmzzh/preqa/releases/download/v0.1.1/install.sh -o install.sh; echo 'c566455393b9074edc75e7903edde024d63913809b4e90b28f3d86494bce9a0f  install.sh' | shasum -a 256 -c -; bash install.sh)
```

也可从[同一版本](https://github.com/lmmzzh/preqa/releases/tag/v0.1.1)下载 install.sh、SHA256SUMS 和 preqa-v0.1.1.tar.gz。先阅读脚本，核对其摘要与上方一致，再在下载目录执行 `shasum -a 256 -c SHA256SUMS && bash install.sh --local .`。校验值可检查下载内容是否一致，不能独立证明发布者身份。

找不到命令时执行 `export PATH="$HOME/.local/bin:$PATH"`。安装器不会改写 shell 配置。执行 `preqa --version` 应显示 0.1.1。

## 按使用方式准备环境

| 想做什么 | 必须先准备什么 |
| --- | --- |
| 只看报告 | 用浏览器[查看在线示例](https://lmmzzh.github.io/preqa/)，或在本地仓库打开 `examples/sample-report.html`。 |
| 整理已导出的结果 | macOS、Node.js 22.14 及以上、PreQA CLI。无需 npm 账号、AI 密钥或连接设备。 |
| 让 AI 操作模拟器 | 再准备完整 Xcode、iOS 运行时、可启动的 App 和能调用本地 CLI 及模拟器交互工具的 AI 客户端。无需先建测试目标。 |
| 核对真机回归 | 已有 XCUITest、命名附件和动作日志。核对 .xcresult 时需要 Xcode。在设备上执行还需要完成配对、签名和开发者模式设置。 |

0.1.1 由 Skill 引导已有客户端，CLI 负责校验与报告。CLI 本身不直接操控手机。PRD、OpenSpec 和 Figma 均为可选资料，无需单独部署 PreQA MCP 服务。缺少产品资料时按探索测试记录。

## 第一次真实自测

1. 用 Xcode 打开 [PocketDemo](examples/PocketDemo) 的工程，选定专用模拟器并启动。也可直接使用自己的项目。
2. 在工程目录运行 `preqa init`，选择要安装 Skill 的客户端。仅使用 CLI 则选 none。随时用 `preqa doctor` 查看环境。
3. 打开新的 AI 会话，确认客户端识别到 Skill，能访问选定的 Xcode 工程、设备和交互工具。对 AI 说下面这句话。

> 使用 PreQA 在选定模拟器上打开 Library，进入 Settings，检查 Reading preferences 后返回。保留每一步的截图、控件树和操作记录，给我一份 HTML 报告。不要改动工程。

Skill 用 `preqa prepare --run ID` 准备私有草稿，用 `preqa plan --plan FILE` 固定预期。不能操控时可改用标明执行人的人工证据。不要自动登录、授权、支付或写入真实数据。

## 无设备试用

在仓库根目录分别执行以下两条命令。

```sh
preqa import --plan examples/plan.json --source examples
preqa report --run demo
```

示例故意包含一次目标丢失和一次截图缺失，两个命令都应返回 **1**。打开终端打印的 report.html。退出码 0 表示限定范围内必测项通过，1 表示已确认的断言失败，2 表示受阻、证据不足或输入错误，3 表示需要复核。原生测试报错先排查前置条件。复测不抹去首次失败。提测决定由开发者作出。

## 更新、卸载和隐私

- `preqa update` 预览最新稳定版，确认变更后执行 `preqa update --yes`。校验或启用失败时保留旧版。
- `preqa uninstall` 预览路径，`preqa uninstall --yes` 确认卸载。安装路径位于 ~/.local/share/preqa 和 ~/.local/bin。Skill 按选择链接到 ~/.codex/skills/preqa 或 ~/.claude/skills/preqa。发现用户改动时停止覆盖。
- 配置、草稿和报告默认保存在 **~/Library/Application Support/PreQA/**，卸载后保留。截图和原始日志可能含敏感信息，分享前请检查。CLI 不自动上传证据。AI 客户端的数据处理规则需另行核对。

本次已在 Node 26.7、Xcode 27.2、iOS 27.2 模拟器及 Codex + Xcode MCP 上验证。真机部分复核了已有的 Xcode 实测结果。Claude Code 只验证了隔离安装路径，尚未验证完整会话。

开发与打包步骤见 [English](README.md#develop)。遵循 [MIT 许可](LICENSE)。

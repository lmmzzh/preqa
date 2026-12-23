# iOS setup and recovery · iOS 接入

## First use

1. Check `node -v` before installing PreQA. For a local simulator check, install [Xcode](https://developer.apple.com/xcode/resources/) and an [iOS runtime](https://developer.apple.com/documentation/xcode/downloading-and-installing-additional-xcode-components). Open a runnable app and choose a dedicated simulator. No UI test target is needed for assisted exploration.
2. From the project directory, run `preqa init`. Choose the exact project if several are present. Pick one client or none. A temporary run skips preference writes. Specifying a client still installs that Skill. Use `preqa doctor` to check the environment. A directory or executable is only a hint about available capabilities.
3. Start a new client session. Verify the Skill is discovered and the client has Xcode tools. Confirm the destination using a unique identifier when names coincide. Confirm the actual version and build from the installed app or a matching build record. Never infer the package from a branch name.
4. Ask for one reversible navigation check. The client must read screenshots and accessibility trees and be allowed to interact. Stop on missing controls, wrong screens or unclear permissions. Use direct control only on a supported destination. For manual capture use the same [evidence format](evidence.md) and record the actor.
5. Open the printed HTML and expand each attempt. An unavailable capability stays visible. Check a failure against its trace and original attachments. Only the developer decides whether to send a build to QA.

### Simulator session lifetime

Keep the same client bridge alive through capture and explicitly end the session. If it expires, reconnect to the exact simulator, re-check the app identifier and capture a new state before taking any action. One simulator experiment returned applicationState=NotRun while a matching live app tree and screenshots showed navigation. Preserve the discrepancy and check the bundle, process and observations. Never label this an XCTest run. If identity or the outcome remains unclear, mark it incomplete.

## Physical devices

Use an approved test device. Follow [Apple's setup guide](https://developer.apple.com/documentation/Xcode/running-your-app-on-simulated-or-physical-devices) for pairing, developer mode and signing. Verify both app and test runner with an existing safe test. Confirm the Xcode scheme, destination and selected test list before any authorized run. An interaction endpoint may only support simulators. For hardware, use XCUITest through the existing client or Xcode and import the named export plus optional result bundle. Keep launch probes separate. A screenshot alone does not demonstrate a successful action.

## If something is missing

| Symptom | Next step |
| --- | --- |
| No Node.js or missing PATH | Install [Node.js](https://nodejs.org/en/download), use the printed absolute CLI path or add ~/.local/bin to your shell PATH. |
| Missing Xcode runtime, MCP or client | Check the selected Xcode and the client's permissions. Continue with portable exports. |
| No XCTest or XCUITest | Explore on a supported simulator. Leave native regression unverified. |
| No test data or debug menu | Use read-only screens. Skip real writes, payment, account changes and failure injection. |
| No identifiers | Find a unique accessible label and verify state. Stop if ambiguous. |
| No PRD, OpenSpec or Figma | Label checks exploratory. Record design comparison and requirements coverage as unknown. |
| No signing or device trust | Stop that route. Never silently substitute another device. |
| A user-edited installation blocks removal | Inspect ~/.local/share/preqa/installed.json. Back up edits. Remove only the listed links and managed version folders after checking their targets. Keep your reports, tests and preferences. |

## 中文速查

先在 Xcode 中确认工程、目标设备和实际构建。模拟器探索无需新建测试目标。客户端要能读取页面树、截图并执行交互。只有截图时，改由人工操作并明确记录执行人。缺少设计稿、规格或测试数据时只验有依据的部分。

真机需要单独确认配对、开发者模式、签名、测试方案和可执行用例。若直接交互只支持模拟器，可通过现有 XCUITest 运行，再按证据格式导入。安装成功或启动截图不能计为用例通过。

命令找不到时，先检查 Node.js 与 PATH。卸载发现文件被修改时会停止，先备份改动，按安装清单核对路径和链接。保留用户项目、回归测试和历史报告。

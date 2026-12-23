# PreQA

**An iOS developer's last check before QA.** Ask an AI coding client to explore a reversible flow, or import your own test results. Get an offline HTML report with clickable evidence, missing checks and separate retest counts.

[简体中文](README.zh-CN.md) · [Sample report](examples/sample-report.html) · [iOS setup](docs/ios-setup.md) · [Evidence format](docs/evidence.md) · [Release](https://github.com/lmmzzh/preqa/releases/tag/v0.1.0)

## Choose a starting point

| Goal | What you need |
| --- | --- |
| Read the demo | Browser only. Download the repo and open `examples/sample-report.html` with its sibling files. |
| Import portable evidence | macOS, Node.js 22.14+ and the CLI. No npm account, AI key, app server or connected device. |
| Explore on a simulator | Above plus Xcode, iOS runtime, a runnable app and an AI client with local CLI access and working simulator controls. No XCTest target required. |
| Check an XCUITest run | An existing test target, named exports and actions. Install Xcode for .xcresult cross-checks. Running on hardware also requires pairing and signing. |

The Skill coordinates existing tools. The CLI verifies records and generates reports locally. It does not control a phone itself. A PRD, OpenSpec specifications and Figma designs are optional. No separate PreQA MCP server is required. Client model access and privacy settings remain your responsibility.

## Install 0.1.0

Check `node -v` or [install Node.js](https://nodejs.org/en/download). Run as your normal user. This command downloads a pinned installer, checks its SHA-256 and runs it. It leaves the script in a temporary directory for inspection.

```sh
(set -eu; d=$(mktemp -d); cd "$d"; curl -q -fsSL --proto '=https' --proto-redir '=https' https://github.com/lmmzzh/preqa/releases/download/v0.1.0/install.sh -o install.sh; echo '41b7bc1741130169ba1760a06af2f921b61a58c469baf6e29f969b5c5c44e789  install.sh' | shasum -a 256 -c -; bash install.sh)
```

Prefer a manual install? Download **install.sh**, **SHA256SUMS** and **preqa-v0.1.0.tar.gz** from the [same release](https://github.com/lmmzzh/preqa/releases/tag/v0.1.0). Inspect the script and verify its digest against the pinned value above. In that directory run `shasum -a 256 -c SHA256SUMS && bash install.sh --local .`. The checksums detect changed bytes. They are not an independent publisher signature.

If needed run `export PATH="$HOME/.local/bin:$PATH"`. The installer never edits your shell startup files. Run `preqa --version` and expect 0.1.0.

## Try a real check

Open [PocketDemo](examples/PocketDemo) in Xcode, choose a dedicated simulator and launch the app. In its project directory run `preqa init`. Choose the client for Skill installation, or leave it at none for CLI-only use. `preqa doctor` repeats the local checks. Restart the client, verify Skill discovery and confirm it has the right Xcode workspace and device.

> Use PreQA on the selected simulator. Open Settings from Library, verify Reading preferences and return. Save screenshots, trees and steps, then give me the HTML report. Do not edit the project.

The Skill uses `preqa prepare --run ID` and freezes expectations with `preqa plan --plan FILE`. Without supported UI controls, use manual evidence and label it. No automated login, permission changes, payment or production writes.

## Try a reproducible failure

From a checkout run the following commands separately.

```sh
preqa import --plan examples/plan.json --source examples
preqa report --run demo
```

Both intentionally return **1**. The synthetic example has one pass, one lost item and one missing capture. In a real report, exit 0 means all required slots passed in scope, 1 a confirmed assertion failure, 2 blocked/incomplete or an input error, 3 review required. A native Failed result needs triage. A later pass never erases the first attempt. See [formats and limitations](docs/evidence.md).

## Manage the installation

- `preqa update` previews the latest stable GitHub release. Review changes and run `preqa update --yes` to apply it. Failed staging or self-check restores the previous version. Keep a verified release for offline reinstall.
- `preqa uninstall` previews managed paths. Confirm with `preqa uninstall --yes`. Modified installations require manual review. The managed CLI lives under ~/.local/share/preqa and ~/.local/bin. The optional client links are ~/.codex/skills/preqa or ~/.claude/skills/preqa.
- Preferences, drafts and reports stay under **~/Library/Application Support/PreQA/**. Recheck identity on each run. Reports may include private logs and images. Review before sharing. No analytics or automatic uploads. Updates contact GitHub.

## Develop

With Node.js and npm installed, run `npm ci`, `npm test`, `node scripts/example.mjs`, then `npm run release`. On macOS run `bash tests/install.sh` to exercise the packaged CLI in a disposable home. Only development uses npm. Public releases contain compiled JS, the Skill and local templates. No runtime packages to resolve.

Tested locally with Node 26.7, Xcode 27.2 and an iOS 27.2 simulator via Codex and Xcode MCP. Physical evidence was verified from existing Xcode results. Claude Code link installation was tested in isolation, not a full Claude session. Other combinations still need verification.

[MIT](LICENSE)

# Claude Code Switcher (`claude-ds-switcher`)

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)

A lightweight **status-bar switcher** for the **official**
[`anthropic.claude-code`](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code)
VS Code / Antigravity extension. Toggle between **Official Anthropic** and the
**DeepSeek API** in one click — no custom sidebar chat, no fork of Claude Code,
no extra runtime dependencies.

> ⚠️ **Not affiliated with Anthropic or DeepSeek.** This extension only edits
> your local VS Code settings so the official Claude Code extension points at a
> different Anthropic-compatible backend.

---

## Preview

**Status bar** (showing live DeepSeek balance):

![Status bar preview](assets/status-bar.png)

**QuickPick menu**:

![QuickPick menu preview](assets/quick-pick.png)

## What it does

- Adds a status-bar item (bottom right) showing the active backend:
  - `✨ Claude: Official` — using your normal Anthropic login.
  - `🌐 Claude: DeepSeek · ¥16.70` — using the DeepSeek Anthropic-compatible API, with live balance from `GET /user/balance` (hover for breakdown & spent today).
- One click opens a **QuickPick** to switch backend, refresh your DeepSeek balance, set your API key, or open the extension's settings.
- Live DeepSeek balance polling (only in DeepSeek mode) using your existing `DEEPSEEK_API_KEY`, with local daily spend tracking (handles mid-day top-ups).
- Writes **only the keys it manages** into `claudeCode.environmentVariables`;
  any other custom env vars you added are left untouched.
- Reads `DEEPSEEK_API_KEY` from your **Windows User environment** (falling back
  to the inherited process env), and can write it for you.
- **Zero runtime dependencies.** Never hardcodes or logs your API key.

## Requirements

- VS Code `1.85.0` or newer (or Antigravity).
- The official [`anthropic.claude-code`](https://marketplace.visualstudio.com/items?itemName=anthropic.claude-code) extension installed.
- A [DeepSeek](https://platform.deepseek.com/) API key (only needed for DeepSeek mode).

## Installation

### From a pre-built `.vsix`

1. Download a release `.vsix` (or build one yourself, below).
2. In VS Code, run **Extensions: Install from VSIX…** from the Command Palette
   (`Ctrl+Shift+P`).
3. Pick the `.vsix` file and reload when prompted.

### From source

```bash
git clone https://github.com/<your-user>/claude-ds-switcher.git
cd claude-ds-switcher
code .
```

Then press **F5** to launch an Extension Development Host, or package it:

```bash
npm install --save-dev @vscode/vsce
npx vsce package
```

## Usage

1. Click the **Claude: Official / Claude: DeepSeek** item in the bottom-right
   status bar (or run **Claude Code Switcher: Switch Backend…**).
2. Choose **DeepSeek API** or **Official Anthropic**.
3. The first time you switch to DeepSeek, you'll be prompted to paste your
   `DEEPSEEK_API_KEY` (stored in your Windows User environment).
4. Reload the window when prompted so active Claude Code sessions pick up the
   change.

## Commands

| Command | Action |
| --- | --- |
| `Claude Code Switcher: Switch Backend…` | Open the QuickPick menu (default status-bar click) |
| `Claude Code Switcher: Toggle Official / DeepSeek` | Immediately flip between backends |
| `Claude Code Switcher: Use Official Anthropic` | Switch to Official Anthropic |
| `Claude Code Switcher: Use DeepSeek API` | Switch to DeepSeek API |
| `Claude Code Switcher: Set DEEPSEEK_API_KEY…` | Save/update `DEEPSEEK_API_KEY` in Windows User env |
| `Claude Code Switcher: Refresh DeepSeek Balance` | Fetch the latest balance from `GET /user/balance` |

## Settings

All settings live under the `claudeDsSwitcher.` prefix.

| Setting | Default | Description |
| --- | --- | --- |
| `claudeDsSwitcher.baseUrl` | `https://api.deepseek.com/anthropic` | Anthropic-compatible base URL for DeepSeek. |
| `claudeDsSwitcher.model` | `""` | Optional `ANTHROPIC_MODEL` override. Leave empty to let Claude Code's model selector persist your choice. |
| `claudeDsSwitcher.opusModel` | `deepseek-v4-pro[1m]` | `ANTHROPIC_DEFAULT_OPUS_MODEL` in DeepSeek mode. |
| `claudeDsSwitcher.sonnetModel` | `deepseek-flash[1m]` | `ANTHROPIC_DEFAULT_SONNET_MODEL` in DeepSeek mode. |
| `claudeDsSwitcher.haikuModel` | `deepseek-flash` | `ANTHROPIC_DEFAULT_HAIKU_MODEL` in DeepSeek mode. |
| `claudeDsSwitcher.subagentModel` | `deepseek-flash` | `CLAUDE_CODE_SUBAGENT_MODEL` in DeepSeek mode. |
| `claudeDsSwitcher.effortLevel` | `""` | Optional `CLAUDE_CODE_EFFORT_LEVEL` override. Leave empty to use Claude Code's effort selector. |
| `claudeDsSwitcher.autoCompactWindow` | `786432` | `CLAUDE_CODE_AUTO_COMPACT_WINDOW` in DeepSeek mode. |
| `claudeDsSwitcher.promptReloadOnSwitch` | `true` | Show a Reload Window prompt after switching backends. |
| `claudeDsSwitcher.showBalance` | `true` | Show your DeepSeek API balance in the status bar while DeepSeek mode is active. |
| `claudeDsSwitcher.balanceRefreshMinutes` | `5` | Auto-refresh interval in minutes while DeepSeek mode is active (`0` disables auto-refresh). |
| `claudeDsSwitcher.balanceApiUrl` | `https://api.deepseek.com/user/balance` | Official DeepSeek balance API endpoint. |

## How it works

The extension writes to `claudeCode.environmentVariables` at **Global scope**
(Claude Code declares that setting with `scope: "machine"`), then flips
`claudeCode.disableLoginPrompt`.

**DeepSeek mode** sets:

| Env var | Value |
| --- | --- |
| `ANTHROPIC_BASE_URL` | `claudeDsSwitcher.baseUrl` |
| `ANTHROPIC_AUTH_TOKEN` | your `DEEPSEEK_API_KEY` |
| `ANTHROPIC_API_KEY` | `""` (cleared) |
| `ANTHROPIC_DEFAULT_OPUS_MODEL` | `claudeDsSwitcher.opusModel` |
| `ANTHROPIC_DEFAULT_SONNET_MODEL` | `claudeDsSwitcher.sonnetModel` |
| `ANTHROPIC_DEFAULT_HAIKU_MODEL` | `claudeDsSwitcher.haikuModel` |
| `CLAUDE_CODE_SUBAGENT_MODEL` | `claudeDsSwitcher.subagentModel` |
| `CLAUDE_CODE_AUTO_COMPACT_WINDOW` | `claudeDsSwitcher.autoCompactWindow` |
| `ANTHROPIC_MODEL` | only if `claudeDsSwitcher.model` is non-empty |
| `CLAUDE_CODE_EFFORT_LEVEL` | only if `claudeDsSwitcher.effortLevel` is non-empty |

**Official mode** removes only those managed keys (keeping any other custom env
vars you added) and clears `claudeCode.disableLoginPrompt`.

## Related tool: `tools/setup-claude-ds.cmd`

For a terminal-only alternative, [`tools/setup-claude-ds.cmd`](tools/setup-claude-ds.cmd)
installs a `claude-ds` launcher into `%USERPROFILE%\bin` that runs the official
Claude Code CLI pointed at DeepSeek — no extension required. Run it from a
Windows Command Prompt.

## Development

The extension has **zero runtime dependencies**. Tests run with Node's built-in
assert module and mock `vscode`:

```bash
node scripts/test.js
```

## License

[MIT](LICENSE) © 2026 Kane

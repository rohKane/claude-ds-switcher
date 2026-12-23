# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.2] - 2026-12-23

### Changed

- Updated extension Marketplace description to highlight live balance, daily spend tracking, and model mapping.

## [0.2.1] - 2026-12-23

### Added

- Extension icon (`assets/icon.png`) for the VS Code Marketplace and Extensions sidebar.

### Changed

- Updated Marketplace `displayName` to `Claude Code Switcher (DeepSeek)` to resolve a name conflict.

## [0.2.0] - 2026-12-23

### Added

- Live DeepSeek balance in the status bar while DeepSeek mode is active (`GET /user/balance` using `DEEPSEEK_API_KEY`, zero runtime dependencies).
- Rich Markdown tooltip with per-currency balance breakdown (`topped_up` / `granted`), local **Spent today** tracker (handles mid-day top-ups and resets each local day), and last update time.
- Command `Claude Code Switcher: Refresh DeepSeek Balance` and corresponding QuickPick entry.
- Settings: `claudeDsSwitcher.showBalance`, `claudeDsSwitcher.balanceRefreshMinutes`, and `claudeDsSwitcher.balanceApiUrl`.
- Mocked `https` unit tests in `scripts/test.js` covering balance fetching, refresh, daily spend delta, top-ups, and date rollover.

## [0.1.0] - 2026-12-23

### Added

- Status-bar item showing the active backend (`Claude: Official` / `Claude: DeepSeek`).
- One-click QuickPick switcher between Official Anthropic and the DeepSeek API.
- Commands: `Switch Backend…`, `Toggle Official / DeepSeek`, `Use Official Anthropic`, `Use DeepSeek API`, and `Set DEEPSEEK_API_KEY…`.
- Read/write of `DEEPSEEK_API_KEY` from the Windows User environment.
- Managed DeepSeek env vars (`ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, model mappings, etc.) written to `claudeCode.environmentVariables` at Global scope.
- Settings for base URL, model mappings, effort level, auto-compact window, and reload prompt.
- Zero runtime dependencies; unit test harness via `scripts/test.js`.

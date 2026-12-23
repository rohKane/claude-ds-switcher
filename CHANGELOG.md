# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-23

### Added

- Status-bar item showing the active backend (`Claude: Official` / `Claude: DeepSeek`).
- One-click QuickPick switcher between Official Anthropic and the DeepSeek API.
- Commands: `Switch Backend…`, `Toggle Official / DeepSeek`, `Use Official Anthropic`, `Use DeepSeek API`, and `Set DEEPSEEK_API_KEY…`.
- Read/write of `DEEPSEEK_API_KEY` from the Windows User environment.
- Managed DeepSeek env vars (`ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, model mappings, etc.) written to `claudeCode.environmentVariables` at Global scope.
- Settings for base URL, model mappings, effort level, auto-compact window, and reload prompt.
- Zero runtime dependencies; unit test harness via `scripts/test.js`.

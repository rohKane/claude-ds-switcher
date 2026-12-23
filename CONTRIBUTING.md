# Contributing

Thanks for your interest in contributing to Claude Code Switcher!

## Getting started

1. Fork the repository and clone your fork.
2. Make your changes in a branch.
3. Run the test suite:

   ```bash
   node scripts/test.js
   ```

4. Commit and open a pull request.

## Running locally

The extension has **zero runtime dependencies** — the only dependency is the
`vscode` module, which is provided by the VS Code host at runtime. To try it
out:

1. Open the repository folder in VS Code.
2. Press **F5** to launch an Extension Development Host.
3. Use the status-bar item or Command Palette (`Claude Code Switcher: …`).

## Packaging a VSIX

```bash
npm install --save-dev @vscode/vsce
npx vsce package
```

## Guidelines

- Keep the extension dependency-free at runtime.
- Never log or hardcode API keys.
- Preserve unrelated entries in `claudeCode.environmentVariables` when switching.
- Add or update tests in `scripts/test.js` for behavior changes.

'use strict';
/* ---------------------------------------------------------------------------
 * Claude Code Switcher (claude-ds-switcher)
 *
 * One-click status bar toggle for the official `anthropic.claude-code`
 * extension: switches between Official Anthropic and DeepSeek API by
 * managing only the DeepSeek keys inside `claudeCode.environmentVariables`
 * and `claudeCode.disableLoginPrompt` (User/Global scope, because Claude Code
 * declares `environmentVariables` with `scope: "machine"`).
 *
 * Zero runtime dependencies. Never hardcodes or logs API keys.
 * ------------------------------------------------------------------------- */

const vscode = require('vscode');
const { execFile } = require('child_process');

const MANAGED_ENV_KEYS = new Set([
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
  'CLAUDE_CODE_EFFORT_LEVEL',
  'CLAUDE_CODE_AUTO_COMPACT_WINDOW',
]);

/* --------------------------- Windows User env ---------------------------- */

function readUserEnvVar(name) {
  if (process.platform !== 'win32') return Promise.resolve('');
  return new Promise(resolve => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', `[Environment]::GetEnvironmentVariable('${name}','User')`],
      { windowsHide: true, timeout: 5000 },
      (err, stdout) => {
        if (err) return resolve('');
        resolve(String(stdout || '').trim());
      }
    );
  });
}

function writeUserEnvVar(name, value) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Windows User env is only supported on Windows.'));
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', `[Environment]::SetEnvironmentVariable('${name}', $env:CLAUDE_DS_TMP_VAL, 'User')`],
      {
        windowsHide: true,
        timeout: 5000,
        env: { ...process.env, CLAUDE_DS_TMP_VAL: value },
      },
      err => (err ? reject(err) : resolve())
    );
  });
}

async function resolveDeepSeekKey() {
  // Prefer Windows User env so updating the key takes effect immediately
  // even if the IDE inherited a stale DEEPSEEK_API_KEY when it launched.
  const fromUser = await readUserEnvVar('DEEPSEEK_API_KEY');
  if (fromUser) return fromUser;
  return (process.env.DEEPSEEK_API_KEY || '').trim();
}

/* ---------------------------- config helpers ----------------------------- */

function getSwitcherConfig() {
  return vscode.workspace.getConfiguration('claudeDsSwitcher');
}

function getClaudeConfig() {
  return vscode.workspace.getConfiguration('claudeCode');
}

function getGlobalEnvList() {
  const inspected = getClaudeConfig().inspect('environmentVariables');
  const raw = inspected ? inspected.globalValue : undefined;
  return Array.isArray(raw) ? raw.filter(e => e && typeof e.name === 'string') : [];
}

function detectMode() {
  const baseUrl = String(getSwitcherConfig().get('baseUrl', 'https://api.deepseek.com/anthropic')).trim();
  const list = getGlobalEnvList();
  const entry = list.find(e => e.name === 'ANTHROPIC_BASE_URL');
  if (entry && String(entry.value || '').trim() === baseUrl) {
    return 'deepseek';
  }
  return 'official';
}

function buildDeepSeekEntries(apiKey) {
  const cfg = getSwitcherConfig();
  const entries = [
    { name: 'ANTHROPIC_BASE_URL', value: String(cfg.get('baseUrl', 'https://api.deepseek.com/anthropic')).trim() },
    { name: 'ANTHROPIC_AUTH_TOKEN', value: apiKey },
    { name: 'ANTHROPIC_API_KEY', value: '' },
    { name: 'ANTHROPIC_DEFAULT_OPUS_MODEL', value: String(cfg.get('opusModel', 'deepseek-v4-pro[1m]')) },
    { name: 'ANTHROPIC_DEFAULT_SONNET_MODEL', value: String(cfg.get('sonnetModel', 'deepseek-flash[1m]')) },
    { name: 'ANTHROPIC_DEFAULT_HAIKU_MODEL', value: String(cfg.get('haikuModel', 'deepseek-flash')) },
    { name: 'CLAUDE_CODE_SUBAGENT_MODEL', value: String(cfg.get('subagentModel', 'deepseek-flash')) },
    { name: 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', value: String(cfg.get('autoCompactWindow', '786432')) },
  ];
  const model = String(cfg.get('model', '') || '').trim();
  if (model) entries.push({ name: 'ANTHROPIC_MODEL', value: model });
  const effort = String(cfg.get('effortLevel', '') || '').trim();
  if (effort) entries.push({ name: 'CLAUDE_CODE_EFFORT_LEVEL', value: effort });
  return entries;
}

function stripManagedKeys(list) {
  return list.filter(e => !MANAGED_ENV_KEYS.has(e.name));
}

async function promptReloadIfEnabled(label) {
  if (!getSwitcherConfig().get('promptReloadOnSwitch', true)) {
    vscode.window.showInformationMessage(`Claude Code switched to ${label}.`);
    return;
  }
  const choice = await vscode.window.showInformationMessage(
    `Claude Code switched to ${label}. Reload window so active sessions pick it up?`,
    'Reload Window',
    'Later'
  );
  if (choice === 'Reload Window') {
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }
}

/* ----------------------------- switch actions ---------------------------- */

async function setApiKeyInteractive() {
  const input = await vscode.window.showInputBox({
    title: 'Set DEEPSEEK_API_KEY',
    prompt: 'Stored in Windows User environment variables (DEEPSEEK_API_KEY).',
    password: true,
    ignoreFocusOut: true,
    validateInput: v => (v && v.trim() ? null : 'API key cannot be empty.'),
  });
  if (!input) return '';
  const trimmed = input.trim();
  try {
    await writeUserEnvVar('DEEPSEEK_API_KEY', trimmed);
    process.env.DEEPSEEK_API_KEY = trimmed;
    vscode.window.showInformationMessage('Saved DEEPSEEK_API_KEY to Windows User environment variables.');
    return trimmed;
  } catch (err) {
    vscode.window.showErrorMessage(`Failed to save DEEPSEEK_API_KEY: ${err.message}`);
    return '';
  }
}

async function switchToOfficial() {
  const claudeCfg = getClaudeConfig();
  const kept = stripManagedKeys(getGlobalEnvList());
  await claudeCfg.update(
    'environmentVariables',
    kept.length > 0 ? kept : undefined,
    vscode.ConfigurationTarget.Global
  );
  await claudeCfg.update('disableLoginPrompt', undefined, vscode.ConfigurationTarget.Global);
  updateStatusBar();
  await promptReloadIfEnabled('Official Anthropic');
}

async function switchToDeepSeek() {
  let apiKey = await resolveDeepSeekKey();
  if (!apiKey) {
    const action = await vscode.window.showWarningMessage(
      'DEEPSEEK_API_KEY is not set in your environment.',
      'Set API Key',
      'Cancel'
    );
    if (action !== 'Set API Key') return;
    apiKey = await setApiKeyInteractive();
    if (!apiKey) return;
  }

  const claudeCfg = getClaudeConfig();
  const kept = stripManagedKeys(getGlobalEnvList());
  const next = kept.concat(buildDeepSeekEntries(apiKey));
  await claudeCfg.update('environmentVariables', next, vscode.ConfigurationTarget.Global);
  await claudeCfg.update('disableLoginPrompt', true, vscode.ConfigurationTarget.Global);
  updateStatusBar();
  await promptReloadIfEnabled('DeepSeek API');
}

async function toggleMode() {
  if (detectMode() === 'deepseek') {
    await switchToOfficial();
  } else {
    await switchToDeepSeek();
  }
}

async function showPicker() {
  const current = detectMode();
  const model = String(getSwitcherConfig().get('model', '') || '').trim() || 'UI selector';
  const items = [
    {
      label: `${current === 'official' ? '$(check) ' : ''}Official Anthropic`,
      description: current === 'official' ? 'Active' : '',
      detail: 'Clears DeepSeek env overrides and uses your normal Claude Code login.',
      action: 'official',
    },
    {
      label: `${current === 'deepseek' ? '$(check) ' : ''}DeepSeek API`,
      description: current === 'deepseek' ? 'Active' : model,
      detail: 'Points official Claude Code at DeepSeek using DEEPSEEK_API_KEY from User env.',
      action: 'deepseek',
    },
    {
      label: '$(key) Set DEEPSEEK_API_KEY…',
      description: '',
      detail: 'Update DEEPSEEK_API_KEY in Windows User environment variables.',
      action: 'key',
    },
    {
      label: '$(gear) Configure Switcher Settings',
      description: '',
      detail: 'Customize DeepSeek base URL and default model mappings.',
      action: 'settings',
    },
  ];
  const pick = await vscode.window.showQuickPick(items, {
    placeHolder: 'Choose Claude Code backend',
  });
  if (!pick) return;
  if (pick.action === 'official') await switchToOfficial();
  else if (pick.action === 'deepseek') await switchToDeepSeek();
  else if (pick.action === 'key') await setApiKeyInteractive();
  else if (pick.action === 'settings') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'claudeDsSwitcher');
  }
}

/* ------------------------------ status bar ------------------------------- */

let statusItem = null;

function updateStatusBar() {
  if (!statusItem) return;
  const mode = detectMode();
  if (mode === 'deepseek') {
    const model = String(getSwitcherConfig().get('model', '') || '').trim() || 'UI selector';
    statusItem.text = '$(globe) Claude: DeepSeek';
    statusItem.tooltip = `Claude Code is using DeepSeek API (${model}).\nClick to switch backend.`;
    statusItem.backgroundColor = undefined;
  } else {
    statusItem.text = '$(sparkle) Claude: Official';
    statusItem.tooltip = 'Claude Code is using Official Anthropic.\nClick to switch backend.';
    statusItem.backgroundColor = undefined;
  }
  statusItem.show();
}

/* ------------------------------ lifecycle -------------------------------- */

function activate(context) {
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.command = 'claudeDsSwitcher.pick';
  updateStatusBar();

  context.subscriptions.push(
    statusItem,
    vscode.commands.registerCommand('claudeDsSwitcher.pick', showPicker),
    vscode.commands.registerCommand('claudeDsSwitcher.toggle', toggleMode),
    vscode.commands.registerCommand('claudeDsSwitcher.useOfficial', switchToOfficial),
    vscode.commands.registerCommand('claudeDsSwitcher.useDeepSeek', switchToDeepSeek),
    vscode.commands.registerCommand('claudeDsSwitcher.setApiKey', setApiKeyInteractive),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('claudeCode.environmentVariables') || e.affectsConfiguration('claudeDsSwitcher')) {
        updateStatusBar();
      }
    })
  );
}

function deactivate() {}

module.exports = {
  activate,
  deactivate,
  // exported for unit tests
  _internal: { MANAGED_ENV_KEYS, detectMode, buildDeepSeekEntries, stripManagedKeys },
};

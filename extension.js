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
const https = require('https');
const http = require('http');

const BALANCE_HISTORY_KEY = 'claudeDsSwitcher.balanceHistory';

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

/* ----------------------------- balance helpers --------------------------- */

function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatCurrency(currency, value) {
  const num = Number(value);
  const amount = Number.isFinite(num) ? num.toFixed(2) : String(value || '0.00');
  if (currency === 'USD') return `$${amount}`;
  if (currency === 'CNY') return `¥${amount}`;
  return `${currency} ${amount}`;
}

function parseBalanceInfos(balanceInfos) {
  if (!Array.isArray(balanceInfos)) return [];
  return balanceInfos
    .filter(info => info && typeof info.currency === 'string')
    .map(info => ({
      currency: info.currency.toUpperCase(),
      total: Number(info.total_balance) || 0,
      granted: Number(info.granted_balance) || 0,
      toppedUp: Number(info.topped_up_balance) || 0,
    }));
}

function formatBalanceSummary(balanceInfos) {
  const infos = parseBalanceInfos(balanceInfos);
  if (infos.length === 0) return '';
  const nonZero = infos.filter(i => i.total > 0);
  const chosen = nonZero.length > 0 ? nonZero : [infos[0]];
  return chosen.map(i => formatCurrency(i.currency, i.total)).join(' + ');
}

function formatSpentSummary(spentByCurrency) {
  if (!spentByCurrency || typeof spentByCurrency !== 'object') return '';
  const parts = Object.entries(spentByCurrency)
    .filter(([, amount]) => Number(amount) > 0.0001)
    .map(([currency, amount]) => formatCurrency(currency, amount));
  return parts.join(' + ');
}

function updateSpendTracker(prevHistory, balanceInfos, dateKey = getLocalDateKey()) {
  const infos = parseBalanceInfos(balanceInfos);
  const current = {};
  for (const info of infos) {
    current[info.currency] = info.total;
  }

  const sameDay = prevHistory && prevHistory.date === dateKey;
  const prevLast = sameDay && prevHistory.last && typeof prevHistory.last === 'object' ? prevHistory.last : {};
  const spent = sameDay && prevHistory.spent && typeof prevHistory.spent === 'object' ? { ...prevHistory.spent } : {};

  if (sameDay) {
    for (const [currency, nowVal] of Object.entries(current)) {
      if (Object.prototype.hasOwnProperty.call(prevLast, currency)) {
        const diff = prevLast[currency] - nowVal;
        if (diff > 0) {
          spent[currency] = Math.round(((Number(spent[currency]) || 0) + diff) * 10000) / 10000;
        }
      }
    }
  }

  return {
    date: dateKey,
    last: current,
    spent,
  };
}

function fetchDeepSeekBalance(apiKey, apiUrl) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(apiUrl || 'https://api.deepseek.com/user/balance');
    } catch (err) {
      return reject(new Error(`Invalid balanceApiUrl: ${err.message}`));
    }

    const client = parsedUrl.protocol === 'http:' ? http : https;
    const req = client.get(
      parsedUrl,
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        timeout: 10000,
      },
      res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return reject(new Error(`HTTP ${res.statusCode}`));
          }
          try {
            const json = JSON.parse(body);
            if (!json || !Array.isArray(json.balance_infos)) {
              return reject(new Error('Unexpected response format'));
            }
            resolve(json);
          } catch (err) {
            reject(new Error(`Invalid JSON: ${err.message}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Request timed out'));
    });
    req.on('error', err => reject(err));
  });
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
    if (detectMode() === 'deepseek' && getSwitcherConfig().get('showBalance', true)) {
      refreshBalance({ silent: true });
    }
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
  stopBalanceTimer();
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
  syncBalancePolling();
  await promptReloadIfEnabled('DeepSeek API');
}

async function toggleMode() {
  if (detectMode() === 'deepseek') {
    await switchToOfficial();
  } else {
    await switchToDeepSeek();
  }
}

/* ----------------------------- balance state ----------------------------- */

let extensionContext = null;
let balanceTimer = null;
let balanceState = {
  data: null,
  history: null,
  error: null,
  updatedAt: null,
  loading: false,
};

function loadBalanceHistory() {
  if (!extensionContext || !extensionContext.globalState) return null;
  return extensionContext.globalState.get(BALANCE_HISTORY_KEY, null);
}

async function saveBalanceHistory(history) {
  if (!extensionContext || !extensionContext.globalState) return;
  await extensionContext.globalState.update(BALANCE_HISTORY_KEY, history);
}

function stopBalanceTimer() {
  if (balanceTimer) {
    clearInterval(balanceTimer);
    balanceTimer = null;
  }
}

function syncBalancePolling() {
  stopBalanceTimer();
  const cfg = getSwitcherConfig();
  const showBalance = Boolean(cfg.get('showBalance', true));
  const mode = detectMode();
  if (!showBalance || mode !== 'deepseek') {
    updateStatusBar();
    return;
  }

  refreshBalance({ silent: true });
  const minutes = Number(cfg.get('balanceRefreshMinutes', 5));
  if (Number.isFinite(minutes) && minutes > 0) {
    balanceTimer = setInterval(() => {
      if (detectMode() === 'deepseek' && getSwitcherConfig().get('showBalance', true)) {
        refreshBalance({ silent: true });
      }
    }, Math.max(1, minutes) * 60 * 1000);
    if (typeof balanceTimer.unref === 'function') balanceTimer.unref();
  }
}

async function refreshBalance(options = {}) {
  const silent = options.silent !== false;
  if (balanceState.loading) return balanceState.data;

  const apiKey = await resolveDeepSeekKey();
  if (!apiKey) {
    balanceState.error = 'DEEPSEEK_API_KEY not set';
    balanceState.loading = false;
    updateStatusBar();
    if (!silent) {
      vscode.window.showWarningMessage('DEEPSEEK_API_KEY is not set in your environment.');
    }
    return null;
  }

  const apiUrl = String(getSwitcherConfig().get('balanceApiUrl', 'https://api.deepseek.com/user/balance')).trim();
  balanceState.loading = true;
  updateStatusBar();

  try {
    const data = await fetchDeepSeekBalance(apiKey, apiUrl);
    const prevHistory = balanceState.history || loadBalanceHistory();
    const nextHistory = updateSpendTracker(prevHistory, data.balance_infos);
    balanceState = {
      data,
      history: nextHistory,
      error: null,
      updatedAt: new Date(),
      loading: false,
    };
    await saveBalanceHistory(nextHistory);
    updateStatusBar();
    if (!silent) {
      const summary = formatBalanceSummary(data.balance_infos) || 'No balance info';
      const spent = formatSpentSummary(nextHistory.spent);
      vscode.window.showInformationMessage(
        spent ? `DeepSeek balance: ${summary} (spent today: ${spent})` : `DeepSeek balance: ${summary}`
      );
    }
    return data;
  } catch (err) {
    balanceState.error = err.message || 'Failed to fetch balance';
    balanceState.loading = false;
    updateStatusBar();
    if (!silent) {
      vscode.window.showErrorMessage(`Failed to refresh DeepSeek balance: ${balanceState.error}`);
    }
    return null;
  }
}

/* ------------------------------- picker UI ------------------------------- */

async function showPicker() {
  const current = detectMode();
  const model = String(getSwitcherConfig().get('model', '') || '').trim() || 'UI selector';
  const balanceSummary = balanceState.data ? formatBalanceSummary(balanceState.data.balance_infos) : '';
  const spentSummary = balanceState.history ? formatSpentSummary(balanceState.history.spent) : '';
  const balanceDetail = balanceSummary
    ? `Balance: ${balanceSummary}${spentSummary ? ` · Spent today: ${spentSummary}` : ''}`
    : balanceState.error
      ? `Last error: ${balanceState.error}`
      : 'Fetch current balance from GET /user/balance using DEEPSEEK_API_KEY.';

  const items = [
    {
      label: `${current === 'official' ? '$(check) ' : ''}Official Anthropic`,
      description: current === 'official' ? 'Active' : '',
      detail: 'Clears DeepSeek env overrides and uses your normal Claude Code login.',
      action: 'official',
    },
    {
      label: `${current === 'deepseek' ? '$(check) ' : ''}DeepSeek API`,
      description: current === 'deepseek' ? (balanceSummary ? `Active · ${balanceSummary}` : 'Active') : model,
      detail: 'Points official Claude Code at DeepSeek using DEEPSEEK_API_KEY from User env.',
      action: 'deepseek',
    },
    {
      label: '$(refresh) Refresh DeepSeek Balance',
      description: balanceSummary || '',
      detail: balanceDetail,
      action: 'refreshBalance',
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
      detail: 'Customize DeepSeek base URL, balance refresh, and model mappings.',
      action: 'settings',
    },
  ];
  const pick = await vscode.window.showQuickPick(items, {
    placeHolder: 'Choose Claude Code backend',
  });
  if (!pick) return;
  if (pick.action === 'official') await switchToOfficial();
  else if (pick.action === 'deepseek') await switchToDeepSeek();
  else if (pick.action === 'refreshBalance') await refreshBalance({ silent: false });
  else if (pick.action === 'key') await setApiKeyInteractive();
  else if (pick.action === 'settings') {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'claudeDsSwitcher');
  }
}

/* ------------------------------ status bar ------------------------------- */

let statusItem = null;

function buildDeepSeekTooltip(model) {
  const lines = [`**Claude Code: DeepSeek API** (${model})`];
  if (balanceState.data) {
    const infos = parseBalanceInfos(balanceState.data.balance_infos);
    if (infos.length > 0) {
      lines.push('');
      for (const info of infos) {
        const total = formatCurrency(info.currency, info.total);
        const topped = formatCurrency(info.currency, info.toppedUp);
        const granted = formatCurrency(info.currency, info.granted);
        if (info.granted > 0) {
          lines.push(`Balance (${info.currency}): **${total}** (topped up: ${topped}, granted: ${granted})`);
        } else {
          lines.push(`Balance (${info.currency}): **${total}**`);
        }
      }
    }
    const spent = balanceState.history ? formatSpentSummary(balanceState.history.spent) : '';
    if (spent) {
      lines.push(`Spent today: **${spent}**`);
    }
    if (balanceState.data.is_available === false) {
      lines.push('', 'Warning: DeepSeek reports account balance is unavailable.');
    }
    if (balanceState.updatedAt) {
      lines.push(`Updated: ${balanceState.updatedAt.toLocaleTimeString()}`);
    }
  } else if (balanceState.error) {
    lines.push('', `Balance error: ${balanceState.error}`);
  } else if (balanceState.loading) {
    lines.push('', 'Fetching DeepSeek balance…');
  }
  lines.push('', 'Click to switch backend or refresh balance.');

  if (typeof vscode.MarkdownString === 'function') {
    return new vscode.MarkdownString(lines.join('\n\n'));
  }
  return lines.join('\n').replace(/\*\*/g, '');
}

function updateStatusBar() {
  if (!statusItem) return;
  const mode = detectMode();
  if (mode === 'deepseek') {
    const model = String(getSwitcherConfig().get('model', '') || '').trim() || 'UI selector';
    const showBalance = Boolean(getSwitcherConfig().get('showBalance', true));
    let suffix = '';
    if (showBalance) {
      if (balanceState.data) {
        const summary = formatBalanceSummary(balanceState.data.balance_infos);
        if (summary) suffix = ` · ${summary}`;
      } else if (balanceState.error) {
        suffix = ' · $(warning)';
      }
    }
    statusItem.text = `$(globe) Claude: DeepSeek${suffix}`;
    statusItem.tooltip = buildDeepSeekTooltip(model);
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
  extensionContext = context;
  balanceState.history = loadBalanceHistory();

  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusItem.command = 'claudeDsSwitcher.pick';
  updateStatusBar();

  context.subscriptions.push(
    statusItem,
    { dispose: stopBalanceTimer },
    vscode.commands.registerCommand('claudeDsSwitcher.pick', showPicker),
    vscode.commands.registerCommand('claudeDsSwitcher.toggle', toggleMode),
    vscode.commands.registerCommand('claudeDsSwitcher.useOfficial', switchToOfficial),
    vscode.commands.registerCommand('claudeDsSwitcher.useDeepSeek', switchToDeepSeek),
    vscode.commands.registerCommand('claudeDsSwitcher.setApiKey', setApiKeyInteractive),
    vscode.commands.registerCommand('claudeDsSwitcher.refreshBalance', () => refreshBalance({ silent: false })),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('claudeCode.environmentVariables') || e.affectsConfiguration('claudeDsSwitcher')) {
        updateStatusBar();
        syncBalancePolling();
      }
    })
  );

  syncBalancePolling();
}

function deactivate() {
  stopBalanceTimer();
}

module.exports = {
  activate,
  deactivate,
  // exported for unit tests
  _internal: {
    MANAGED_ENV_KEYS,
    detectMode,
    buildDeepSeekEntries,
    stripManagedKeys,
    formatCurrency,
    formatBalanceSummary,
    formatSpentSummary,
    updateSpendTracker,
    refreshBalance,
  },
};

'use strict';
const assert = require('assert');
const { EventEmitter } = require('events');
const Module = require('module');
const path = require('path');

function makeVscodeMock() {
  const store = {
    claudeCode: {
      environmentVariables: [{ name: 'MY_CUSTOM_VAR', value: 'keep-me' }],
      disableLoginPrompt: undefined,
    },
    claudeDsSwitcher: {
      baseUrl: 'https://api.deepseek.com/anthropic',
      model: '',
      opusModel: 'deepseek-v4-pro[1m]',
      sonnetModel: 'deepseek-flash[1m]',
      haikuModel: 'deepseek-flash',
      subagentModel: 'deepseek-flash',
      effortLevel: '',
      autoCompactWindow: '786432',
      promptReloadOnSwitch: false,
      showBalance: true,
      balanceRefreshMinutes: 0,
      balanceApiUrl: 'https://api.deepseek.com/user/balance',
    },
  };
  const globalStateData = new Map();
  const commands = new Map();
  const messages = [];
  const statusItem = { text: '', tooltip: '', backgroundColor: undefined, command: '', show() {}, dispose() {} };
  const disposable = () => ({ dispose() {} });

  class MarkdownString {
    constructor(value) { this.value = value; }
  }

  const vscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    ThemeColor: class ThemeColor { constructor(id) { this.id = id; } },
    MarkdownString,
    window: {
      createStatusBarItem() { return statusItem; },
      showInformationMessage(msg) { messages.push(msg); return Promise.resolve(undefined); },
      showWarningMessage(msg) { messages.push(msg); return Promise.resolve('Cancel'); },
      showErrorMessage(msg) { messages.push(msg); return Promise.resolve(undefined); },
      showQuickPick() { return Promise.resolve(undefined); },
      showInputBox() { return Promise.resolve(undefined); },
    },
    commands: {
      registerCommand(id, fn) { commands.set(id, fn); return disposable(); },
      executeCommand() { return Promise.resolve(); },
    },
    workspace: {
      getConfiguration(section) {
        return {
          get(key, def) {
            const s = store[section];
            return s && Object.prototype.hasOwnProperty.call(s, key) && s[key] !== undefined ? s[key] : def;
          },
          inspect(key) {
            const s = store[section];
            return { globalValue: s ? s[key] : undefined };
          },
          update(key, val) {
            if (!store[section]) store[section] = {};
            store[section][key] = val;
            return Promise.resolve();
          },
        };
      },
      onDidChangeConfiguration() { return disposable(); },
    },
  };

  const globalState = {
    get(key, def) { return globalStateData.has(key) ? globalStateData.get(key) : def; },
    update(key, val) { globalStateData.set(key, val); return Promise.resolve(); },
  };

  return { vscode, store, commands, statusItem, messages, globalState };
}

function makeHttpsMock(queue) {
  return {
    get(_url, _opts, cb) {
      const req = new EventEmitter();
      req.destroy = err => req.emit('error', err);
      const next = queue.shift();
      process.nextTick(() => {
        if (!next) {
          req.emit('error', new Error('No mocked response'));
          return;
        }
        if (next.error) {
          req.emit('error', new Error(next.error));
          return;
        }
        const res = new EventEmitter();
        res.statusCode = next.statusCode || 200;
        cb(res);
        if (next.body !== undefined) {
          res.emit('data', Buffer.from(next.body, 'utf8'));
        }
        res.emit('end');
      });
      return req;
    },
  };
}

function load(mock, httpsQueue) {
  const orig = Module._load;
  const httpsMock = makeHttpsMock(httpsQueue);
  Module._load = function (req) {
    if (req === 'vscode') return mock.vscode;
    if (req === 'https') return httpsMock;
    if (req === 'child_process') {
      return {
        execFile(_cmd, _args, _opts, cb) {
          cb(null, '', '');
        },
      };
    }
    return orig.apply(this, arguments);
  };
  try {
    const extPath = path.join(__dirname, '..', 'extension.js');
    delete require.cache[require.resolve(extPath)];
    return require(extPath);
  } finally {
    Module._load = orig;
  }
}

async function flush() {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
}

async function main() {
  const httpsQueue = [
    {
      statusCode: 200,
      body: JSON.stringify({
        is_available: true,
        balance_infos: [
          { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' },
          { currency: 'CNY', total_balance: '18.29', granted_balance: '0.00', topped_up_balance: '18.29' },
        ],
      }),
    },
    {
      statusCode: 200,
      body: JSON.stringify({
        is_available: true,
        balance_infos: [
          { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' },
          { currency: 'CNY', total_balance: '16.70', granted_balance: '0.00', topped_up_balance: '16.70' },
        ],
      }),
    },
  ];

  const mock = makeVscodeMock();
  const ext = load(mock, httpsQueue);
  const ctx = { subscriptions: [], globalState: mock.globalState };
  process.env.DEEPSEEK_API_KEY = 'sk-test-dummy-key';

  ext.activate(ctx);
  assert.strictEqual(mock.commands.size, 6, 'registers 6 commands');
  assert.strictEqual(mock.statusItem.text, '$(sparkle) Claude: Official', 'starts in Official mode');
  assert.strictEqual(mock.statusItem.backgroundColor, undefined);

  // Switch Official -> DeepSeek (triggers balance fetch #1: ¥18.29)
  await mock.commands.get('claudeDsSwitcher.useDeepSeek')();
  await flush();
  assert.strictEqual(mock.statusItem.text, '$(globe) Claude: DeepSeek · ¥18.29', 'status bar shows balance');
  assert.strictEqual(mock.statusItem.backgroundColor, undefined, 'no yellow warning background in DeepSeek mode');
  assert.strictEqual(mock.store.claudeCode.disableLoginPrompt, true, 'disables login prompt for DeepSeek');

  const envList = mock.store.claudeCode.environmentVariables;
  assert.ok(envList.some(e => e.name === 'MY_CUSTOM_VAR' && e.value === 'keep-me'), 'preserves unrelated env vars');
  assert.ok(envList.some(e => e.name === 'ANTHROPIC_BASE_URL' && e.value === 'https://api.deepseek.com/anthropic'));
  assert.ok(envList.some(e => e.name === 'ANTHROPIC_AUTH_TOKEN' && e.value === 'sk-test-dummy-key'));
  assert.ok(envList.some(e => e.name === 'ANTHROPIC_API_KEY' && e.value === ''));
  assert.ok(!envList.some(e => e.name === 'ANTHROPIC_MODEL'), 'does not pin ANTHROPIC_MODEL when empty');
  assert.ok(!envList.some(e => e.name === 'CLAUDE_CODE_EFFORT_LEVEL'), 'does not pin CLAUDE_CODE_EFFORT_LEVEL when empty');
  assert.ok(envList.some(e => e.name === 'ANTHROPIC_DEFAULT_OPUS_MODEL' && e.value === 'deepseek-v4-pro[1m]'));
  assert.strictEqual(ext._internal.detectMode(), 'deepseek');

  // Manual refresh (triggers balance fetch #2: ¥16.70 -> spent today ¥1.59)
  await mock.commands.get('claudeDsSwitcher.refreshBalance')();
  assert.strictEqual(mock.statusItem.text, '$(globe) Claude: DeepSeek · ¥16.70', 'status bar updates balance');
  assert.ok(
    mock.statusItem.tooltip.value.includes('Spent today: **¥1.59**'),
    'tooltip shows spent today delta'
  );

  // Spend tracker handles top-up without losing earlier spend
  const h1 = ext._internal.updateSpendTracker(null, [{ currency: 'CNY', total_balance: '18.29' }], '2026-12-23');
  const h2 = ext._internal.updateSpendTracker(h1, [{ currency: 'CNY', total_balance: '16.70' }], '2026-12-23');
  const h3 = ext._internal.updateSpendTracker(h2, [{ currency: 'CNY', total_balance: '26.70' }], '2026-12-23');
  const h4 = ext._internal.updateSpendTracker(h3, [{ currency: 'CNY', total_balance: '25.00' }], '2026-12-23');
  assert.strictEqual(ext._internal.formatSpentSummary(h4.spent), '¥3.29', 'tracks spend across top-up');
  const h5 = ext._internal.updateSpendTracker(h4, [{ currency: 'CNY', total_balance: '24.00' }], '2026-12-24');
  assert.strictEqual(ext._internal.formatSpentSummary(h5.spent), '', 'resets spend on new local date');

  // Toggle DeepSeek -> Official
  await mock.commands.get('claudeDsSwitcher.toggle')();
  assert.strictEqual(mock.statusItem.text, '$(sparkle) Claude: Official', 'toggles back to Official');
  assert.strictEqual(mock.store.claudeCode.disableLoginPrompt, undefined, 'clears disableLoginPrompt');
  assert.deepStrictEqual(
    mock.store.claudeCode.environmentVariables,
    [{ name: 'MY_CUSTOM_VAR', value: 'keep-me' }],
    'removes only managed keys and keeps custom var'
  );
  assert.strictEqual(ext._internal.detectMode(), 'official');

  // Official cleanup when no custom env vars remain
  mock.store.claudeCode.environmentVariables = [{ name: 'ANTHROPIC_BASE_URL', value: 'https://api.deepseek.com/anthropic' }];
  await mock.commands.get('claudeDsSwitcher.useOfficial')();
  assert.strictEqual(mock.store.claudeCode.environmentVariables, undefined, 'clears empty env list to undefined');

  console.log('SWITCHER TEST PASSED');
}

main().catch(err => {
  console.error('SWITCHER TEST FAILED:', err);
  process.exit(1);
});

'use strict';
const assert = require('assert');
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
    },
  };
  const commands = new Map();
  const messages = [];
  const statusItem = { text: '', tooltip: '', backgroundColor: undefined, command: '', show() {}, dispose() {} };
  const disposable = () => ({ dispose() {} });

  const vscode = {
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    ThemeColor: class ThemeColor { constructor(id) { this.id = id; } },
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
  return { vscode, store, commands, statusItem, messages };
}

function load(mock) {
  const orig = Module._load;
  Module._load = function (req) {
    if (req === 'vscode') return mock.vscode;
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

async function main() {
  const mock = makeVscodeMock();
  const ext = load(mock);
  const ctx = { subscriptions: [] };
  process.env.DEEPSEEK_API_KEY = 'sk-test-dummy-key';

  ext.activate(ctx);
  assert.strictEqual(mock.commands.size, 5, 'registers 5 commands');
  assert.strictEqual(mock.statusItem.text, '$(sparkle) Claude: Official', 'starts in Official mode');
  assert.strictEqual(mock.statusItem.backgroundColor, undefined);

  // Switch Official -> DeepSeek
  await mock.commands.get('claudeDsSwitcher.useDeepSeek')();
  assert.strictEqual(mock.statusItem.text, '$(globe) Claude: DeepSeek', 'status bar updates to DeepSeek');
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

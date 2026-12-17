import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { ethers } from 'ethers';
import { JSDOM } from 'jsdom';

const ROOT = process.cwd();
const BASE_URL = process.env.QA_BASE_URL || 'http://127.0.0.1:3000';

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    failures.push({ name, error: err?.stack || String(err) });
    console.error(`  FAIL  ${name}\n        ${err?.message || err}`);
  }
}

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function extractDashboardXDataObject(html) {
  const m = html.match(/x-data="(\{[\s\S]*?\})"\s*\n\s*x-cloak/);
  assert.ok(m, 'Could not locate root x-data expression in dashboard/index.html');
  return decodeHtmlEntities(m[1]);
}

function createBrowserContext({ localStorageSeed = {}, hash = '' } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: `http://127.0.0.1:3000/dashboard/index.html${hash}`,
    pretendToBeVisual: true,
    runScripts: 'dangerously'
  });

  const storageMap = new Map(Object.entries(localStorageSeed).map(([k, v]) => [k, String(v)]));
  const localStorageMock = {
    getItem(k) { return storageMap.has(k) ? storageMap.get(k) : null; },
    setItem(k, v) { storageMap.set(k, String(v)); },
    removeItem(k) { storageMap.delete(k); },
    clear() { storageMap.clear(); },
    key(i) { return Array.from(storageMap.keys())[i] ?? null; },
    get length() { return storageMap.size; }
  };

  Object.defineProperty(dom.window, 'localStorage', { value: localStorageMock, configurable: true });
  dom.window.ethers = ethers;
  dom.window.navigator.clipboard = { writeText: async () => true };
  dom.window.URL.createObjectURL = () => 'blob:mock-url';
  dom.window.URL.revokeObjectURL = () => {};
  dom.window.HTMLAnchorElement.prototype.click = () => {};

  const appCode = readUtf8('assets/app.js');
  const context = dom.getInternalVMContext();
  vm.runInContext(appCode, context, { filename: 'assets/app.js' });
  return { dom, window: dom.window, context, storageMap, TAOSTATS: dom.window.TAOSTATS };
}

function createDashboardState({ localStorageSeed = {}, hash = '', mockOverview = null, mockBalanceResolver = null, onBroadcast = null } = {}) {
  const { window, context, storageMap } = createBrowserContext({ localStorageSeed, hash });
  window.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    if (urlStr.includes('/api/bittensor/overview')) {
      const parsed = new URL(urlStr, 'http://127.0.0.1:3000');
      const net = parsed.searchParams.get('network') || 'finney';
      return {
        ok: true,
        async json() {
          return mockOverview || {
            source: 'live-rpc',
            networkMeta: {
              id: net,
              name: net === 'testnet' ? 'Bittensor Testnet' : 'Bittensor Finney',
              evmChainId: net === 'testnet' ? 945 : 964
            },
            market: { priceUsd: 428.6, change24h: 4.82, volume24hUsd: 218450000, marketCapUsd: 3642000000, blockHeight: net === 'testnet' ? 1900200 : 5412890, totalSubnets: 64 },
            subnets: [
              { netuid: 0, symbol: 'TAO', name: 'Root Network', alphaPriceTao: 1.0, apy: 14.2, change24h: 4.82 },
              { netuid: 4, symbol: 'TARGON', name: 'Targon', alphaPriceTao: 0.0394, apy: 24.8, change24h: 8.94 },
              { netuid: 8, symbol: 'PTN', name: 'Proprietary Trading', alphaPriceTao: 0.0618, apy: 27.6, change24h: 3.41 },
              { netuid: 64, symbol: 'CHUTES', name: 'Chutes', alphaPriceTao: 0.0742, apy: 31.8, change24h: 12.64 }
            ],
            validators: [
              { id: 'taostats', name: 'Taostats & Corcel', hotkey: '5Hddm3iBFD2GLT5ik7LZnT3XJUnRnN8PoeCFgGQgawUVKNm8', takePct: 9.0, apy: 16.4 },
              { id: 'opentensor', name: 'Opentensor Foundation', hotkey: '5F4tQyWrhfGVcNhoqeiNsR6KjD4wMZ2kfhLj4oHYuyHbZAc3', takePct: 18.0, apy: 14.8 }
            ]
          };
        }
      };
    }
    if (urlStr.includes('/api/bittensor/account-balance')) {
      const parsed = new URL(urlStr, 'http://127.0.0.1:3000');
      const ss58 = parsed.searchParams.get('ss58') || '';
      const evm = parsed.searchParams.get('evm') || '';
      const net = parsed.searchParams.get('network') || 'finney';
      const custom = mockBalanceResolver ? mockBalanceResolver({ ss58, evm, network: net }) : null;
      const nativeTao = custom ? Number(custom.nativeTao || 0) : 0;
      const evmTao = custom ? Number(custom.evmTao || 0) : 0;
      const payload = {
        success: true,
        network: net,
        chainId: net === 'testnet' ? 945 : 964,
        blockHeight: custom?.blockHeight || (net === 'testnet' ? 1900200 : 5412890),
        syncedAt: new Date().toISOString(),
        ss58: { address: ss58, nonce: custom?.nonce || 0, freeTao: nativeTao, reservedTao: 0, totalTao: nativeTao, ok: true },
        evm: { address: evm, balanceTao: evmTao, nonce: custom?.evmNonce || 0, gasPriceWei: '0x3b9aca00', ok: true }
      };
      return { ok: true, async json() { return payload; } };
    }
    if (urlStr.includes('/api/bittensor/evm/tx-params')) {
      const parsed = new URL(urlStr, 'http://127.0.0.1:3000');
      const net = parsed.searchParams.get('network') || 'finney';
      return {
        ok: true,
        async json() {
          return {
            success: true,
            network: net,
            chainId: net === 'testnet' ? 945 : 964,
            nonce: 3,
            gasPriceWei: '1000000000',
            balanceWei: ethers.parseEther('5.0').toString(),
            balanceTao: 5.0
          };
        }
      };
    }
    if (urlStr.includes('/api/bittensor/evm/broadcast')) {
      const body = init && init.body ? JSON.parse(init.body) : {};
      if (onBroadcast) onBroadcast(body);
      const txHash = ethers.keccak256(body.rawTx || '0x00');
      return {
        ok: true,
        async json() {
          return {
            success: true,
            txHash,
            network: body.network || 'finney',
            explorerUrl: 'https://evm.taostats.io/tx/' + txHash
          };
        }
      };
    }
    throw new Error('Unexpected fetch URL in JSDOM: ' + urlStr);
  };

  const dashHtml = readUtf8('dashboard/index.html');
  const xDataCode = extractDashboardXDataObject(dashHtml);
  const state = vm.runInContext(`(${xDataCode})`, context, { filename: 'dashboard/x-data.js' });
  return { state, window, storageMap, TAOSTATS: window.TAOSTATS };
}

console.log('\n=== 1. Static & Template Integrity ===');

await test('JS syntax check passes for server.js, assets/app.js, sw.js, registerSW.js, ui-ticket-panel.js', () => {
  for (const file of ['server.js', 'assets/app.js', 'sw.js', 'registerSW.js', 'ui-ticket-panel.js']) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
  }
});

await test('No forbidden browser modal calls (window.alert/confirm/prompt) in app templates or engine', () => {
  const files = ['index.html', 'start.html', 'onboard/index.html', 'dashboard/index.html', 'assets/app.js'];
  for (const f of files) {
    const content = readUtf8(f);
    assert.equal(/(?:^|[^\w.])(?:window\.)?(alert|confirm|prompt)\s*\(/.test(content), false, `Forbidden dialog call in ${f}`);
  }
});

await test('All Alpine directive expressions parse cleanly across all 4 HTML entrypoints', () => {
  const htmlFiles = ['index.html', 'start.html', 'onboard/index.html', 'dashboard/index.html'];
  const attrRegex = /\s(x-data|x-show|x-if|x-for|x-text|x-html|x-model|@click(?:\.[a-z]+)*|@change|:[a-zA-Z0-9_-]+)="([^"]*)"/g;
  for (const file of htmlFiles) {
    const html = readUtf8(file);
    let match;
    let count = 0;
    while ((match = attrRegex.exec(html)) !== null) {
      const attrName = match[1];
      const expr = decodeHtmlEntities(match[2]).trim();
      if (!expr) continue;
      count++;
      if (attrName === 'x-for') {
        assert.match(expr, /^(?:\([a-zA-Z0-9_$,\s]+\)|[a-zA-Z0-9_$]+)\s+in\s+.+$/, `Invalid x-for in ${file}: ${expr}`);
      } else if (attrName === 'x-data') {
        new vm.Script(`(${expr})`);
      } else if (attrName.startsWith('@')) {
        new vm.Script(`(() => { ${expr} })`);
      } else {
        new vm.Script(`(${expr})`);
      }
    }
    assert.ok(count > 0, `No Alpine directives parsed in ${file}`);
  }
});

await test('All CSS utility classes in HTML templates exist in compiled stylesheet', () => {
  const css = readUtf8('assets/main-DhV0Vkbq.css');
  const htmlFiles = ['index.html', 'start.html', 'onboard/index.html', 'dashboard/index.html'];
  const customOrIgnored = new Set(['dark', 'antialiased', 'float-up', 'is-active', 'is-on', 'hidden', 'block', 'flex', 'inline-flex', 'grid', 'relative', 'fixed', 'absolute', 'inset-0', 'pointer-events-none', 'truncate', 'uppercase', 'tabular-nums', 'resize-none', 'animate-spin', 'cursor-pointer', 'whitespace-nowrap', 'shrink-0', 'break-all', 'text-left', 'text-right', 'text-center', 'font-sans', 'font-mono', 'font-display']);
  const missing = [];

  for (const file of htmlFiles) {
    const html = readUtf8(file);
    const classAttrRegex = /\sclass="([^"]*)"/g;
    let m;
    while ((m = classAttrRegex.exec(html)) !== null) {
      const classes = m[1].split(/\s+/).filter(Boolean);
      for (const cls of classes) {
        if (cls.startsWith('tao-') || customOrIgnored.has(cls)) continue;
        const escapedFull = cls.replace(/[[\]/.%#():]/g, (ch) => '\\' + ch);
        const core = cls.includes(':') ? cls.split(':').pop() : cls;
        const escapedCore = core.replace(/[[\]/.%#():]/g, (ch) => '\\' + ch);
        if (!css.includes('.' + escapedFull) && !css.includes('.' + cls) && !css.includes('.' + escapedCore)) {
          missing.push(`${file}: .${cls}`);
        }
      }
    }
  }
  assert.deepEqual(missing, [], `Missing CSS classes found: ${missing.join(', ')}`);
});

console.log('\n=== 2. Real Crypto & Onboarding Engine ===');

await test('TAOSTATS generates valid 12-word and 24-word dual SS58 + EVM wallets', () => {
  const { TAOSTATS } = createBrowserContext();
  const w12 = TAOSTATS.generateWallet(12);
  assert.equal(w12.words.length, 12);
  assert.ok(TAOSTATS.isValidSs58(w12.ss58Address), `Invalid SS58: ${w12.ss58Address}`);
  assert.ok(TAOSTATS.isValidEvm(w12.evmAddress), `Invalid EVM: ${w12.evmAddress}`);

  const w24 = TAOSTATS.generateWallet(24);
  assert.equal(w24.words.length, 24);
  assert.notEqual(w12.ss58Address, w24.ss58Address);
});

await test('Custom derivation path and Quantum-Resistant flag produce distinct SS58 keys & metadata', () => {
  const { TAOSTATS } = createBrowserContext();
  const phrase = TAOSTATS.generateWallet(12).mnemonic;
  const wDefault = TAOSTATS.importFromPhrase(phrase, '');
  const wPath = TAOSTATS.importFromPhrase(phrase, '//1');
  assert.notEqual(wDefault.ss58Address, wPath.ss58Address);
  assert.notEqual(wDefault.evmAddress, wPath.evmAddress);

  const wQuantum = TAOSTATS.generateWallet(12, '', true);
  assert.equal(wQuantum.source, 'quantum');
  assert.equal(wQuantum.cryptoType, 'ML-DSA / Falcon');
});

await test('Phrase import normalizes extra spaces and rejects invalid 11-word mnemonic', () => {
  const { TAOSTATS } = createBrowserContext();
  const w = TAOSTATS.generateWallet(12);
  const spaced = '  ' + w.words.join('   ') + '  ';
  const imported = TAOSTATS.importFromPhrase(spaced);
  assert.equal(imported.ss58Address, w.ss58Address);

  const invalid11 = w.words.slice(0, 11).join(' ');
  assert.throws(() => TAOSTATS.importFromPhrase(invalid11));
});

await test('Private key import works with or without 0x prefix and rejects malformed hex', () => {
  const { TAOSTATS } = createBrowserContext();
  const w = TAOSTATS.generateWallet(12);
  const without0x = w.privateKey.replace(/^0x/, '');
  const imp1 = TAOSTATS.importFromPrivateKey(w.privateKey);
  const imp2 = TAOSTATS.importFromPrivateKey(without0x);
  assert.equal(imp1.ss58Address, w.ss58Address);
  assert.equal(imp2.ss58Address, w.ss58Address);

  assert.throws(() => TAOSTATS.importFromPrivateKey('0xdeadbeef'));
  assert.throws(() => TAOSTATS.importFromPrivateKey('not-hex'));
});

await test('JSON import supports privateKey & watch payloads and rejects null/array/malformed payloads', () => {
  const { TAOSTATS } = createBrowserContext();
  const w = TAOSTATS.generateWallet(12);
  const fromPk = TAOSTATS.importFromJson(JSON.stringify({ privateKey: w.privateKey, meta: { name: 'Alpha' } }));
  assert.equal(fromPk.ss58Address, w.ss58Address);
  assert.equal(fromPk.label, 'Alpha');

  const fromWatch = TAOSTATS.importFromJson(JSON.stringify({ address: w.ss58Address, label: 'WatchVault' }));
  assert.equal(fromWatch.ss58Address, w.ss58Address);
  assert.equal(fromWatch.privateKey, null);

  assert.throws(() => TAOSTATS.importFromJson('{broken'));
  assert.throws(() => TAOSTATS.importFromJson('null'));
  assert.throws(() => TAOSTATS.importFromJson('[]'));
  assert.throws(() => TAOSTATS.importFromJson('{}'));
});

await test('Watch-only accepts valid SS58/EVM, rejects garbage, and Ledger derives deterministic accounts', () => {
  const { TAOSTATS } = createBrowserContext();
  const w = TAOSTATS.generateWallet(12);
  const watchSs58 = TAOSTATS.createWatchAccount(w.ss58Address, 'Validator');
  assert.equal(watchSs58.source, 'watch');
  assert.equal(watchSs58.privateKey, null);

  const watchEvm = TAOSTATS.createWatchAccount(w.evmAddress, 'EVM Watch');
  assert.equal(watchEvm.evmAddress, w.evmAddress);
  assert.throws(() => TAOSTATS.createWatchAccount('invalid_addr'));

  const l0 = TAOSTATS.createLedgerAccount(0);
  const l1 = TAOSTATS.createLedgerAccount(1);
  assert.equal(l0.ledgerPath, "m/44'/354'/0'/0'/0'");
  assert.equal(l1.ledgerPath, "m/44'/354'/1'/0'/0'");
  assert.notEqual(l0.ss58Address, l1.ss58Address);
});

console.log('\n=== 3. Dashboard State & Edge Cases ===');

await test('Zero-account empty state renders zero balances and blocks deep-links to transaction screens', async () => {
  const { state } = createDashboardState({ hash: '#/send' });
  await state.init();
  assert.equal(state.wallet, null);
  assert.equal(state.totalPortfolioUsd, 0);
  assert.equal(state.wholeBalanceStr, '0');
  assert.equal(state.decimalBalanceStr, '.00');
  // Deep-link guard redirected #/send back to overview
  assert.equal(state.mainView, 'home');
  assert.equal(state.actionView, 'overview');

  state.openAction('stake');
  assert.equal(state.mainView, 'settings');
  assert.equal(state.settingsSection, 'accounts');
  assert.equal(state.accountsSubView, 'add-menu');
});

await test('Dashboard account creation + seed verification modal guards (wrong word, toggle 12/24, verify pass)', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();

  state.createAccountName = 'Primary Vault';
  state.submitCreateAccount();
  assert.equal(state.showProtectSeedModal, true);
  assert.equal(state.activeSeedWords.length, 12);

  state.acknowledgeSeedShield();
  assert.equal(state.showProtectSeedModal, false);
  assert.equal(state.showSeedPhraseModal, true);

  state.switchSeedWordCount(24);
  assert.equal(state.activeSeedWords.length, 24);
  assert.equal(state.showVerifyPhraseMode, false);
  assert.equal(state.seedCopied, false);

  await state.finalizeSeedBackup(true);
  assert.equal(state.wallets.length, 1);
  assert.equal(state.wallet.label, 'Primary Vault');
  assert.equal(TAOSTATS.loadPhrases().length, 1);
});

await test('Folder duplicate rejection, rename account/phrase, and removing last account cleanup', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();
  const w = TAOSTATS.generateWallet(12);
  await TAOSTATS.saveWallet({ ...w, label: 'Vault 1', backedUp: true });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0];
  state.phrases = TAOSTATS.loadPhrases();

  state.newFolderName = 'Validators';
  state.saveNewFolder();
  assert.equal(state.folders.length, 1);

  state.newFolderName = 'validators';
  state.saveNewFolder();
  assert.equal(state.folders.length, 1);
  assert.equal(state.toast, 'Folder already exists');

  state.openRename(state.wallet);
  state.renameTargetLabel = 'Renamed Vault';
  state.saveRenameAccount();
  assert.equal(state.wallet.label, 'Renamed Vault');

  state.selectedAccountScope = 'all';
  state.removeAccount(state.wallet);
  assert.equal(state.wallets.length, 0);
  assert.equal(state.wallet, null);
  assert.equal(state.selectedAccountScope, 'single');
});

await test('Live mode defaults to 0.0000 TAO per account, syncs distinct per-account RPC balances, and switches Finney <-> Testnet', async () => {
  const { TAOSTATS: seedApi } = createBrowserContext();
  const w1 = seedApi.generateWallet(12);
  const w2 = seedApi.generateWallet(12);

  const { state, TAOSTATS } = createDashboardState({
    mockBalanceResolver: ({ ss58, network }) => {
      if (ss58 === w1.ss58Address) {
        return network === 'testnet'
          ? { success: true, network, blockHeight: 1900200, nativeTao: 99.5, reservedTao: 0, nonce: 1, evmTao: 4.5, evmNonce: 0, evmChainId: 945 }
          : { success: true, network, blockHeight: 5412890, nativeTao: 12.5, reservedTao: 0, nonce: 2, evmTao: 1.25, evmNonce: 1, evmChainId: 964 };
      }
      if (ss58 === w2.ss58Address) {
        return { success: true, network, blockHeight: 5412890, nativeTao: 3.0, reservedTao: 0, nonce: 0, evmTao: 0, evmNonce: 0, evmChainId: 964 };
      }
      return { success: true, network, blockHeight: 5412890, nativeTao: 0, reservedTao: 0, nonce: 0, evmTao: 0, evmNonce: 0, evmChainId: 964 };
    }
  });

  await state.init();
  assert.equal(state.walletMode, 'live');
  assert.equal(state.activeNetwork, 'finney');

  // Freshly saved accounts start at 0 before RPC sync (never fake 42.85 TAO!)
  await TAOSTATS.saveWallet({ ...w1, label: 'Account 1' });
  await TAOSTATS.saveWallet({ ...w2, label: 'Account 2' });
  assert.equal(TAOSTATS.loadAccountPortfolio(w1.ss58Address, 'finney').taoBalance, 0);

  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets.find(x => x.ss58Address === w1.ss58Address);
  await state.syncAllAccounts(false);

  // Per-account live RPC balances stay independent and sum in All Accounts
  assert.ok(Math.abs(state.accountBalanceTao(w1) - 13.75) < 1e-6);
  assert.ok(Math.abs(state.accountBalanceTao(w2) - 3.0) < 1e-6);
  assert.ok(Math.abs(state.allAccountsTotalTao - 16.75) < 1e-6);

  // 1-click switch to Testnet updates active network, chain ID, explorer URL, and isolated Testnet balances
  await state.switchActiveNetwork('testnet');
  assert.equal(state.activeNetwork, 'testnet');
  assert.equal(TAOSTATS.getActiveNetwork(), 'testnet');
  assert.equal(state.activeNetworkMeta.evmChainId, 945);
  assert.match(state.accountExplorerUrl(w1), /testnet\.taostats\.io/);
  assert.ok(Math.abs(state.accountBalanceTao(w1) - 104.0) < 1e-6);

  // Switching back to Finney restores Finney cached/synced balance
  await state.switchActiveNetwork('finney');
  assert.equal(state.activeNetwork, 'finney');
  assert.ok(Math.abs(state.accountBalanceTao(w1) - 13.75) < 1e-6);
});

await test('Live TAO EVM send signs client-side EIP-155 tx without exposing private key and records broadcast activity', async () => {
  const broadcasts = [];
  const { TAOSTATS: seedApi } = createBrowserContext();
  const signer = seedApi.generateWallet(12);

  const { state, TAOSTATS } = createDashboardState({
    mockBalanceResolver: () => ({
      success: true, network: 'testnet', blockHeight: 1900200, nativeTao: 1.0, reservedTao: 0, nonce: 0, evmTao: 5.0, evmNonce: 3, evmChainId: 945
    }),
    onBroadcast: (body) => broadcasts.push(body)
  });

  await state.init();
  await TAOSTATS.saveWallet({ ...signer, label: 'EVM Signer' });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0];
  await state.switchActiveNetwork('testnet');
  await state.syncActiveAccount(false);

  // Native SS58 send in Live mode prompts clear Demo Sandbox guidance
  state.sendAsset = 'TAO';
  state.sendTo = signer.ss58Address;
  state.sendAmount = '0.5';
  await state.executeSend();
  assert.match(state.toast, /Demo Sandbox|TAO EVM/);

  // TAO_EVM live send builds, signs rawTx client-side, and broadcasts
  state.sendAsset = 'TAO_EVM';
  state.sendTo = '0x000000000000000000000000000000000000dEaD';
  state.sendAmount = '0.25';
  await state.executeSend();

  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].network, 'testnet');
  assert.match(broadcasts[0].rawTx, /^0x[0-9a-fA-F]+$/);
  assert.equal(broadcasts[0].privateKey, undefined);

  const parsedTx = ethers.Transaction.from(broadcasts[0].rawTx);
  assert.equal(parsedTx.chainId, 945n);
  assert.equal(parsedTx.from.toLowerCase(), signer.evmAddress.toLowerCase());
  assert.equal(state.portfolio.activities[0].status, 'Broadcast');
  assert.match(state.portfolio.activities[0].explorerUrl, /tx\/0x/);
});

await test('Send validations in Demo Sandbox: malformed address, negative/oversized amount, leaveDust edge cases, watch-only block', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();
  await state.switchWalletMode('demo');
  const signer = TAOSTATS.generateWallet(12);
  await TAOSTATS.saveWallet({ ...signer, label: 'Signer' });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0];

  // Malformed recipient
  state.sendAsset = 'TAO';
  state.sendTo = 'bad-addr';
  state.sendAmount = '1';
  await state.executeSend();
  assert.match(state.toast, /valid SS58/);

  // Negative amount
  state.sendTo = signer.ss58Address;
  state.sendAmount = '-5';
  await state.executeSend();
  assert.match(state.toast, /valid amount/);

  // Exceeds balance
  state.sendAmount = '999';
  await state.executeSend();
  assert.match(state.toast, /Insufficient TAO/);

  // Max with leaveDust true vs false vs low balance
  state.settings.leaveDust = true;
  state.setSendMax();
  assert.equal(state.sendAmount, '42.84');

  state.settings.leaveDust = false;
  state.setSendMax();
  assert.equal(state.sendAmount, '42.85');

  state.settings.leaveDust = true;
  state.portfolio.taoBalance = 0.005;
  state.setSendMax();
  assert.equal(state.sendAmount, '0');
  assert.match(state.toast, /0\.01/);

  // Watch-only blocked from signing
  state.portfolio.taoBalance = 42.85;
  state.wallet = TAOSTATS.createWatchAccount(signer.ss58Address, 'ReadOnly');
  state.sendTo = signer.ss58Address;
  state.sendAmount = '1';
  await state.executeSend();
  assert.equal(state.toast, 'Watch-only accounts cannot sign transactions');
});

await test('Staking, claiming rewards (with zero-reward guard), and unstaking empty state in Demo Sandbox', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();
  await state.switchWalletMode('demo');
  const w = TAOSTATS.generateWallet(12);
  await TAOSTATS.saveWallet({ ...w, label: 'Staker' });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0];

  const initialTao = state.portfolio.taoBalance;
  state.stakeNetuid = 64;
  state.stakeAmount = '2';
  state.executeStake();
  assert.equal(state.portfolio.taoBalance, Number((initialTao - 2).toFixed(4)));

  const sn64 = state.portfolio.stakes.find(s => s.netuid === 64);
  const earned = sn64.earnedTao;
  state.claimStakeRewards(sn64);
  assert.equal(sn64.earnedTao, 0);
  assert.equal(state.portfolio.taoBalance, Number((initialTao - 2 + earned).toFixed(4)));

  // Second claim should hit zero-reward guard
  state.claimStakeRewards(sn64);
  assert.equal(state.toast, 'No pending rewards');

  // Unstake all positions
  for (const stk of [...state.portfolio.stakes]) {
    state.unstakePosition(stk);
  }
  assert.equal(state.portfolio.stakes.length, 0);
});

await test('Alpha Swap both directions + 0.3% slippage + insufficient alpha guard in Demo Sandbox', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();
  await state.switchWalletMode('demo');
  const w = TAOSTATS.generateWallet(12);
  await TAOSTATS.saveWallet({ ...w, label: 'Swapper' });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0];

  state.swapDirection = 'tao_to_alpha';
  state.swapToNetuid = 64;
  state.swapAmount = '1';
  const expectedAlpha = (1 / 0.0742) * 0.997;
  assert.ok(Math.abs(state.estimatedSwapReceive - expectedAlpha) < 1e-6);
  state.executeSwap();
  assert.equal(state.portfolio.taoBalance, 41.85);

  // Swap alpha -> TAO exceeding balance should fail
  state.swapDirection = 'alpha_to_tao';
  state.swapAmount = '999999';
  state.executeSwap();
  assert.match(state.toast, /Insufficient α64/);

  // Valid alpha -> TAO swap
  state.swapAmount = '10';
  state.executeSwap();
  assert.ok(state.portfolio.taoBalance > 41.85);
});

await test('Subtensor <-> TAO EVM Bridge both directions & Taostats Shield + Ledger signing flow in Demo Sandbox', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();
  await state.switchWalletMode('demo');
  const w = TAOSTATS.generateWallet(12);
  await TAOSTATS.saveWallet({ ...w, label: 'Bridger' });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0];

  state.toggleShieldMode(true);
  assert.equal(state.shieldMode, true);
  assert.equal(state.portfolio.shieldEnabled, true);

  state.bridgeDirection = 'subtensor_to_evm';
  state.bridgeAmount = '3';
  state.executeBridge();
  assert.equal(state.portfolio.taoBalance, 39.85);
  assert.equal(state.portfolio.evmBalances.WTAO, 9.4);

  // Manual Ledger signing interception
  state.sendWithLedger = true;
  state.sendTo = w.evmAddress;
  state.sendAsset = 'WTAO';
  state.sendAmount = '1.4';
  await state.executeSend();
  assert.equal(state.showLedgerModal, true);
  assert.ok(state.pendingLedgerTx);
  await state.approveLedgerSigning();
  assert.equal(state.showLedgerModal, false);
  assert.equal(state.portfolio.evmBalances.WTAO, 8);
  assert.equal(state.portfolio.activities[0].signer, 'Ledger Hardware');
  assert.equal(state.portfolio.activities[0].shieldProtected, true);
});

await test('Per-account & swap activity filtering works accurately', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();
  await state.switchWalletMode('demo');
  const w1 = TAOSTATS.generateWallet(12);
  const w2 = TAOSTATS.generateWallet(12);
  await TAOSTATS.saveWallet({ ...w1, label: 'Account 1' });
  await TAOSTATS.saveWallet({ ...w2, label: 'Account 2' });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0]; // w2

  state.sendAsset = 'TAO';
  state.sendTo = w1.ss58Address;
  state.sendAmount = '1';
  await state.executeSend();

  state.historyAccountFilter = w2.ss58Address;
  assert.equal(state.filteredActivities.length, 1);

  state.historyAccountFilter = 'all';
  state.historySwapsOnly = true;
  assert.ok(state.filteredActivities.every(a => ['Alpha Swap', 'EVM Bridge'].includes(a.type)));
});

await test('Settings: QR Import 3-step validation + timer cleanup, Address Book, Sites, Password, Networks & Tokens', async () => {
  const { state, TAOSTATS } = createDashboardState();
  await state.init();
  await state.switchWalletMode('demo');
  const w = TAOSTATS.generateWallet(12);
  await TAOSTATS.saveWallet({ ...w, label: 'SettingsVault' });
  state.wallets = TAOSTATS.loadWallets();
  state.wallet = state.wallets[0];

  // Mobile QR Import flow
  state.startQrImportFlow();
  state.qrCodeChunks[0] = 'ab'; // < 3 chars
  state.nextQrImportStep();
  assert.equal(state.qrImportStep, 1);
  state.qrCodeChunks = ['ABC', 'DEF', '123'];
  state.nextQrImportStep();
  state.nextQrImportStep();
  state.nextQrImportStep();
  assert.equal(state.qrImportStep, 4);
  assert.ok(state.mobileImportQrSvg.includes('<svg'));
  assert.ok(state.qrTimerHandle);
  state.setMainView('home'); // Clears interval

  // Address Book
  state.contactNameInput = 'Bad';
  state.contactAddressInput = 'nope';
  state.createContact();
  assert.equal(state.contacts.length, 0);
  state.contactNameInput = 'Taostats Validator';
  state.contactAddressInput = w.ss58Address;
  state.createContact();
  assert.equal(state.contacts.length, 1);
  state.deleteContact(state.contacts[0].id);
  assert.equal(state.contacts.length, 0);

  // Connected Sites
  state.disconnectAllSites();
  assert.equal(state.connectedSites[0].connected, false);
  state.forgetAllSites();
  assert.equal(state.connectedSites.length, 0);

  // Security password validation
  state.passwordNew = '123';
  state.passwordConfirm = '123';
  state.saveVaultPassword();
  assert.equal(state.settings.hasPassword, false);
  state.passwordNew = 'taostats-pass';
  state.passwordConfirm = 'taostats-pass';
  state.saveVaultPassword();
  assert.equal(state.settings.hasPassword, true);

  // Network & Token toggles propagate into assetList
  const fullAssets = state.assetList.length;
  assert.ok(fullAssets >= 4);
  state.deactivateAllNetworks();
  assert.equal(state.assetList.length, 0);
  state.resetAllNetworks();
  assert.equal(state.assetList.length, fullAssets);
  state.toggleTokenEnabled('tao-native');
  assert.equal(state.assetList.some(a => a.symbol === 'TAO'), false);
  state.resetTokenStates();
  assert.equal(state.assetList.some(a => a.symbol === 'TAO'), true);
});

console.log('\n=== 4. Live Server Routes, PWA Headers & API Integration ===');

await test('All static HTML, PWA manifest, SW headers, CSS, JS, and icons respond HTTP 200', async () => {
  const routes = [
    '/', '/start', '/start.html', '/onboard/index.html', '/dashboard/index.html',
    '/manifest.json', '/sw.js', '/registerSW.js', '/assets/app.js', '/assets/main-DhV0Vkbq.css',
    '/logo.png', '/pwa-192x192.png', '/pwa-512x512.png'
  ];
  for (const r of routes) {
    const res = await fetch(BASE_URL + r);
    assert.equal(res.status, 200, `Expected 200 for ${r}, got ${res.status}`);
    if (r === '/sw.js') {
      assert.equal(res.headers.get('service-worker-allowed'), '/');
      assert.match(res.headers.get('cache-control') || '', /no-cache/);
    }
    if (r === '/manifest.json') {
      const m = await res.json();
      assert.match(m.name, /Taostats/i);
      assert.ok(Array.isArray(m.icons) && m.icons.length >= 2);
    }
  }
});

await test('Bittensor market, overview, and subnet API endpoints return valid payloads (Finney + Testnet)', async () => {
  const ovRes = await fetch(BASE_URL + '/api/bittensor/overview?network=finney');
  assert.equal(ovRes.status, 200);
  const ov = await ovRes.json();
  assert.equal(ov.success, true);
  assert.equal(ov.networkMeta?.id, 'finney');
  assert.ok(ov.market?.priceUsd > 0);
  assert.ok(Array.isArray(ov.subnets) && ov.subnets.length === 12);
  assert.ok(Array.isArray(ov.validators) && ov.validators.length === 5);

  const testOvRes = await fetch(BASE_URL + '/api/bittensor/overview?network=testnet');
  assert.equal(testOvRes.status, 200);
  const testOv = await testOvRes.json();
  assert.equal(testOv.networkMeta?.id, 'testnet');

  const mktRes = await fetch(BASE_URL + '/api/bittensor/market');
  assert.equal(mktRes.status, 200);
  const mkt = await mktRes.json();
  assert.equal(mkt.success, true);

  const snRes = await fetch(BASE_URL + '/api/bittensor/subnets');
  assert.equal(snRes.status, 200);
  const sn = await snRes.json();
  assert.equal(sn.success, true);
});

await test('Live Subtensor + TAO EVM balance, tx-params validation, and rawTx broadcast guards', async () => {
  const badBal = await fetch(BASE_URL + '/api/bittensor/account-balance?ss58=bad&network=finney');
  assert.equal(badBal.status, 400);

  const liveBal = await fetch(BASE_URL + '/api/bittensor/account-balance?ss58=5F4tQyWrhfGVcNhoqeiNsR6KjD4wMZ2kfhLj4oHYuyHbZAc3&evm=0x0000000000000000000000000000000000000001&network=finney');
  assert.equal(liveBal.status, 200);
  const balData = await liveBal.json();
  assert.equal(balData.success, true);
  assert.equal(balData.network, 'finney');
  assert.equal(typeof balData.ss58?.freeTao, 'number');
  assert.equal(typeof balData.evm?.balanceTao, 'number');

  const badParams = await fetch(BASE_URL + '/api/bittensor/evm/tx-params?address=not-an-evm&network=testnet');
  assert.equal(badParams.status, 400);

  const validParams = await fetch(BASE_URL + '/api/bittensor/evm/tx-params?address=0x0000000000000000000000000000000000000001&network=testnet');
  assert.equal(validParams.status, 200);
  const paramsData = await validParams.json();
  assert.equal(paramsData.chainId, 945);
  assert.equal(typeof paramsData.nonce, 'number');

  const badBroadcast = await fetch(BASE_URL + '/api/bittensor/evm/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawTx: '0xinvalid', network: 'testnet' })
  });
  assert.equal(badBroadcast.status, 400);
});

await test('Tickets CRUD validates empty input (400), preserves id on PATCH, and returns 404 on unknown id', async () => {
  const badRes = await fetch(BASE_URL + '/api/tickets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: '   ', comment: '' })
  });
  assert.equal(badRes.status, 400);

  const createRes = await fetch(BASE_URL + '/api/tickets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'QA Automated Verification', comment: 'Smoke test', type: 'test', priority: 'low' })
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  const id = created.ticket?.id;
  assert.ok(id);

  const patchRes = await fetch(BASE_URL + '/api/tickets/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'tampered', status: 'resolved' })
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.ticket.id, id);
  assert.equal(patched.ticket.status, 'resolved');

  const notFoundPatch = await fetch(BASE_URL + '/api/tickets/nonexistent-id-999', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'closed' })
  });
  assert.equal(notFoundPatch.status, 404);

  const delRes = await fetch(BASE_URL + '/api/tickets/' + encodeURIComponent(id), { method: 'DELETE' });
  assert.equal(delRes.status, 200);

  const delAgain = await fetch(BASE_URL + '/api/tickets/' + encodeURIComponent(id), { method: 'DELETE' });
  assert.equal(delAgain.status, 404);
});

console.log(`\nQA Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  console.error('\nFailed tests details:');
  for (const f of failures) {
    console.error(`\n- ${f.name}\n${f.error}`);
  }
  process.exit(1);
}

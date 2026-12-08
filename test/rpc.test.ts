import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RpcMethodUnavailable, SolanaRpc, SYSTEM_PROGRAM } from '../src/solana/rpc.ts';

const CURVE_PDA = 'PumpCurvePDA11111111111111111111111111111111';
const AMM_PROGRAM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';

/** Replaces fetch with canned JSON-RPC answers keyed by method. */
function stubRpc(answers: Record<string, unknown[]>): () => void {
  const original = globalThis.fetch;
  const calls: Record<string, number> = {};
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    const { method } = JSON.parse(init.body) as { method: string };
    const queue = answers[method] ?? [];
    const i = calls[method] ?? 0;
    calls[method] = i + 1;
    const body = queue[Math.min(i, queue.length - 1)];
    return { ok: true, status: 200, json: async () => body };
  }) as unknown as typeof globalThis.fetch;
  return () => { globalThis.fetch = original; };
}

const largestAccounts = {
  result: { value: [
    { address: 'TokenAccVault', amount: '800' },
    { address: 'TokenAccWhale', amount: '150' },
    { address: 'TokenAccSmall', amount: '50' },
  ] },
};
const tokenAccountOwners = {
  result: { value: [
    { data: { parsed: { info: { owner: CURVE_PDA } } } },
    { data: { parsed: { info: { owner: 'Whale1111111111111111111111111111111111111' } } } },
    { data: { parsed: { info: { owner: 'Small1111111111111111111111111111111111111' } } } },
  ] },
};
const ownerPrograms = {
  result: { value: [
    { owner: AMM_PROGRAM },
    { owner: SYSTEM_PROGRAM },
    { owner: SYSTEM_PROGRAM },
  ] },
};

test('the pool vault is excluded from the wallet share and reported separately', async () => {
  const restore = stubRpc({
    getTokenLargestAccounts: [largestAccounts],
    getMultipleAccounts: [tokenAccountOwners, ownerPrograms],
  });
  try {
    const rpc = new SolanaRpc('https://rpc.example', { maxRps: 1000 });
    const h = await rpc.holderFacts('Mint111', '1000');
    assert.ok(h !== null);
    // 800 of 1000 sits in the curve, so the biggest actual wallet holds 15%,
    // not the 80% a naive read of getTokenLargestAccounts would report.
    assert.equal(h.topHolderPct, 15);
    assert.equal(h.top10Pct, 20);
    assert.equal(h.programOwnedPct, 80);
    assert.equal(h.rawSource, 'solana-rpc:getTokenLargestAccounts');
  } finally { restore(); }
});

test('an owner the RPC does not return counts as program-controlled, not as a wallet', async () => {
  const restore = stubRpc({
    getTokenLargestAccounts: [largestAccounts],
    getMultipleAccounts: [tokenAccountOwners, { result: { value: [null, null, { owner: SYSTEM_PROGRAM }] } }],
  });
  try {
    const rpc = new SolanaRpc('https://rpc.example', { maxRps: 1000 });
    const h = await rpc.holderFacts('Mint111', '1000');
    assert.ok(h !== null);
    assert.equal(h.topHolderPct, 5);
    assert.equal(h.programOwnedPct, 95);
  } finally { restore(); }
});

test('a refused method is typed so the scan can stop asking, not retried as a failure', async () => {
  const restore = stubRpc({
    getTokenLargestAccounts: [{ error: { code: -32602, message: 'Indexed requests require a personal token.' } }],
  });
  try {
    const rpc = new SolanaRpc('https://rpc.example', { maxRps: 1000 });
    await assert.rejects(() => rpc.holderFacts('Mint111', '1000'), RpcMethodUnavailable);
  } finally { restore(); }
});

test('a mint with no readable supply is unevaluated rather than divided by zero', async () => {
  const restore = stubRpc({ getTokenLargestAccounts: [largestAccounts] });
  try {
    const rpc = new SolanaRpc('https://rpc.example', { maxRps: 1000 });
    assert.equal(await rpc.holderFacts('Mint111', '0'), null);
  } finally { restore(); }
});

test('calls are paced to the configured rate', async () => {
  const restore = stubRpc({ getAccountInfo: [{ result: { value: null } }] });
  try {
    const rpc = new SolanaRpc('https://rpc.example', { maxRps: 20 });
    const started = Date.now();
    await Promise.all([rpc.mintFacts('a'), rpc.mintFacts('b'), rpc.mintFacts('c')]);
    // three calls at 20/s cannot finish faster than two intervals
    assert.ok(Date.now() - started >= 90, `took ${Date.now() - started}ms`);
  } finally { restore(); }
});

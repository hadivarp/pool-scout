import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess, verdictFor } from '../src/rules/engine.ts';
import { mintAuthorityLive } from '../src/rules/mintAuthority.ts';
import { thinLiquidity, THIN_LIQUIDITY_USD } from '../src/rules/thinLiquidity.ts';
import { abnormalEarlyTrades } from '../src/rules/abnormalEarlyTrades.ts';
import type { MintFacts, PoolSnapshot, RuleContext } from '../src/rules/types.ts';

const NOW = new Date('2026-12-07T12:00:00Z');

function pool(over: Partial<PoolSnapshot> = {}): PoolSnapshot {
  return {
    poolAddress: 'Pool1111111111111111111111111111111111111111',
    name: 'TEST / SOL',
    dex: 'raydium',
    createdAt: '2026-12-07T11:00:00Z',
    baseMint: 'Mint111111111111111111111111111111111111111',
    quoteMint: 'So11111111111111111111111111111111111111112',
    reserveUsd: 50_000,
    fdvUsd: 100_000,
    volumeUsd: { h1: 1_000 },
    transactions: { h1: { buys: 10, sells: 8, buyers: 9, sellers: 8 } },
    priceChangePct: { h1: 1 },
    fetchedAt: NOW.toISOString(),
    rawSource: 'coingecko:/networks/solana/new_pools',
    fieldPaths: { reserveUsd: 'attributes.reserve_in_usd', transactionsH1: 'attributes.transactions.h1', volumeH1: 'attributes.volume_usd.h1' },
    ...over,
  };
}

function mint(over: Partial<MintFacts> = {}): MintFacts {
  return {
    mint: 'Mint111111111111111111111111111111111111111',
    ownerProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    mintAuthority: null,
    freezeAuthority: null,
    supply: '1000000',
    decimals: 6,
    extensions: [],
    fetchedAt: NOW.toISOString(),
    rawSource: 'solana-rpc:getAccountInfo',
    ...over,
  };
}

const ctx = (over: Partial<RuleContext> = {}): RuleContext => ({ pool: pool(), mint: mint(), holders: null, dev: null, now: NOW, ...over });

test('revoked mint authority does not trigger', () => {
  const f = mintAuthorityLive.evaluate(ctx());
  assert.equal(f.triggered, false);
  assert.equal(f.score, 0);
  assert.equal(f.evidence[0]?.field, 'result.value.data.parsed.info.mintAuthority');
});

test('live mint authority triggers and names the holder', () => {
  const f = mintAuthorityLive.evaluate(ctx({ mint: mint({ mintAuthority: 'Auth9999' }) }));
  assert.equal(f.triggered, true);
  assert.equal(f.score, mintAuthorityLive.weight);
  assert.match(f.explanation, /Auth9999/);
  assert.equal(f.evidence[0]?.value, 'Auth9999');
});

test('a rule with no input reports itself as unevaluated, never as a pass', () => {
  const f = mintAuthorityLive.evaluate(ctx({ mint: null }));
  assert.equal(f.evaluated, false);
  assert.equal(f.triggered, false);
  assert.match(f.explanation, /^Not evaluated:/);
  assert.equal(assess(ctx({ mint: null })).skipped.includes('mint_authority_live'), true);
});

test('a null reserve is unevaluated, not a passing liquidity check', () => {
  const f = thinLiquidity.evaluate(ctx({ pool: pool({ reserveUsd: null }) }));
  assert.equal(f.evaluated, false);
  assert.equal(f.triggered, false);
  // the gap must still carry the field it looked at
  assert.equal(f.evidence[0]?.field, 'attributes.reserve_in_usd');
});

test('coverage falls when inputs are missing', () => {
  const full = assess(ctx({ holders: { mint: 'm', topHolderPct: 5, top10Pct: null, holderCount: null, fetchedAt: NOW.toISOString(), rawSource: 'test' } }));
  const starved = assess(ctx({ mint: null, pool: pool({ reserveUsd: null, transactions: {} }) }));
  assert.equal(full.coverage, 1);
  assert.ok(starved.coverage < 0.3, `expected low coverage, got ${starved.coverage}`);
  assert.equal(starved.score, 0);
  assert.equal(starved.verdict, 'clear');  // score says clear, coverage says do not trust it
});

test('thin liquidity scales with how far below the floor it sits', () => {
  const nearFloor = thinLiquidity.evaluate(ctx({ pool: pool({ reserveUsd: THIN_LIQUIDITY_USD - 50 }) }));
  const almostEmpty = thinLiquidity.evaluate(ctx({ pool: pool({ reserveUsd: 10 }) }));
  assert.equal(nearFloor.triggered, true);
  assert.ok(almostEmpty.score > nearFloor.score, 'emptier pool must score higher');
  assert.ok(almostEmpty.score <= thinLiquidity.weight);
});

test('too few trades is unevaluated, not a pass', () => {
  const f = abnormalEarlyTrades.evaluate(ctx({ pool: pool({ transactions: { h1: { buys: 2, sells: 1, buyers: 2, sellers: 1 } } }) }));
  assert.equal(f.evaluated, false);
  assert.equal(f.triggered, false);
  assert.match(f.explanation, /too few/);
});

test('churn across few wallets triggers with the counts in the test string', () => {
  const f = abnormalEarlyTrades.evaluate(ctx({ pool: pool({ transactions: { h1: { buys: 30, sells: 30, buyers: 3, sellers: 3 } } }) }));
  assert.equal(f.triggered, true);
  assert.match(f.test, /60 trades across 6 wallet slots/);
});

test('verdict bands', () => {
  assert.equal(verdictFor(0), 'clear');
  assert.equal(verdictFor(20), 'watch');
  assert.equal(verdictFor(40), 'risky');
  assert.equal(verdictFor(75), 'avoid');
});

test('every triggered finding carries evidence', () => {
  const a = assess(ctx({ mint: mint({ mintAuthority: 'A', freezeAuthority: 'B' }), pool: pool({ reserveUsd: 100 }) }));
  for (const f of a.findings) {
    if (f.triggered) assert.ok(f.evidence.length > 0, `${f.ruleId} fired without evidence`);
  }
  assert.ok(a.score > 0);
  assert.equal(a.verdict, 'avoid');
});

test('evidence cites the path the provider actually used', () => {
  const jup = thinLiquidity.evaluate(ctx({ pool: pool({ reserveUsd: 100, fieldPaths: { reserveUsd: 'liquidity' }, rawSource: 'jupiter:/tokens/v2/search' }) }));
  assert.equal(jup.evidence[0]?.field, 'liquidity');
  assert.match(jup.test, /^liquidity 100 </);

  const cg = thinLiquidity.evaluate(ctx({ pool: pool({ reserveUsd: 100 }) }));
  assert.equal(cg.evidence[0]?.field, 'attributes.reserve_in_usd');
});

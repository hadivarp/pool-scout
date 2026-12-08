import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess, verdictFor } from '../src/rules/engine.ts';
import { holderConcentration } from '../src/rules/holderConcentration.ts';
import { mintAuthorityLive } from '../src/rules/mintAuthority.ts';
import { thinLiquidity, THIN_LIQUIDITY_USD } from '../src/rules/thinLiquidity.ts';
import { abnormalEarlyTrades } from '../src/rules/abnormalEarlyTrades.ts';
import { riskyTokenExtensions } from '../src/rules/tokenExtensions.ts';
import { serialDeployer, PRIOR_MINTS_NOTABLE } from '../src/rules/serialDeployer.ts';
import { fewHolders, MIN_HOLDERS } from '../src/rules/fewHolders.ts';
import { devHoldings } from '../src/rules/devHoldings.ts';
import type { DevFacts } from '../src/rules/types.ts';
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
    priceUsd: 0.5,
    fdvUsd: 100_000,
    volumeUsd: { h1: 1_000 },
    transactions: { h1: { buys: 10, sells: 8, traders: 17 } },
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
    extensionState: {},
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
  const full = assess(ctx({
    holders: { mint: 'm', topHolderPct: 5, top10Pct: null, holderCount: 120, fetchedAt: NOW.toISOString(), rawSource: 'test' },
    dev: { devAddress: 'D', priorMints: 2, devBalancePct: 1, launchpad: 'x', fetchedAt: NOW.toISOString(), rawSource: 'test' },
  }));
  const starved = assess(ctx({ mint: null, holders: null, dev: null, pool: pool({ reserveUsd: null, transactions: {} }) }));
  assert.equal(full.coverage, 1, 'every rule should run when every input is present');
  assert.equal(starved.coverage, 0, 'nothing can be judged without inputs');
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
  const f = abnormalEarlyTrades.evaluate(ctx({ pool: pool({ transactions: { h1: { buys: 2, sells: 1, traders: 3 } } }) }));
  assert.equal(f.evaluated, false);
  assert.equal(f.triggered, false);
  assert.match(f.explanation, /too few/);
});

test('churn across few wallets triggers with the counts in the test string', () => {
  const f = abnormalEarlyTrades.evaluate(ctx({ pool: pool({ transactions: { h1: { buys: 30, sells: 30, traders: 6 } } }) }));
  assert.equal(f.triggered, true);
  assert.match(f.test, /60 trades across 6 distinct wallets/);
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
  assert.match(jup.test, /^liquidity \$100\.00 </);

  const cg = thinLiquidity.evaluate(ctx({ pool: pool({ reserveUsd: 100 }) }));
  assert.equal(cg.evidence[0]?.field, 'attributes.reserve_in_usd');
});


function dev(over: Partial<DevFacts> = {}): DevFacts {
  return { devAddress: 'Dev1111', priorMints: 1, devBalancePct: 1, launchpad: 'pump.fun', fetchedAt: NOW.toISOString(), rawSource: 'jupiter:/tokens/v2/search', ...over };
}

test('a permanent delegate is caught and the delegate is quoted', () => {
  const f = riskyTokenExtensions.evaluate(ctx({
    mint: mint({ extensions: ['metadataPointer', 'permanentDelegate'], extensionState: { permanentDelegate: { delegate: 'Del9999' } } }),
  }));
  assert.equal(f.triggered, true);
  assert.equal(f.score, 30);
  assert.match(f.test, /permanentDelegate/);
  const state = f.evidence.find((e) => e.field.includes('permanentDelegate]'));
  assert.deepEqual(state?.value, { delegate: 'Del9999' });
});

test('harmless extensions do not trigger but are still listed', () => {
  const f = riskyTokenExtensions.evaluate(ctx({ mint: mint({ extensions: ['metadataPointer', 'tokenMetadata'] }) }));
  assert.equal(f.evaluated, true);
  assert.equal(f.triggered, false);
  assert.match(f.explanation, /metadataPointer, tokenMetadata/);
});

test('extension score is capped at the rule weight', () => {
  const f = riskyTokenExtensions.evaluate(ctx({ mint: mint({ extensions: ['permanentDelegate', 'transferHook', 'nonTransferable'] }) }));
  assert.equal(f.score, riskyTokenExtensions.weight);
});

test('serial deployer scales on a log curve, not linearly', () => {
  const quiet = serialDeployer.evaluate(ctx({ dev: dev({ priorMints: PRIOR_MINTS_NOTABLE - 1 }) }));
  const some = serialDeployer.evaluate(ctx({ dev: dev({ priorMints: 30 }) }));
  const mill = serialDeployer.evaluate(ctx({ dev: dev({ priorMints: 996 }) }));
  assert.equal(quiet.triggered, false);
  assert.equal(some.triggered, true);
  assert.ok(mill.score > some.score);
  assert.equal(mill.score, serialDeployer.weight);
  assert.match(mill.explanation, /996 tokens before/);
});

test('deployer history missing is unevaluated, not a clean deployer', () => {
  const f = serialDeployer.evaluate(ctx({ dev: dev({ priorMints: null }) }));
  assert.equal(f.evaluated, false);
  assert.equal(f.score, 0);
});

test('few holders scales toward the floor', () => {
  const two = fewHolders.evaluate(ctx({ holders: { mint: 'm', topHolderPct: null, top10Pct: null, holderCount: 2, fetchedAt: NOW.toISOString(), rawSource: 'jupiter' } }));
  const many = fewHolders.evaluate(ctx({ holders: { mint: 'm', topHolderPct: null, top10Pct: null, holderCount: MIN_HOLDERS, fetchedAt: NOW.toISOString(), rawSource: 'jupiter' } }));
  assert.equal(two.triggered, true);
  assert.equal(many.triggered, false);
  assert.ok(two.score >= fewHolders.weight - 1);
});

test('dev holdings is reported separately from top-holder share', () => {
  const f = devHoldings.evaluate(ctx({ dev: dev({ devBalancePct: 42.5 }) }));
  assert.equal(f.triggered, true);
  assert.equal(f.evidence[0]?.field, 'audit.devBalancePercentage');
  assert.match(f.explanation, /42\.50%/);
  // and the holder-concentration rule must not borrow it
  const hc = holderConcentration.evaluate(ctx({ holders: { mint: 'm', topHolderPct: null, top10Pct: null, holderCount: 9, fetchedAt: NOW.toISOString(), rawSource: 'jupiter' } }));
  assert.equal(hc.evaluated, false);
});

// --- distinct-trader count: unknown must never read as "nobody traded" -------

test('an absent trader count makes the churn half unknown, not a pass on zero wallets', () => {
  // The old shape stored Jupiter's numTraders in `buyers` with a hard zero in
  // `sellers`; when numTraders was missing the rule saw 0 wallets and quietly
  // passed. A missing input is a gap, never a clean result.
  const f = abnormalEarlyTrades.evaluate(ctx({
    pool: pool({ transactions: { h1: { buys: 20, sells: 15, traders: null } }, volumeUsd: { h1: null }, reserveUsd: null }),
  }));
  assert.equal(f.evaluated, false);
  assert.match(f.test, /neither a usable distinct-trader count nor a reserve/);
});

test('an absent trader count still lets the turnover half be judged, and says so', () => {
  const f = abnormalEarlyTrades.evaluate(ctx({
    pool: pool({ transactions: { h1: { buys: 20, sells: 15, traders: null } }, volumeUsd: { h1: 4000 }, reserveUsd: 100 }),
  }));
  assert.equal(f.evaluated, true);
  assert.equal(f.triggered, true);
  assert.match(f.explanation, /churn half could not be judged/);
  // scored on the turnover half alone, not the full weight
  assert.equal(f.score, 6);
});

test('more wallets than trades is impossible, so the count is treated as unknown', () => {
  const f = abnormalEarlyTrades.evaluate(ctx({
    pool: pool({ transactions: { h1: { buys: 5, sells: 5, traders: 99 } }, volumeUsd: { h1: null }, reserveUsd: null }),
  }));
  assert.equal(f.evaluated, false);
});

test('a zero trader count against real trades is implausible and treated as unknown', () => {
  const f = abnormalEarlyTrades.evaluate(ctx({
    pool: pool({ transactions: { h1: { buys: 18, sells: 17, traders: 0 } }, volumeUsd: { h1: null }, reserveUsd: null }),
  }));
  assert.equal(f.evaluated, false);
});

test('money in the test string is formatted, never a raw float', () => {
  const f = abnormalEarlyTrades.evaluate(ctx({
    pool: pool({ transactions: { h1: { buys: 20, sells: 15, traders: 30 } }, volumeUsd: { h1: 375.51294575161563 }, reserveUsd: 102.2271 }),
  }));
  assert.match(f.test, /\$375\.51 is 3\.7x the \$102\.23 reserve/);
  assert.doesNotMatch(f.test, /375\.51294/);
});

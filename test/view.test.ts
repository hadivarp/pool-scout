import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, formatValue, renderPage, type PageData } from '../src/web/view.ts';

const page = (over: Partial<PageData> = {}): PageData => ({
  generatedAt: '2026-12-08T09:00:00.000Z',
  attribution: 'Token and liquidity data from Jupiter — https://jup.ag',
  pools: [{
    poolAddress: 'Pool1111111111111111111111111111111111111111',
    name: 'EXAMPLE (Example Token)',
    score: 41,
    verdict: 'risky',
    coverage: 0.66,
    assessedAt: '2026-12-08T08:30:00.000Z',
    outcomeLabel: 'rug',
    findings: [
      {
        ruleId: 'thin_liquidity', evaluated: true, triggered: true, score: 6, severity: 'medium',
        test: 'liquidity 2941.35 < 5000', explanation: 'Thin.',
        evidence: [{ source: 'jupiter:/tokens/v2', field: 'liquidity', value: 2941.35, fetchedAt: '2026-12-08T08:30:00.000Z' }],
      },
      {
        ruleId: 'holder_concentration', evaluated: false, triggered: false, score: 0, severity: 'high',
        test: 'holder distribution not available from this data source', explanation: 'Not evaluated.',
        evidence: [],
      },
    ],
  }],
  briefs: [{ id: '1', createdAt: '2026-12-08T08:31:00.000Z', sentAt: '2026-12-08T08:31:20.000Z', status: 'sent', poolCount: 3, body: 'brief body' }],
  backtest: null,
  ...over,
});

test('a token name is escaped, because it is attacker-chosen text', () => {
  const html = renderPage(page({
    pools: [{ ...page().pools[0]!, name: '<img src=x onerror="alert(1)">' }],
  }));
  assert.ok(!html.includes('<img src=x'));
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
});

test('evidence values are escaped too', () => {
  const html = renderPage(page({
    pools: [{
      ...page().pools[0]!,
      findings: [{ ...page().pools[0]!.findings[0]!, evidence: [{ source: 's', field: '</script><b>', value: '<b>', fetchedAt: 'x' }] }],
    }],
  }));
  assert.ok(!html.includes('</script><b>'));
});

test('a rule that could not run is shown as not evaluated, never as a pass', () => {
  const html = renderPage(page());
  assert.match(html, /Supply concentrated in one wallet/);
  assert.match(html, /not evaluated — holder distribution not available/);
});

test('the backtest section says why it is empty rather than showing a zero', () => {
  const html = renderPage(page());
  assert.match(html, /still being collected/);
  assert.doesNotMatch(html, /precision/i);
});

test('a backtest table renders with its numbers right-aligned', () => {
  const html = renderPage(page({
    backtest: { note: 'n=1000', headers: ['rule', 'lift'], rows: [['serial_deployer', '1.27']] },
  }));
  assert.match(html, /<th>rule<\/th><th class="n">lift<\/th>/);
  assert.match(html, /<td>serial_deployer<\/td><td class="n">1\.27<\/td>/);
});

test('attribution is on the page', () => {
  const html = renderPage(page());
  assert.match(html, /Data provided by/);
  assert.match(html, /jup\.ag/);
});

test('the page carries no host address or credential', () => {
  const html = renderPage(page());
  assert.doesNotMatch(html, /\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b/);
  assert.doesNotMatch(html, /postgres:\/\//);
  assert.doesNotMatch(html, /BOT_TOKEN|API_KEY/i);
});

test('esc covers the five characters that matter', () => {
  assert.equal(esc(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
});

// --- formatting: a page is read by people, not by a JSON parser -------------

test('money is formatted, never a raw float', () => {
  assert.equal(formatValue('liquidity', 375.51294575161563), '$375.51');
  assert.equal(formatValue('reserveUsd', 102227.1), '$102,227.10');
});

test('a sub-cent price keeps enough digits to stay a number', () => {
  assert.equal(formatValue('usdPrice', 0.0000043219), '$0.00000432');
});

test('ratios go to one decimal and counts stay whole', () => {
  assert.equal(formatValue('topHolderPct', 12.3456), '12.3');
  assert.equal(formatValue('holderCount', 1234), '1,234');
});

test('trade stats read as a sentence, not as JSON', () => {
  assert.equal(formatValue('stats1h', { buys: 36, sells: 35, traders: 8 }), '36 buys / 35 sells / 8 distinct wallets');
});

test('an unreported trader count says so rather than showing zero', () => {
  assert.equal(formatValue('stats1h', { buys: 36, sells: 35, traders: null }), '36 buys / 35 sells / distinct wallets not reported');
});

test('a missing value says not reported', () => {
  assert.equal(formatValue('anything', null), 'not reported');
});

test('rule rows carry a human label with the test underneath', () => {
  const html = renderPage(page());
  assert.match(html, /Thin liquidity/);
  assert.match(html, /class="rule-test"/);
  // the raw id is no longer the visible row heading
  assert.doesNotMatch(html, /<td>thin_liquidity/);
});

test('the findings table is fixed-layout so it cannot push past the card', () => {
  const html = renderPage(page());
  assert.match(html, /\.findings \{ table-layout: fixed; width: 100%; \}/);
  assert.match(html, /overflow-wrap: anywhere/);
  assert.match(html, /class="findings"/);
});

test('no raw JSON braces leak into the rendered evidence', () => {
  const html = renderPage(page({
    pools: [{
      ...page().pools[0]!,
      findings: [{
        ...page().pools[0]!.findings[0]!,
        evidence: [{ source: 'jupiter:/tokens/v2', field: 'stats1h', value: { buys: 36, sells: 35, traders: 8 }, fetchedAt: 'x' }],
      }],
    }],
  }));
  assert.match(html, /36 buys \/ 35 sells \/ 8 distinct wallets/);
  assert.doesNotMatch(html, /&quot;buys&quot;/);
});

test('the legacy stored shape is rendered for what it was, not as missing', () => {
  // Rows written before 8 Dec parked Jupiter's single distinct-wallet count in
  // `buyers` with a hard zero in `sellers`. The page must not relabel those as
  // sellers, nor claim the count was never reported.
  assert.equal(
    formatValue('stats1h', { buys: 47, sells: 13, buyers: 8, sellers: 0 }),
    '47 buys / 13 sells / 8 distinct wallets',
  );
});

test('a legacy row whose trader count really was absent says so', () => {
  assert.equal(
    formatValue('stats1h', { buys: 47, sells: 13, buyers: 0, sellers: 0 }),
    '47 buys / 13 sells / distinct wallets not reported',
  );
});

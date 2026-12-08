/**
 * Server-rendered HTML for the public read-only view.
 *
 * It borrows the portfolio's design system by absolute URL rather than
 * copying the tokens, so the page cannot drift from the other demo pages.
 * Nothing here reaches the database or the network: it takes plain data and
 * returns a string, which is what makes it testable.
 */

import { describeValue } from '../format.ts';

export interface Finding {
  ruleId: string;
  evaluated: boolean;
  triggered: boolean;
  score: number;
  severity: string;
  test: string;
  explanation: string;
  evidence: { source: string; field: string; value: unknown; fetchedAt: string }[];
}

export interface ScoredPool {
  poolAddress: string;
  name: string;
  score: number;
  verdict: string;
  coverage: number;
  assessedAt: string;
  outcomeLabel: string | null;
  findings: Finding[];
}

export interface Brief {
  id: string;
  createdAt: string;
  sentAt: string | null;
  status: string;
  poolCount: number;
  body: string;
}

export interface PageData {
  generatedAt: string;
  attribution: string;
  pools: ScoredPool[];
  briefs: Brief[];
  /** filled once the backtest has a sample worth showing; null until then */
  backtest: { note: string; headers: string[]; rows: string[][] } | null;
}

const SYSTEM_CSS = 'https://hadivarp.github.io/assets/system.css';

/**
 * Every value on this page came from a third-party API or an on-chain field,
 * so all of it is escaped. A token name is attacker-chosen text.
 */
export function esc(v: unknown): string {
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortAddress(a: string): string {
  return a.length <= 12 ? a : `${a.slice(0, 4)}…${a.slice(-4)}`;
}

/**
 * Human names for the rules. The page is read by people deciding whether to
 * trust the score, so the row says what was checked; the machine-readable
 * rule id and the test that decided it sit underneath in mono.
 */
const RULE_LABELS: Record<string, string> = {
  thin_liquidity: 'Thin liquidity',
  few_holders: 'Few holders',
  holder_concentration: 'Supply concentrated in one wallet',
  dev_holdings: 'Deployer holds a large share',
  serial_deployer: 'Serial deployer',
  abnormal_early_trades: 'Abnormal early trades',
  mint_authority_live: 'Mint authority still live',
  freeze_authority_live: 'Freeze authority still live',
  risky_token_extension: 'Risky token extension',
};

function ruleLabel(id: string): string {
  const known = RULE_LABELS[id];
  if (known !== undefined) return known;
  const words = id.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function ago(iso: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function verdictChip(verdict: string): string {
  // The palette carries one green and one red; everything else stays ink, so
  // the page never looks like a dashboard of alarms.
  const colour = verdict === 'avoid' || verdict === 'risky' ? 'var(--negative)' : 'var(--muted)';
  return `<span style="color:${colour};font-variant-numeric:tabular-nums">${esc(verdict)}</span>`;
}

export { describeValue as formatValue } from '../format.ts';

function evidenceList(f: Finding): string {
  if (f.evidence.length === 0) return '';
  const items = f.evidence
    .map((e) => `<li><span class="mono">${esc(e.field)}</span> = ${esc(describeValue(e.field, e.value))} <span class="quiet">${esc(e.source)}</span></li>`)
    .join('');
  return `<ul class="ev">${items}</ul>`;
}

function findingRow(f: Finding): string {
  // Two columns, not three. The old three-column row squeezed the rule name
  // to nothing and pushed the score outside the card at narrow widths.
  if (!f.evaluated) {
    return `<tr>
      <td><span class="quiet">${esc(ruleLabel(f.ruleId))}</span>
        <span class="rule-test quiet">not evaluated — ${esc(f.test)}</span></td>
      <td class="n quiet">—</td>
    </tr>`;
  }
  return `<tr>
      <td>${esc(ruleLabel(f.ruleId))}
        <span class="rule-test">${esc(f.test)}</span>
        ${f.triggered ? evidenceList(f) : ''}</td>
      <td class="n">${f.triggered ? `+${esc(f.score)}` : '<span class="quiet">—</span>'}</td>
    </tr>`;
}

function poolCard(p: ScoredPool, now: Date): string {
  const outcome = p.outcomeLabel === null || p.outcomeLabel === 'pending'
    ? ''
    : ` <span class="quiet">· outcome ${esc(p.outcomeLabel)}</span>`;
  return `<article class="card" style="margin-bottom:var(--gap)">
    <h3 style="margin-bottom:6px">${esc(p.name)}</h3>
    <p class="note" style="margin-bottom:14px">
      <code>${esc(shortAddress(p.poolAddress))}</code> ·
      score <strong style="font-variant-numeric:tabular-nums">${esc(p.score)}</strong> ·
      ${verdictChip(p.verdict)} ·
      ${esc(Math.round(p.coverage * 100))}% of rules ran ·
      ${esc(ago(p.assessedAt, now))}${outcome}
    </p>
    <table class="findings">
      <thead><tr><th>what was checked</th><th class="n">score</th></tr></thead>
      <tbody>${p.findings.map(findingRow).join('')}</tbody>
    </table>
  </article>`;
}

function briefCard(b: Brief, now: Date): string {
  const state = b.status === 'sent' && b.sentAt !== null ? `sent ${ago(b.sentAt, now)}` : esc(b.status);
  return `<article class="card" style="margin-bottom:var(--gap)">
    <p class="note" style="margin-bottom:10px">${esc(b.poolCount)} pools · ${state} · ${esc(ago(b.createdAt, now))}</p>
    <pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:var(--mono);font-size:var(--step-small);line-height:1.5">${esc(b.body)}</pre>
  </article>`;
}

function backtestSection(data: PageData): string {
  if (data.backtest === null) {
    return `<section class="section"><div class="wrap"><div class="col col--set">
      <h2>Backtest</h2>
      <p class="quiet">Outcome labels are still being collected. The measured hit rates appear here once
      enough pools have reached their 24-hour checkpoint; publishing a rate before then would be a number
      with nothing behind it.</p>
    </div></div></section>`;
  }
  // Every column after the first is a number, and numbers right-align on
  // tabular figures so the eye can compare them down the column.
  const head = data.backtest.headers
    .map((h, i) => `<th${i === 0 ? '' : ' class="n"'}>${esc(h)}</th>`)
    .join('');
  const rows = data.backtest.rows
    .map((r) => `<tr>${r.map((c, i) => `<td${i === 0 ? '' : ' class="n"'}>${esc(c)}</td>`).join('')}</tr>`)
    .join('');
  return `<section class="section"><div class="wrap"><div class="col col--set">
    <h2>Backtest</h2>
    <p class="note">${esc(data.backtest.note)}</p>
    <div style="overflow-x:auto"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>
  </div></div></section>`;
}

export function renderPage(data: PageData): string {
  const now = new Date(data.generatedAt);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Pool Scout — live risk screen</title>
<link href="https://api.fontshare.com/v2/css?f[]=switzer@400,500&display=swap" rel="stylesheet">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${SYSTEM_CSS}">
<style>
  /* Page-specific only; every colour and size comes from the system tokens.
     table-layout:fixed plus overflow-wrap is what keeps a long base58 string
     or a long test sentence inside the card instead of pushing the score
     column out past its edge. */
  .card { overflow: hidden; }
  .findings { table-layout: fixed; width: 100%; }
  .findings th.n, .findings td.n { width: 5rem; }
  .findings td, .findings th { overflow-wrap: anywhere; }
  .findings td { padding-top: 14px; padding-bottom: 14px; }
  .rule-test {
    display: block; margin-top: 5px;
    font-family: var(--mono); font-size: var(--step-small);
    color: var(--muted); line-height: 1.45; overflow-wrap: anywhere;
  }
  .ev {
    margin: 9px 0 0; padding-left: 17px;
    font-size: var(--step-small); color: var(--muted);
    line-height: 1.5; overflow-wrap: anywhere;
  }
  .ev li { margin-bottom: 3px; }
  .mono { font-family: var(--mono); }
  @media (max-width: 520px) {
    .findings th.n, .findings td.n { width: 3.5rem; }
  }
</style>
</head>
<body>
<div class="demo-return"><div class="demo-return-in">
  <span>Pool Scout — a read-only view of the last scans</span>
  <span class="who"><a href="https://hadivarp.github.io">hadivarp.github.io</a></span>
</div></div>

<header class="demo-head">
  <h1>Every score on this page cites the field that produced it.</h1>
  <p>Pool Scout screens newly created Solana liquidity pools against a fixed rule set and briefs the
  result. A rule that could not run is shown as not evaluated, never as a pass.</p>
  <p class="note">Generated ${esc(data.generatedAt)} · ${esc(data.attribution)}</p>
</header>

<section class="section"><div class="wrap"><div class="col col--set">
  <h2>Latest scored pools</h2>
  ${data.pools.length === 0 ? '<p class="quiet">No assessments stored yet.</p>' : data.pools.map((p) => poolCard(p, now)).join('')}
</div></div></section>

<section class="section"><div class="wrap"><div class="col col--set">
  <h2>Latest briefs</h2>
  ${data.briefs.length === 0 ? '<p class="quiet">No briefs yet.</p>' : data.briefs.map((b) => briefCard(b, now)).join('')}
</div></div></section>

${backtestSection(data)}

<footer class="close"><div class="wrap"><div class="col col--set">
  <p class="note">${esc(data.attribution)}<br>
  Data provided by <a class="link" href="https://www.coingecko.com">CoinGecko</a>.</p>
</div></div></footer>
</body>
</html>`;
}

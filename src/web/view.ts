/**
 * Server-rendered HTML for the public read-only view.
 *
 * It borrows the portfolio's design system by absolute URL rather than
 * copying the tokens, so the page cannot drift from the other demo pages.
 * Nothing here reaches the database or the network: it takes plain data and
 * returns a string, which is what makes it testable.
 */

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

function evidenceList(f: Finding): string {
  if (f.evidence.length === 0) return '';
  const items = f.evidence
    .map((e) => `<li><code>${esc(e.field)}</code> = <code>${esc(JSON.stringify(e.value))}</code> <span class="quiet">${esc(e.source)}</span></li>`)
    .join('');
  return `<ul style="margin:8px 0 0;padding-left:18px;font-size:var(--step-small)">${items}</ul>`;
}

function findingRow(f: Finding): string {
  if (!f.evaluated) {
    return `<tr><td class="quiet">${esc(f.ruleId)}</td><td class="quiet" colspan="2">not evaluated — ${esc(f.test)}</td></tr>`;
  }
  const mark = f.triggered ? `+${f.score}` : '—';
  return `<tr>
      <td>${esc(f.ruleId)}</td>
      <td><code>${esc(f.test)}</code>${f.triggered ? evidenceList(f) : ''}</td>
      <td class="n">${esc(mark)}</td>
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
    <table>
      <thead><tr><th>rule</th><th>what decided it</th><th class="n">score</th></tr></thead>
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

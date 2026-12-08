import type { Assessment } from '../rules/engine.ts';
import { describeValue } from '../format.ts';

const MARK: Record<string, string> = { clear: '🟢', watch: '🟡', risky: '🟠', avoid: '🔴' };

/** The brief is read on a phone, so an object is spelled out, never dumped as JSON. */
function renderValue(field: string, v: unknown): string {
  return describeValue(field, v);
}

function esc(s: string): string {
  return s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c] ?? c);
}

/** One pool, with the reason for every point of its score. */
export function formatAssessment(a: Assessment): string {
  const lines = [`${MARK[a.verdict] ?? '⚪'} <b>${esc(a.name)}</b> — ${a.verdict.toUpperCase()} (${a.score}/100)`];
  lines.push(`<code>${esc(a.poolAddress)}</code>`);
  const fired = a.findings.filter((f) => f.triggered);
  if (fired.length === 0) {
    lines.push('No rule triggered.');
  } else {
    for (const f of fired) {
      lines.push(`• <b>${esc(f.title)}</b> (+${f.score}) — ${esc(f.explanation)}`);
      for (const e of f.evidence.slice(0, 2)) {
        lines.push(`   ↳ <code>${esc(e.field)}</code> = <code>${esc(renderValue(e.field, e.value))}</code> · ${esc(e.source)}`);
      }
    }
  }
  if (a.skipped.length > 0) {
    lines.push(`<i>Not evaluated (${Math.round(a.coverage * 100)}% rule coverage): ${a.skipped.join(', ')}</i>`);
  }
  return lines.join('\n');
}

export function formatBrief(assessments: Assessment[], windowLabel: string, attribution: string): string {
  const head = `<b>Pool Scout — ${esc(windowLabel)}</b>\n${assessments.length} new Solana pools screened.\n`;
  const body = assessments.map(formatAssessment).join('\n\n');
  const foot = `\n\n<i>${esc(attribution)}. Authority flags read from Solana RPC. Not financial advice.</i>`;
  return head + '\n' + body + foot;
}

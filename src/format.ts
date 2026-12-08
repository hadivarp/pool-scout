/**
 * One place that decides how a number is written down.
 *
 * Shared by the rules (which bake their numbers into the stored `test` string
 * and explanation), the Telegram brief and the published page, so the same
 * value does not read three different ways — and so a raw float like
 * 52.48796649301755 cannot reach a human from any of them.
 */

/** Money, with thousands separators. Sub-cent prices keep enough digits to stay distinct. */
export function usd(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const digits = Math.abs(n) > 0 && Math.abs(n) < 0.01 ? 8 : 2;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** A plain quantity: whole numbers stay whole, everything else gets one decimal. */
export function num(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return n.toLocaleString('en-US');
  return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** A percentage, always one decimal so a column of them lines up. */
export function pct(n: number): string {
  return `${num(Number(n.toFixed(1)))}%`;
}

const MONEY_FIELD = /liquidity|reserve|volume|usd|price|fdv|mcap/i;

/**
 * An evidence value, written for a reader rather than for a parser. Takes the
 * field name because the same number means different things under different
 * keys: `liquidity` is money, `holderCount` is not.
 */
export function describeValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return 'not reported';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return MONEY_FIELD.test(field) ? usd(value) : num(value);
  if (Array.isArray(value)) return value.length === 0 ? 'none' : value.map((v) => describeValue(field, v)).join(', ');
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    // The trade-count shape is the one readers meet most often, so it reads as
    // a sentence. `traders` is the current field; `buyers` is the shape stored
    // before 8 Dec, where Jupiter's single distinct-wallet count was parked in
    // `buyers` with a hard zero in `sellers`. Old rows are rendered for what
    // they actually are rather than being relabelled or shown as missing.
    if ('buys' in o || 'sells' in o) {
      const parts = [`${num(Number(o.buys ?? 0))} buys`, `${num(Number(o.sells ?? 0))} sells`];
      const current = o.traders;
      const legacy = 'traders' in o ? undefined : o.buyers;
      const traders = current ?? legacy;
      const usable = typeof traders === 'number' && traders > 0;
      parts.push(usable ? `${num(traders)} distinct wallets` : 'distinct wallets not reported');
      return parts.join(' / ');
    }
    return Object.entries(o).map(([k, v]) => `${k} ${describeValue(k, v)}`).join(', ');
  }
  return String(value);
}

import type { HolderFacts, MintFacts } from '../rules/types.ts';

interface ParsedMintInfo {
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  supply?: string;
  decimals?: number;
  extensions?: { extension: string; state?: unknown }[];
}

/** Accounts owned by this program are ordinary wallets; anything else is program-controlled. */
export const SYSTEM_PROGRAM = '11111111111111111111111111111111';

/** Raised when the endpoint refuses the method rather than failing to answer it. */
export class RpcMethodUnavailable extends Error {}

interface LargestAccount { address: string; amount: string }

/**
 * Mint authority and freeze authority come straight from the Solana mint
 * account rather than from any aggregator, so the finding cites chain state.
 *
 * Calls are serialised behind a minimum interval. The public endpoint allows
 * bursts but answers 429 for a while afterwards, and a scan that trips the
 * limit loses the authority rules — which are the two the whole screen leans
 * on — so pacing is cheaper than retrying.
 */
export class SolanaRpc {
  readonly url: string;
  /** indexed methods (getTokenLargestAccounts) are gated separately by every provider */
  readonly indexedUrl: string;
  private readonly minIntervalMs: number;
  private chain: Promise<unknown> = Promise.resolve();
  private lastCallAt = 0;

  constructor(url: string, opts: { indexedUrl?: string; maxRps?: number } = {}) {
    this.url = url;
    this.indexedUrl = opts.indexedUrl ?? url;
    this.minIntervalMs = Math.ceil(1000 / Math.max(1, opts.maxRps ?? 8));
  }

  /** Every call goes through here, so the whole instance shares one pace. */
  private async call<T>(url: string, method: string, params: unknown[]): Promise<T> {
    const run = async (): Promise<T> => {
      const wait = this.lastCallAt + this.minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastCallAt = Date.now();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (res.status === 429) throw new RpcMethodUnavailable(`Solana RPC rate-limited ${method}`);
      if (!res.ok) throw new Error(`Solana RPC ${res.status} ${res.statusText} for ${method}`);
      const json = (await res.json()) as { result?: T; error?: { code: number; message: string } };
      if (json.error) {
        // -32602 and 429-in-the-body are how the keyless endpoints say "this
        // method needs a paid plan". That is a configuration fact, not a
        // transient failure, so it is typed separately and never retried.
        throw new RpcMethodUnavailable(`Solana RPC ${method}: ${json.error.message}`);
      }
      return json.result as T;
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  async mintFacts(mint: string): Promise<MintFacts | null> {
    const result = await this.call<{ value?: { owner?: string; data?: { parsed?: { info?: ParsedMintInfo } } } }>(
      this.url, 'getAccountInfo', [mint, { encoding: 'jsonParsed' }],
    );
    const fetchedAt = new Date().toISOString();
    const value = result?.value;
    const info = value?.data?.parsed?.info;
    if (!value || !info) return null;
    return {
      mint,
      ownerProgram: value.owner ?? '',
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      supply: info.supply ?? '0',
      decimals: info.decimals ?? 0,
      extensions: (info.extensions ?? []).map((e) => e.extension),
      extensionState: Object.fromEntries((info.extensions ?? []).map((e) => [e.extension, e.state ?? null])),
      fetchedAt,
      rawSource: 'solana-rpc:getAccountInfo',
    };
  }

  /**
   * Top-holder share, computed from chain rather than taken from an aggregator.
   *
   * The pool's own vault is always the largest account on a fresh launch, so
   * counting it would fire this rule on essentially every pool and tell us
   * nothing — the exact failure the day-1 report found in the thresholds. Each
   * top account's owner is therefore resolved, and an owner that is not itself
   * owned by the System Program is program-controlled (a vault, a bonding
   * curve, an escrow) and excluded from the wallet share. What was excluded is
   * reported rather than dropped silently, because "90% sits in the curve" and
   * "90% sits in one wallet" are opposite findings.
   */
  async holderFacts(mint: string, supply: string): Promise<HolderFacts | null> {
    const total = Number(supply);
    if (!Number.isFinite(total) || total <= 0) return null;

    const largest = await this.call<{ value?: LargestAccount[] }>(
      this.indexedUrl, 'getTokenLargestAccounts', [mint],
    );
    const fetchedAt = new Date().toISOString();
    const accounts = (largest?.value ?? []).filter((a) => Number(a.amount) > 0);
    if (accounts.length === 0) return null;

    const tokenAccounts = await this.call<{ value?: ({ data?: { parsed?: { info?: { owner?: string } } } } | null)[] }>(
      this.url, 'getMultipleAccounts', [accounts.map((a) => a.address), { encoding: 'jsonParsed' }],
    );
    const owners = (tokenAccounts?.value ?? []).map((v) => v?.data?.parsed?.info?.owner ?? null);

    const uniqueOwners = [...new Set(owners.filter((o): o is string => o !== null))];
    const ownerAccounts = uniqueOwners.length === 0 ? { value: [] } : await this.call<{ value?: ({ owner?: string } | null)[] }>(
      this.url, 'getMultipleAccounts', [uniqueOwners, { encoding: 'base64' }],
    );
    const ownerProgram = new Map<string, string | null>();
    uniqueOwners.forEach((o, i) => ownerProgram.set(o, (ownerAccounts?.value ?? [])[i]?.owner ?? null));

    let programOwned = 0;
    const walletAmounts: number[] = [];
    accounts.forEach((a, i) => {
      const amount = Number(a.amount);
      const owner = owners[i] ?? null;
      // An owner the RPC does not return has never been seen on chain, which
      // for a token-account authority means a PDA that holds no lamports of
      // its own. Treated as program-controlled, not as a wallet.
      const isWallet = owner !== null && ownerProgram.get(owner) === SYSTEM_PROGRAM;
      if (isWallet) walletAmounts.push(amount);
      else programOwned += amount;
    });

    walletAmounts.sort((a, b) => b - a);
    const pct = (n: number): number => Math.round((n / total) * 1000) / 10;
    return {
      mint,
      topHolderPct: walletAmounts.length > 0 ? pct(walletAmounts[0] ?? 0) : 0,
      top10Pct: walletAmounts.length > 0 ? pct(walletAmounts.slice(0, 10).reduce((s, n) => s + n, 0)) : 0,
      programOwnedPct: pct(programOwned),
      holderCount: null,
      fetchedAt,
      rawSource: 'solana-rpc:getTokenLargestAccounts',
    };
  }
}

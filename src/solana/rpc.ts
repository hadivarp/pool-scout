import type { MintFacts } from '../rules/types.ts';

interface ParsedMintInfo {
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  supply?: string;
  decimals?: number;
  extensions?: { extension: string; state?: unknown }[];
}

/**
 * Mint authority and freeze authority come straight from the Solana mint
 * account rather than from any aggregator, so the finding cites chain state.
 */
export class SolanaRpc {
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }

  async mintFacts(mint: string): Promise<MintFacts | null> {
    const body = { jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [mint, { encoding: 'jsonParsed' }] };
    const res = await fetch(this.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const fetchedAt = new Date().toISOString();
    if (!res.ok) throw new Error(`Solana RPC ${res.status} ${res.statusText} for ${mint}`);
    const json = (await res.json()) as { result?: { value?: { owner?: string; data?: { parsed?: { info?: ParsedMintInfo } } } } };
    const value = json.result?.value;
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
}

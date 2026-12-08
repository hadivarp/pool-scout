export type CoingeckoTier = 'public' | 'demo' | 'pro';
export type ProviderId = 'jupiter' | 'coingecko';

export interface Config {
  /** which pool-data source to screen from; jupiter needs no credential */
  provider: ProviderId;
  coingecko: { tier: CoingeckoTier; apiKey: string | undefined; baseUrl: string; headerName: string | undefined };
  solanaRpcUrl: string;
  /** endpoint for indexed methods (getTokenLargestAccounts); every provider gates these separately */
  solanaIndexedRpcUrl: string;
  solanaMaxRps: number;
  /** how long a per-mint holder reading stays usable before it is re-fetched */
  holderCacheMinutes: number;
  databaseUrl: string;
  telegram: { botToken: string | undefined; chatId: string | undefined };
  scan: { intervalSeconds: number; maxPoolsPerScan: number; briefCronUtc: string; retentionDays: number };
  /** the read-only public view; loopback by default so exposing it is deliberate */
  web: { host: string; port: number };
}

/**
 * The tier switch exists so the scout runs end to end before the hackathon
 * Analyst key arrives. "public" needs no credential at all; "pro" swaps the
 * host and the auth header without touching any call site.
 */
function resolveTier(tier: CoingeckoTier): Pick<Config['coingecko'], 'baseUrl' | 'headerName'> {
  switch (tier) {
    case 'public':
      return { baseUrl: 'https://api.geckoterminal.com/api/v2', headerName: undefined };
    case 'demo':
      return { baseUrl: 'https://api.coingecko.com/api/v3/onchain', headerName: 'x-cg-demo-api-key' };
    case 'pro':
      return { baseUrl: 'https://pro-api.coingecko.com/api/v3/onchain', headerName: 'x-cg-pro-api-key' };
  }
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n)) throw new Error(`${name} must be an integer, got ${JSON.stringify(raw)}`);
  return n;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const provider = (env.POOL_PROVIDER ?? 'jupiter') as ProviderId;
  if (!['jupiter', 'coingecko'].includes(provider)) {
    throw new Error(`POOL_PROVIDER must be jupiter|coingecko, got ${JSON.stringify(provider)}`);
  }
  const tier = (env.COINGECKO_TIER ?? 'public') as CoingeckoTier;
  if (!['public', 'demo', 'pro'].includes(tier)) {
    throw new Error(`COINGECKO_TIER must be public|demo|pro, got ${JSON.stringify(tier)}`);
  }
  if (provider === 'coingecko' && tier !== 'public' && !env.COINGECKO_API_KEY) {
    throw new Error(`COINGECKO_TIER=${tier} requires COINGECKO_API_KEY`);
  }
  return {
    provider,
    coingecko: { tier, apiKey: env.COINGECKO_API_KEY, ...resolveTier(tier) },
    solanaRpcUrl: env.SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com',
    solanaIndexedRpcUrl: env.SOLANA_INDEXED_RPC_URL ?? env.SOLANA_RPC_URL ?? 'https://api.mainnet-beta.solana.com',
    solanaMaxRps: int('SOLANA_MAX_RPS', 8),
    holderCacheMinutes: int('HOLDER_CACHE_MINUTES', 360),
    databaseUrl: env.DATABASE_URL ?? '',
    telegram: { botToken: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID },
    scan: {
      intervalSeconds: int('SCAN_INTERVAL_SECONDS', 300),
      maxPoolsPerScan: int('MAX_POOLS_PER_SCAN', 20),
      briefCronUtc: env.BRIEF_CRON_UTC ?? '08:00',
      retentionDays: int('RETENTION_DAYS', 14),
    },
    web: { host: env.WEB_HOST ?? '127.0.0.1', port: int('WEB_PORT', 8080) },
  };
}

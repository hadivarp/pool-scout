# Pool Scout

A rule-based risk scout for newly created Solana liquidity pools. It screens
every new pool against a fixed set of rules and posts a short brief to Telegram
explaining, for each flag, **the exact API field and value that triggered it**.

The design rule is that the scout never asserts a number it cannot cite. A rule
with missing input reports itself as *not evaluated* rather than as a pass.

```
🔴 USAR / SOL — AVOID (72/100)
34royLjJnZLCLD6b5abcTViW8TodM1nPZ1tseByeXn7n
• Mint authority still active (+35) — Mint authority is still held by 9xkt…, which can mint new supply at any time.
   ↳ result.value.data.parsed.info.mintAuthority = 9xkt… · solana-rpc:getAccountInfo
• Pool reserve below floor (+17) — Pool holds only $1,060 of reserve, below the $5,000 floor…
   ↳ attributes.reserve_in_usd = 1060.1519 · coingecko:/networks/solana/new_pools
Not evaluated (no data): holder_concentration
```

## Rules

| Rule | Weight | Fires when | Source of truth |
|---|---|---|---|
| `mint_authority_live` | 35 | `mintAuthority !== null` | Solana RPC `getAccountInfo` |
| `freeze_authority_live` | 25 | `freezeAuthority !== null` | Solana RPC `getAccountInfo` |
| `thin_liquidity` | 20 | `reserve_in_usd < $5,000`, scaled by depth | CoinGecko onchain |
| `holder_concentration` | 20 | top wallet > 25% of supply | CoinGecko onchain token info |
| `abnormal_early_trades` | 20 | trades-per-wallet > 3.0, or first-hour volume > 2× reserve | CoinGecko onchain |

Score is the capped sum of triggered rules. Bands: `clear` 0–14, `watch` 15–34,
`risky` 35–59, `avoid` 60+.

## Setup

```bash
npm install
cp .env.example .env     # fill in Postgres + Telegram; CoinGecko key optional
npm run migrate          # creates tables
npm test                 # 8 unit tests, no network
npm run scan             # one screening pass, prints to stdout
npm run dev              # screen + send the Telegram brief
```

Runs with no CoinGecko credential at all (`COINGECKO_TIER=public`). Set
`COINGECKO_TIER=pro` and `COINGECKO_API_KEY` to switch host and auth header in
one place; no call site changes.

## How CoinGecko API is used

CoinGecko's onchain endpoints are the discovery and market layer:

- `/networks/solana/new_pools` — the pool feed the scout screens, and the source
  of `reserve_in_usd`, `volume_usd`, `transactions` and `pool_created_at`. Three
  of the five rules read their inputs from this response.
- `/networks/solana/tokens/{mint}/info` — holder distribution for the
  concentration rule.

Every value is carried into the finding as `Evidence { source, field, value,
fetchedAt }` so a brief can be re-explained months later from stored rows.

## How Solana is used

The two highest-weighted rules read Solana chain state directly, not an
aggregator's summary of it: `getAccountInfo` on the pool's base mint, parsed for
`mintAuthority`, `freezeAuthority`, `supply`, `decimals` and the Token-2022
extension list. A revoked authority is a verifiable on-chain fact, so the scout
cites the chain for it.

## Attribution

Data provided by CoinGecko — <https://www.coingecko.com>

Shown on every Telegram brief, per CoinGecko's attribution guide.

## Not financial advice

A score is a summary of mechanical checks, not a judgement about a project or
anyone's intent. Thresholds are in the table above; change them to suit.

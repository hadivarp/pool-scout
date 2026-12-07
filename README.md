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
| `mint_authority_live` | 30 | `mintAuthority !== null` | Solana RPC `getAccountInfo` |
| `freeze_authority_live` | 20 | `freezeAuthority !== null` | Solana RPC `getAccountInfo` |
| `risky_token_extension` | 30 | Token-2022 `permanentDelegate`, `transferHook`, `transferFeeConfig`, `defaultAccountState`, `nonTransferable`, `confidentialTransferMint` | Solana RPC `getAccountInfo` |
| `thin_liquidity` | 15 | pool reserve < $5,000, scaled by depth | provider |
| `holder_concentration` | 15 | top wallet > 25% of supply | provider (CoinGecko only) |
| `few_holders` | 10 | fewer than 25 distinct holders | provider |
| `dev_holdings` | 15 | deployer holds > 10% of supply | provider |
| `serial_deployer` | 15 | deployer has ≥ 10 prior mints, log-scaled to 100 | provider |
| `abnormal_early_trades` | 15 | trades-per-wallet > 3.0, or first-hour volume > 2× reserve | provider |

Weights sum above 100 on purpose; the engine caps the total, so a pool does not
need every rule to fire to reach the top band. Bands: `clear` 0–14, `watch`
15–34, `risky` 35–59, `avoid` 60+.

Each assessment also carries **coverage**, the fraction of rules that actually
ran. A score of 0 over two rules is not the same result as a score of 0 over
nine, and the brief says which it is.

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

## Outcome tracking

Scoring a pool is only half of it; the other half is finding out whether the
score was right. Every pool gets a baseline reading when it is first seen, then
re-checks at +1h, +6h and +24h recording liquidity, price and holder count.

From those readings each pool is labelled:

| Label | Meaning |
|---|---|
| `rug` | liquidity or price fell more than 90% from the baseline within 24h |
| `gone` | the data source stopped returning the token |
| `survived` | reached 24h without either |
| `pending` | not yet settled |

`gone` is deliberately kept apart from `rug`. A token that disappears has
almost certainly failed, but "it can no longer be seen" is a weaker claim than
"its liquidity was watched falling 90%", and merging the two would inflate the
rug rate. Analysis can combine them; the labeller does not make that choice.

Nothing in the labelling path can see a score, so no rule grades its own work.
`docs/BACKTEST.md` fixes the measurement method — precision and recall per
rule, weights set from measured lift rather than firing rate — before the
numbers exist.

## Not financial advice

A score is a summary of mechanical checks, not a judgement about a project or
anyone's intent. Thresholds are in the table above; change them to suit.

## Shipping

`scripts/ship.sh "subject"` is the only way changes leave this machine. It is a
gate, not a report: it refuses to push if a credential pattern appears anywhere
in the tree or in any commit, if a host address appears in shipped code, if an
attribution trailer or tool name is in a message or a file, if any commit has an
unexpected author, or if the typecheck or tests fail.

`scripts/ship.sh --audit-only` runs the checks and stops.

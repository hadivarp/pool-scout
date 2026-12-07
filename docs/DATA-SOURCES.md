# Data sources and their terms

Checked 7 Dec 2026. The scout runs on either path; `POOL_PROVIDER` picks one.

## Default: `jupiter` (no credential)

| Endpoint | Used for | Terms as checked |
|---|---|---|
| `lite-api.jup.ag/tokens/v2/recent` | new-mint discovery | Keyless tier — Jupiter's rate-limit docs describe a keyless tier needing no API key; the Free *keyed* tier is 1 req/s, 60/min. We stay far inside that with one discovery call per scan. |
| `lite-api.jup.ag/tokens/v2/search?query=a,b,c` | liquidity, holder count, deployer history | Same tier. Batched: **one** call enriches the whole scan. |

Jupiter's rate-limit documentation does not state attribution or commercial-use
terms. We attribute anyway, on every brief.

## Optional: `coingecko`

Used only when `POOL_PROVIDER=coingecko`. Attribution is **required** by
CoinGecko's attribution guide and is rendered on every brief.

## Always: Solana RPC

`getAccountInfo` on the base mint, parsed for `mintAuthority`,
`freezeAuthority`, `supply`, `decimals` and Token-2022 extensions. This is the
source of truth for the two heaviest rules under **both** providers.

Jupiter reports its own `audit.mintAuthorityDisabled` flag. We deliberately do
not score from it — an authority claim should be read from the chain, not from
a summary of it. The flag is useful as a cross-check and nothing more.

## What we could not verify

`dexscreener.com/terms` returned **HTTP 403** to an automated fetch, so the full
Terms of Service was not read. Their API reference documents the endpoints and a
60 req/min limit, and states no key requirement, but absence of a restriction in
a reference page is not the same as permission in the terms. **DEX Screener is
therefore not wired into the default path.** Read the terms in a browser before
enabling it; the provider interface makes it a drop-in if you do.

# Plan to 15 Dec 2026, 23:59 UTC

Submission package complete by **14 Dec**, leaving 15 Dec as pure buffer.
Track: Long Tail — AI Agents. Winners announced 22 Dec.

| Day | Goal | Done when |
|---|---|---|
| **Sun 7** (today) | Rules engine + live scan | ✅ 5 rules, 8 tests passing, live scan against real pools verified |
| | Postgres + Telegram wired | `npm run migrate` clean; first real brief lands in Telegram |
| **Mon 8** | Persistence + scheduler, deployed | systemd timer on the server scanning every 5 min, 24h of data accumulating |
| **Tue 9** | Holder rule on real data; Token-2022 extension rule (transfer fee, permanent delegate) | `holder_concentration` no longer reports "not evaluated" |
| **Wed 10** | **Backtest pass** — label 8–9 Dec pools by what actually happened, tune thresholds, record precision | A table in `docs/EVALUATION.md` with real hit rates |
| **Thu 11** | Live link: read-only web view of the last 24h of briefs, with attribution + logo | Public URL a judge can open |
| **Fri 12** | **Analyst key deadline 23:59 UTC.** Verify key, `COINGECKO_TIER=pro`, re-run. Feature freeze | Pro tier scan succeeds; no new features after today |
| **Sat 13** | README final, 2–4 screenshots, fresh-clone run-through, secret scan | A clean clone runs from the README alone |
| **Sun 14** | Record ≤3-min demo video, upload, **submit on Earn** | Submission confirmed |
| **Mon 15** | Buffer only — fix breakage, nothing new | Deadline 23:59 UTC |

## Why day 10 matters most

225 submissions were already on this track when we started. Most hackathon
entries demo a happy path. The thing almost nobody does, and the thing this
track explicitly asks for — *"does it act reliably on its own, and are its
answers grounded in data?"* — is showing measured behaviour on real data over
days. The backtest is the differentiator; protect that day.

## Fixed external dates

- **12 Dec 23:59 UTC** — CoinGecko Analyst access form closes
- **15 Dec 23:59 UTC** — submission closes
- **22 Dec** — winners announced
- **31 Dec** — complimentary Analyst key expires

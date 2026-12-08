[![make.fun](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=makefun-pumpfun-free6h)
[![Rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/tanakatsu33/makefun-pumpfun-free6h/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/leaderboard)
[![Reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/tanakatsu33/makefun-pumpfun-free6h/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/leaderboard)

# Graduation Flow / Confirmed Momentum

Deterministic paper-trading entry for the six-hour pump.fun replay. No real transactions, external services, secrets, installation or build step.

## Run

Node 22.18+ runs `node main.ts`; test with `node --test strategy.test.ts`.
The vendored kit SDK handles hello, batch, fills, pending orders and wire validation.

## Strategy

Three trailing, disjoint 50-slot windows must each show at least 1 SOL net buying, at least 12 distinct buying wallets across the windows, no wallet above 20% of gross buying, strictly rising window price highs, and latest gross buying at least 90% of the previous window.

Graduation scout: 0.025 SOL at 20–57 SOL reserves with estimated graduation within 1500 slots. Accelerating main leg: target 0.20 SOL at 57–83 SOL reserves, graduation under 750 slots and latest net flow more than 15% above prior. Projection assumes a reference graduation reserve of 85 SOL, not guaranteed by the protocol. Other confirmed candidates use 0.04 SOL momentum scalps only with latest net buying >=2 SOL, >=25% net acceleration, >=10% gross acceleration, net/gross buying >=70%, a buy within 10 slots, and current event price >=2% above the prior window high and within 1% of the latest window high. A 600-slot per-mint cooldown after a full exit prevents immediate re-entry churn; scout-to-main top-ups preserve the original hold timer and scale the trailing peak with invested basis.

Aggregate cost-basis exposure, including pending buys and transaction-fee reservations, is capped at 0.85 SOL. Positions stop at a 7% loss (4% for momentum) using estimated fee/impact-adjusted liquidation proceeds. Graduation positions trail 8% and expire after 600 slots; momentum trails 6%, exits at or below fee-adjusted breakeven after 75 slots, and expires after 250. A latched 18% estimated equity drawdown stops new risk and requests liquidation; latency and failed transactions mean no realized drawdown guarantee.

Probes are 0.0101 SOL, only after an offensive fill, with no confirmed candidates, at least eight distinct completed round trips behind a 24-trip six-hour pacing target and at least 4500 slots between attempts. They expire after 50 slots. Pacing assumes 54,000 slots per six hours. Guardrails require 20 distinct qualifying coins, drawdown at most 50%, and positive PnL: these are objectives, not promises.

All decisions use replay slots, bigint monetary arithmetic and locale-independent mint ordering. The only runtime code is shipped in this repository. See `NOTES.md` for local results and limitations. Nothing is submitted automatically.

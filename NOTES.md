# Local evaluation

Command for each variant: system `node cli/makefun.mjs grade-local --kit . --bot /home/hatch/workspace/makefun/pumpfun-free6h-repo --driver process` from the supplied kit. Dataset: src-calib, 128,058 events. Both runs finished and reproduced byte for byte over two executions.

| Metric | First draft | Revised (ships) |
| --- | ---: | ---: |
| Net PnL (SOL) | -1.211423073 | -0.164467255 |
| Maximum drawdown | 12.1142307% | 1.6446725% |
| Fills | 1230 | 206 |
| Distinct qualifying coins | 74 | 74 |
| Round trips | 615 | 103 |
| Rejected orders | 68 | 12 |
| Failed transactions | 36 | 7 |
| Curve fees (SOL) | 0.941516164 | 0.121238169 |
| Transaction fees (SOL) | 0.132930000 | 0.022365000 |
| Net PnL at double fees (SOL) | -2.261236158 | -0.304858910 |
| Synthetic tests | 7/7 | 11/11 |

## Focused momentum revision (current ships)

One revision round; no parameter sweep. The pushed baseline `b52d974` was rerun before editing: net PnL and action-log hash matched the previous evaluation exactly. The initial grader invocation from the repository failed before grading (wrong directory); all actual evaluations ran from the kit directory.

| Metric | Previous pushed | Momentum revision |
| --- | ---: | ---: |
| Net PnL (SOL) | -0.164467255 | -0.151827644 |
| Maximum drawdown | 1.6446725% | 1.5182764% |
| Fills | 206 | 180 |
| Distinct qualifying coins | 74 | 64 |
| Round trips | 103 | 90 |
| Rejected orders | 12 | 9 |
| Failed transactions | 7 | 3 |
| Curve fees (SOL) | 0.121238169 | 0.108123699 |
| Transaction fees (SOL) | 0.022365000 | 0.019215000 |
| Net PnL at double fees (SOL) | -0.304858910 | -0.276230492 |
| Synthetic tests | 11/11 | 14/14 |

**Keep this revision:** dev net PnL improved by 0.012639611 SOL (about 7.7% less loss), and is better than the requested -0.164 SOL threshold. It is still negative, not profitable or prize-eligible. Guardrails pass with margin: 64 qualifying coins versus 20 required; 1.5183% drawdown versus the 50% limit. Both grader executions reproduced byte for byte. No make.fun submission was made.

Code review found the old shared gate allowed latest gross buying to decline 10%, required only positive price-high increments, and did not demand acceleration for momentum. Momentum then tolerated a 7% liquidation loss or 250-slot expiry. Round-trip fees plus weak follow-through are a plausible source of small losses, not a proven explanation of every trade.

The graduation-profit hypothesis is not established: baseline per-token realized PnL grouped by **buy-order sizes** shows 24 momentum-only coins totaling -0.033087375 SOL and 28 scout-only coins totaling -0.040653908 SOL. The three best coins had momentum+scout, momentum-only, and scout-only orders respectively. These are per-coin order-based groups, not exact filled-leg attribution; mixed legs and rejected orders prevent that inference. Graduation should not be described as independently profitable on this evidence.

Changes (momentum only): retain the original confirmation, then require latest-window net buying >=2 SOL, >=25% net acceleration, >=10% gross acceleration, net/gross buying >=70%, a buy within 10 slots, current event price >=2% above the prior window high and within 1% of the current window high. Momentum liquidation loss stop tightens from 7% to 4%; at 75 slots, positions not above fee-adjusted breakeven exit. The 6% trailing stop and 250-slot maximum stay intact. Scout/main entry logic, 0.025/0.20 SOL sizing, top-ups and exits are unchanged; momentum size stays 0.04 SOL; probes remain unchanged. All new decisions use replay slots and bigint ratios, with no clock, randomness or environment reads.

Buy-order counts (not fills): scout 56 -> 62, main 11 -> 13, momentum 41 -> 6, probes 11 -> 19. Removing weak momentum frees capacity for graduation and permits more existing pacing probes; this is not probe-only trading. Losses and winner concentration remain: the new top three coins account for 100% of gains, and PnL excluding them is approximately -0.16 SOL. No hidden-window profitability claim or stress sweep.

Validation: system Node v24.22.1, `node --test strategy.test.ts` (14/14), `git diff --check`, then the command above with `--worktree --save /tmp/pump6h-momentum-review` so the uncommitted edits, not default HEAD, were evaluated. Baseline artifacts: `/tmp/pump6h-baseline-review`. Temporary artifacts are not durable repository records; the metrics and hashes here are the retained record. New tests cover marginal rejection, strong offensive momentum, stale buying, sell pressure, price retreat, and momentum-only exit boundaries while retaining graduation sizing/exits. Existing probe, cooldown, halt and deterministic-order tests pass.

Momentum revision hashes:
- Action log: `9978e1300b0844ddb3a71302d8ef45669c704ff5026492e7bf50877edda728df`
- Result (worktree evaluation): `d497f343c80e5af0904e0bf28218d04a2bc4228b232a75e7b58352e8386cc81a`
- 90% reported PnL interval: -0.219147033 to -0.094306805 SOL.
- Existing provenance, fee fallback, process-driver and server-version limitations below still apply.

## Review and changes

1. Immediate re-entry could repeatedly trade persistent confirmation after stops/expiry. Added a 600-slot post-exit cooldown per mint. This reduces churn without removing graduation scouts, accelerating main entries or confirmed momentum.
2. Scout top-ups retained a peak denominated in the smaller position. The revised peak scales with invested basis to preserve the trailing return threshold. The original scout opening slot still governs the 600-slot hold cap.
3. Reserved pending transaction fees in estimated equity and newly emitted sell fees in aggregate exposure accounting.

The first test run had one fixture failure: synthetic flow projected graduation beyond 1500 slots, correctly selecting momentum rather than scout. Strengthened the fixture to test a valid scout. Revised tests additionally cover accelerating main entry, cooldown boundaries, top-up peak scaling and the latched drawdown halt.

## Previous selection and continuing limitations

**Previous selection: ship the first revision.** Dev loss falls by 1.046955818 SOL and fee churn is sharply reduced, with 74 qualifying coins preserved. This is still **negative dev PnL**, not a profitable or prize-eligible dev result. Do not describe structural guardrail success as paid-place eligibility. Both variants meet the sample's coin-count/size and drawdown guardrails, but neither beats cash.

The hidden future six-hour window may behave differently. A tiny dev sample does not establish expected profitability; no stress sweep was performed. Latest fees come from events with protocol fallback when needed; grading flags chain_warnings and fee_fallback. Graduation projection assumes 85 SOL reserves and constant recent flow. Slots per six hours are approximated as 54,000 for pacing. Slippage, transaction failures and latency can exceed intended stops. Probe sizing alone cannot guarantee net sale proceeds of 0.01 SOL.

The grader reports absent transcripts/unpriced provenance because no transcript bundle was supplied to these local runs. The worker must handle recorded session bundling and submission checks separately. No make.fun submission was made. Process-mode runtime differs from the server sandbox: system grader Node v24.22.1 versus server grader v26.13.1; published result hashes therefore cannot equal the server's. Synthetic tests used workspace Node 22.

## Reproduction hashes

First draft:
- Action log: `90092c5c79f99c87988612d65af455d76d899765dd70aac5fa522ca06840cf71`
- Result: `218ee9facc5eb95496ebfdf014689a340ee949f43857976c5c9a61327f78f674`

Revised (ships):
- Action log: `ad23097df6f35e417575846be5a5acef585a6e4ca2c8254ce25f6421eafabc99`
- Result: `23d25123be5df2ad5823a4e020be01d92af15627e01e6530d51233c27024e393`
- 90% reported PnL interval: -0.240076531 to -0.099272563 SOL.
- Three best coins account for 96% of gains; net PnL excluding them approximately -0.18 SOL.

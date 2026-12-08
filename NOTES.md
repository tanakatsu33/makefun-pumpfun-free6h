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

## Review and changes

1. Immediate re-entry could repeatedly trade persistent confirmation after stops/expiry. Added a 600-slot post-exit cooldown per mint. This reduces churn without removing graduation scouts, accelerating main entries or confirmed momentum.
2. Scout top-ups retained a peak denominated in the smaller position. The revised peak scales with invested basis to preserve the trailing return threshold. The original scout opening slot still governs the 600-slot hold cap.
3. Reserved pending transaction fees in estimated equity and newly emitted sell fees in aggregate exposure accounting.

The first test run had one fixture failure: synthetic flow projected graduation beyond 1500 slots, correctly selecting momentum rather than scout. Strengthened the fixture to test a valid scout. Revised tests additionally cover accelerating main entry, cooldown boundaries, top-up peak scaling and the latched drawdown halt.

## Selection and limitations

**Ship the revision.** Dev loss falls by 1.046955818 SOL and fee churn is sharply reduced, with 74 qualifying coins preserved. This is still **negative dev PnL**, not a profitable or prize-eligible dev result. Do not describe structural guardrail success as paid-place eligibility. Both variants meet the sample's coin-count/size and drawdown guardrails, but neither beats cash.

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

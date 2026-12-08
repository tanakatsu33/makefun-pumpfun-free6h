import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BotState, PROTOCOL, PUMP_PROGRAM_ID } from './vendor/agentfun-bot.ts';
import type { Hello, Batch, Fill, TradeEventRecord } from './vendor/agentfun-bot.ts';
import { Strategy, confirmation, probeAllowed, liquidation } from './strategy.ts';

const mint = 'So11111111111111111111111111111111111111112';
const sol = 1_000_000_000n;
const hello: Hello = {
  type: 'hello', protocol: PROTOCOL, seed: '1',
  universe: { program: PUMP_PROGRAM_ID, quote: 'SOL', mayhem: 'excluded', exclude_cashback: true, sample: { hash: 'sha256', modulus: 1, residue: 0 } },
  capital: { lamports: '2000000000' },
  caps: { max_open_positions: 10, max_order_bps_of_real_reserve: 100, max_orders_per_batch: 8, shorts: false, leverage: false },
  latency_slots: 2,
  fees: { protocol_bps_fallback: 100, creator_bps_fallback: 30, base_fee_lamports: '5000', priority_fee_lamports: '5000', failed_tx_bps: 0 },
};
function ticks(dominated = false, weak = false) {
  return Array.from({ length: 36 }, (_, n) => ({
    slot: Math.floor(n / 12) * 50 + n % 12,
    buy: true, amount: weak ? 10_000_000n : 200_000_000n,
    user: dominated ? 'one-wallet' : `wallet-${n % 12}`,
    q: BigInt(40 + Math.floor(n / 12)) * sol, t: 1000000n,
  }));
}
function fixture(dominated = false, weak = false) {
  const events = ticks(dominated, weak).map(t => ({
    event: 'TradeEvent', mint, slot: t.slot, is_buy: t.buy, user: t.user,
    quote_amount: t.amount.toString(), virtual_quote_reserves: t.q.toString(),
    virtual_token_reserves: t.t.toString(), real_quote_reserves: (30n * sol).toString(), real_token_reserves: '500000',
    fee_basis_points: '100', creator_fee_basis_points: '30', cashback_fee_basis_points: '0', buyback_fee_basis_points: '0', holder_rewards_bps: '0',
  } as TradeEventRecord));
  const batch: Batch = { type: 'batch', seq: 0, slot: 149, events, marks: [], fills: [], account: { cash_lamports: hello.capital.lamports, positions: [] } };
  const s = new BotState(hello);
  s.applyBatch(batch);
  // Last event at 111; a fresh mark makes the entry executable at slot 149.
  s.curves.get(mint)!.reserves_slot = 149;
  return { s, batch };
}

test('confirmed flow produces graduation scout entry', () => {
  const { s, batch } = fixture();
  const orders = new Strategy().onBatch(s, batch);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].side, 'buy');
  assert.equal((orders[0] as any).quote_lamports, 25_000_000n);
  assert.equal(confirmation(ticks(), 149, 30n * sol).confirmed, true);
});
test('dominating wallet is rejected', () => {
  const { s, batch } = fixture(true);
  assert.deepEqual(new Strategy().onBatch(s, batch), []);
});
test('weak buying and expired windows are rejected', () => {
  const { s, batch } = fixture(false, true);
  assert.deepEqual(new Strategy().onBatch(s, batch), []);
  assert.equal(confirmation(ticks(), 300, 30n * sol).confirmed, false);
});
test('probe requires offensive fill, no candidates, eight-trip deficit and 4500 slots', () => {
  assert.equal(probeAllowed(false, false, 0, 54000, 4500), false);
  assert.equal(probeAllowed(true, true, 0, 54000, 4500), false);
  assert.equal(probeAllowed(true, false, 17, 54000, 4500), false);
  assert.equal(probeAllowed(true, false, 16, 54000, 4499), false);
  assert.equal(probeAllowed(true, false, 16, 54000, 4500), true);
  assert.equal(probeAllowed(true, false, 17, 999999, 4500), false);
  assert.equal(probeAllowed(true, false, 0, 17999, 4500), false);
  assert.equal(probeAllowed(true, false, 0, 18000, 4500), true);
});
test('repeatability includes exact wire orders and client ids', () => {
  const run = () => {
    const { s, batch } = fixture();
    const strategy = new Strategy();
    return JSON.stringify(s.toOrders(strategy.onBatch(s, batch)));
  };
  assert.equal(run(), run());
});
test('pending reservations prevent exposure overflow', () => {
  const { s, batch } = fixture();
  s.recordOrders(s.toOrders([{ side: 'buy', mint: '11111111111111111111111111111111', quote_lamports: 840_000_000n, max_slippage_bps: 300 }]));
  assert.deepEqual(new Strategy().onBatch(s, batch), []);
});
test('accelerating flow at main reserves enters 0.20 SOL', () => {
  const { s, batch } = fixture();
  s.curves.get(mint)!.real_quote_reserves = 65n * sol;
  for (const e of batch.events) if (e.event === 'TradeEvent' && e.slot >= 100) e.quote_amount = '300000000';
  const orders = new Strategy().onBatch(s, batch);
  assert.equal((orders[0] as any).quote_lamports, 200_000_000n);
});
test('post-exit cooldown has an inclusive release boundary', () => {
  const { s, batch } = fixture();
  const strategy = new Strategy();
  strategy.cooldownUntil.set(mint, 150);
  assert.deepEqual(strategy.onBatch(s, batch), []);
  const fresh = fixture();
  const released = new Strategy();
  released.cooldownUntil.set(mint, 149);
  assert.equal(released.onBatch(fresh.s, fresh.batch).length, 1);
});
test('top-up scales trailing peak with total cost basis', () => {
  const { s, batch } = fixture();
  batch.events = [];
  const strategy = new Strategy();
  strategy.trades.set(mint, { leg: 'scout', opened: 1, peak: 30_000_000n, bought: 25_000_000n, sold: 0n });
  strategy.intents.set('topup', 'main');
  batch.fills = [{ client_id: 'topup', mint, side: 'buy', status: 'filled', quote_lamports: '175000000', slot: 149 } as Fill];
  strategy.onBatch(s, batch);
  assert.equal(strategy.trades.get(mint)!.peak, 240_000_000n);
  assert.equal(strategy.trades.get(mint)!.opened, 1);
  assert.equal(strategy.offensive, true);
});
test('18 percent equity halt is latched and blocks new buys', () => {
  const { s, batch } = fixture();
  s.cash = 1_600_000_000n;
  const strategy = new Strategy();
  assert.deepEqual(strategy.onBatch(s, batch), []);
  assert.equal(strategy.halted, true);
  s.cash = 2_000_000_000n;
  assert.deepEqual(strategy.onBatch(s, { ...batch, events: [] }), []);
});
test('liquidation is net of impact, curve fees and transaction fees', () => {
  const { s } = fixture();
  const c = s.curves.get(mint)!;
  const result = liquidation(c, 1000n, 130n, 10000n);
  assert.equal(result, (1000n * c.virtual_quote_reserves / (c.virtual_token_reserves + 1000n)) * 9870n / 10000n - 10000n);
});

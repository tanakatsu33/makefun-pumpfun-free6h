import type { Bot, BotState, Batch, Curve, OrderInput, TradeEventRecord } from './vendor/agentfun-bot.ts';

const SOL = 1_000_000_000n;
const EXPOSURE = 850_000_000n;
const compareMint = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
type Tick = { slot: number; buy: boolean; amount: bigint; user: string; q: bigint; t: bigint };
type Signal = { confirmed: boolean; momentum: boolean; net: bigint[]; gross: bigint[]; projection: number; accelerating: boolean };
type Leg = 'scout' | 'main' | 'momentum' | 'probe';
type Trade = { leg: Leg; opened: number; peak: bigint; bought: bigint; sold: bigint };

/** Three disjoint trailing 50-slot windows, oldest first. */
export function confirmation(ticks: Tick[], slot: number, reserves: bigint): Signal {
  const net = [0n, 0n, 0n], gross = [0n, 0n, 0n];
  const highs: (Tick | undefined)[] = [undefined, undefined, undefined];
  const wallets = new Map<string, bigint>();
  let latest: Tick | undefined;
  let latestBuySlot = -Infinity;
  for (const t of ticks) {
    const age = slot - t.slot;
    if (age < 0 || age >= 150) continue;
    const i = 2 - Math.floor(age / 50);
    if (!latest || t.slot >= latest.slot) latest = t;
    if (t.buy && t.slot > latestBuySlot) latestBuySlot = t.slot;
    net[i] += t.buy ? t.amount : -t.amount;
    if (t.buy) {
      gross[i] += t.amount;
      wallets.set(t.user, (wallets.get(t.user) ?? 0n) + t.amount);
    }
    if (t.t > 0n && (!highs[i] || t.q * highs[i]!.t > highs[i]!.q * t.t)) highs[i] = t;
  }
  const total = gross.reduce((a, b) => a + b, 0n);
  const diversified = wallets.size >= 12 && [...wallets.values()].every(v => v * 5n <= total);
  const rising = highs.every(Boolean) && highs[1]!.q * highs[0]!.t > highs[0]!.q * highs[1]!.t && highs[2]!.q * highs[1]!.t > highs[1]!.q * highs[2]!.t;
  const confirmed = net.every(n => n >= SOL) && diversified && rising && gross[2] * 10n >= gross[1] * 9n;
  const remaining = 85n * SOL - reserves;
  const projection = net[2] > 0n ? Number(remaining > 0n ? remaining : 0n) * 50 / Number(net[2]) : Infinity;
  // Momentum must earn its round-trip fees without relying on graduation.
  // Keep this stricter gate separate from the scout/main confirmation.
  const momentum = confirmed && net[2] >= 2n * SOL &&
    net[2] * 100n >= net[1] * 125n && gross[2] * 100n >= gross[1] * 110n &&
    net[2] * 100n >= gross[2] * 70n && slot - latestBuySlot <= 10 &&
    !!latest && latest.t > 0n &&
    latest.q * highs[1]!.t * 100n >= highs[1]!.q * latest.t * 102n &&
    latest.q * highs[2]!.t * 100n >= highs[2]!.q * latest.t * 99n;
  return { confirmed, momentum, net, gross, projection, accelerating: net[2] * 100n > net[1] * 115n };
}

export function probeAllowed(offensive: boolean, confirmed: boolean, trips: number, elapsed: number, sinceProbe: number): boolean {
  const target = Math.min(24, Math.floor(Math.max(0, elapsed) * 24 / 54000));
  return offensive && !confirmed && target - trips >= 8 && sinceProbe >= 4500;
}

/** Constant-product liquidation, capped by real SOL, with curve and transaction fees. */
export function liquidation(c: Curve, tokens: bigint, feeBps: bigint, tx: bigint): bigint {
  if (tokens <= 0n || c.virtual_token_reserves <= 0n) return 0n;
  const gross = tokens * c.virtual_quote_reserves / (c.virtual_token_reserves + tokens);
  const available = gross < c.real_quote_reserves ? gross : c.real_quote_reserves;
  const result = available * (10000n - (feeBps < 10000n ? feeBps : 10000n)) / 10000n - tx;
  return result > 0n ? result : 0n;
}

export class Strategy implements Bot {
  history = new Map<string, Tick[]>();
  fees = new Map<string, bigint>();
  trades = new Map<string, Trade>();
  intents = new Map<string, Leg>();
  completed = new Set<string>();
  cooldownUntil = new Map<string, number>();
  offensive = false;
  halted = false;
  firstSlot: number | null = null;
  lastProbe = -Infinity;
  equityPeak = 0n;
  serial = 0;

  onBatch(s: BotState, batch: Batch): OrderInput[] {
    this.firstSlot ??= s.slot;
    const tx = s.txFeeLamports();
    for (const f of batch.fills) {
      const leg = this.intents.get(f.client_id);
      this.intents.delete(f.client_id);
      if (f.status !== 'filled') continue;
      if (f.side === 'buy') {
        const old = this.trades.get(f.mint);
        const bought = (old?.bought ?? 0n) + BigInt(f.quote_lamports);
        // Preserve the trailing return threshold across scout -> main scaling.
        const peak = old && old.bought > 0n ? old.peak * bought / old.bought : 0n;
        this.trades.set(f.mint, { leg: leg ?? old?.leg ?? 'momentum', opened: old?.opened ?? f.slot, peak, bought, sold: old?.sold ?? 0n });
        if (leg && leg !== 'probe') this.offensive = true;
      } else {
        const t = this.trades.get(f.mint);
        if (t) {
          t.sold += BigInt(f.quote_lamports);
          if (!s.positions.has(f.mint)) {
            if (t.bought >= 10_000_000n && t.sold >= 10_000_000n) this.completed.add(f.mint);
            this.trades.delete(f.mint);
            // A persistent signal is not a fresh entry after a stop or expiry.
            this.cooldownUntil.set(f.mint, f.slot + 600);
          }
        }
      }
    }
    for (const e of batch.events) {
      if (e.event !== 'TradeEvent') continue;
      const h = this.history.get(e.mint) ?? [];
      h.push({ slot: e.slot, buy: e.is_buy, amount: BigInt(e.quote_amount), user: e.user, q: BigInt(e.virtual_quote_reserves), t: BigInt(e.virtual_token_reserves) });
      this.history.set(e.mint, h);
      this.fees.set(e.mint, this.eventFees(e));
    }
    for (const [mint, h] of this.history) {
      const recent = h.filter(t => s.slot - t.slot < 150);
      if (recent.length) this.history.set(mint, recent); else this.history.delete(mint);
    }
    const defaultFee = BigInt(s.hello.fees.protocol_bps_fallback + s.hello.fees.creator_bps_fallback);
    const value = (mint: string, tokens: bigint) => {
      const c = s.curves.get(mint);
      return c ? liquidation(c, tokens, this.fees.get(mint) ?? defaultFee, tx) : 0n;
    };
    let equity = s.cash - BigInt(s.pending.size) * tx;
    for (const [mint, p] of s.positions) equity += value(mint, p.token_amount);
    if (this.equityPeak === 0n) this.equityPeak = BigInt(s.hello.capital.lamports);
    if (equity > this.equityPeak) this.equityPeak = equity;
    if (equity * 100n <= this.equityPeak * 82n) this.halted = true;
    const busy = new Set([...s.pending.values()].map(p => p.order.mint));
    const orders: OrderInput[] = [];
    const cap = s.hello.caps.max_orders_per_batch;
    for (const mint of [...s.positions.keys()].sort(compareMint)) {
      if (orders.length >= cap || busy.has(mint)) continue;
      const p = s.positions.get(mint)!;
      const t = this.trades.get(mint);
      const proceeds = value(mint, p.token_amount);
      if (t && proceeds > t.peak) t.peak = proceeds;
      const hold = s.slot - (t?.opened ?? s.slot);
      const momentum = t?.leg === 'momentum';
      const exit = this.halted || proceeds * 100n <= p.cost_lamports * (momentum ? 96n : 93n) ||
        // Give momentum one window to follow through, then release stagnant losers.
        (momentum && hold >= 75 && proceeds <= p.cost_lamports) ||
        (t && proceeds * 100n <= t.peak * (momentum ? 94n : 92n)) ||
        hold >= (t?.leg === 'probe' ? 50 : t?.leg === 'momentum' ? 250 : 600);
      if (exit) {
        orders.push({ side: 'sell', mint, token_amount: p.token_amount, max_slippage_bps: 1500 });
        busy.add(mint);
      }
    }
    if (this.halted || orders.length >= cap) return orders;
    const candidates: { mint: string; leg: Leg; size: bigint; score: bigint }[] = [];
    for (const [mint, h] of this.history) {
      const c = s.curves.get(mint);
      if (!c || c.complete || s.slot - c.reserves_slot > 20) continue;
      const signal = confirmation(h, s.slot, c.real_quote_reserves);
      if (!signal.confirmed) continue;
      const r = c.real_quote_reserves;
      let leg: Leg = 'momentum', size = 40_000_000n;
      if (r >= 57n * SOL && r <= 83n * SOL && signal.projection < 750 && signal.accelerating) {
        leg = 'main'; size = 200_000_000n;
      } else if (r >= 20n * SOL && r < 57n * SOL && signal.projection <= 1500) {
        leg = 'scout'; size = 25_000_000n;
      } else if (r < 10n * SOL || r > 83n * SOL) continue;
      if (leg === 'momentum' && !signal.momentum) continue;
      candidates.push({ mint, leg, size, score: signal.net[2] });
    }
    candidates.sort((a, b) => (a.leg === 'main' ? 0 : 1) - (b.leg === 'main' ? 0 : 1) || (a.score > b.score ? -1 : a.score < b.score ? 1 : compareMint(a.mint, b.mint)));
    let exposure = [...s.positions.values()].reduce((sum, p) => sum + p.cost_lamports, 0n);
    for (const p of s.pending.values()) exposure += tx + (p.order.side === 'buy' ? BigInt(p.order.quote_lamports) : 0n);
    exposure += BigInt(orders.length) * tx;
    let cash = s.freeCashLamports() - BigInt(orders.length) * tx;
    let count = s.committedPositionCount();
    const buy = (mint: string, leg: Leg, amount: bigint): boolean => {
      if (s.slot < (this.cooldownUntil.get(mint) ?? -Infinity)) return false;
      if (busy.has(mint) || orders.length >= cap || amount < 10_000_000n || amount > s.maxBuyLamports(mint)) return false;
      if (!s.positions.has(mint) && count >= s.hello.caps.max_open_positions) return false;
      if (exposure + amount + tx > EXPOSURE || amount + tx > cash) return false;
      const id = `entry-${++this.serial}`;
      orders.push({ side: 'buy', client_id: id, mint, quote_lamports: amount, max_slippage_bps: 300 });
      this.intents.set(id, leg);
      exposure += amount + tx; cash -= amount + tx;
      if (!s.positions.has(mint)) count++;
      busy.add(mint);
      return true;
    };
    for (const c of candidates) {
      const p = s.positions.get(c.mint);
      if (p && !(this.trades.get(c.mint)?.leg === 'scout' && c.leg === 'main')) continue;
      buy(c.mint, c.leg, c.size - (p?.cost_lamports ?? 0n));
    }
    if (probeAllowed(this.offensive, candidates.length > 0, this.completed.size, s.slot - this.firstSlot, s.slot - this.lastProbe)) {
      const mints = [...this.history.keys()].sort(compareMint);
      for (const mint of mints) {
        const c = s.curves.get(mint)!;
        if (c.complete || s.positions.has(mint) || this.completed.has(mint) || c.real_quote_reserves < 20n * SOL || s.slot - c.reserves_slot > 10) continue;
        if (buy(mint, 'probe', 10_100_000n)) { this.lastProbe = s.slot; break; }
      }
    }
    return orders;
  }

  eventFees(e: TradeEventRecord): bigint {
    return BigInt(e.fee_basis_points) + BigInt(e.creator_fee_basis_points) + BigInt(e.cashback_fee_basis_points) + BigInt(e.buyback_fee_basis_points) + BigInt(e.holder_rewards_bps);
  }
}

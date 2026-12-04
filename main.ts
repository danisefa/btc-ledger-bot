// BTC Ledger trend bot — v1 (fresh implementation, written for this entry)
// Per-asset EMA trend vs BTC with a per-asset stop-loss and a global
// drawdown guard. Deterministic: no randomness, no time, no network.
// Reads JSON candle lines on stdin, answers one JSON decision per line.
//
// Decision rules, per asset line (ETH, SOL, RAY, in that order each step):
//   1. Settle any pending order for this asset at this candle's open.
//   2. Update fast EMA (span 6) and slow EMA (span 32) on the close.
//   3. Hold until 32 closes of warmup have been seen for the asset.
//   4. Track equity (BTC balance + positions at latest close) and its peak.
//      If equity falls 1.5% below its peak, latch the guard: sell every
//      position; the guard clears once flat and the peak resets to equity.
//   5. Holding: sell 100% when the guard is latched, when the close is
//      1% below the position's cost basis, or when fast EMA < slow EMA.
//      After any exit, the asset cannot be re-bought for 8 steps.
//   6. Flat: buy 30% of total holdings when fast EMA beats slow EMA by
//      0.30% and no guard is latched (smaller whole pct, min 20, when the
//      BTC balance cannot fund the full 30%).
// All arithmetic is exact BigInt; prices are integer pBTC strings.

import * as readline from "node:readline";

const START_BTC = 1_000_000_000_000n; // pBTC (1 BTC)
const UNIT = 1_000_000_000_000n; // 1e12, asset quantity scale
const SCALE = 1_000_000n; // EMA fixed-point scale
const ALPHA_FAST = 222222n; // 2 / (6 + 1)
const ALPHA_SLOW = 60606n; // 2 / (32 + 1)
const WARMUP = 32; // closes per asset before trading
const BUY_PCT = 30; // target buy size, % of total holdings
const ENTRY_HYST_BPS = 30; // fast EMA must beat slow EMA by 0.30% to buy
const STOP_BPS = 100; // sell when close is 1% below cost basis
const GUARD_BPS = 150; // sell all when equity is 1.5% below its peak
const COOLDOWN = 8; // steps after an exit before the asset may be re-bought
const FEE_NUM = 9970n; // 0.3% fee: keep 9970/10000
const FEE_DEN = 10000n;

interface Pending {
  asset: string;
  side: "buy" | "sell";
  spend: bigint; // pBTC, for buys
  qty: bigint; // 1e-12 units, for sells
}

interface AssetState {
  count: number;
  emaFast: bigint;
  emaSlow: bigint;
  latestClose: bigint;
  qty: bigint;
  costBasis: bigint; // pBTC per whole unit (fill open), 0 when flat
  cooldownUntil: number; // asset count before which re-buying is blocked
}

const states = new Map<string, AssetState>();
const pending: Pending[] = [];
let btcBalance: bigint = START_BTC;
let peak: bigint = START_BTC;
let guardLatched = false;

function stateFor(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = { count: 0, emaFast: 0n, emaSlow: 0n, latestClose: 0n, qty: 0n, costBasis: 0n, cooldownUntil: 0 };
    states.set(asset, s);
  }
  return s;
}

function emaStep(prev: bigint, price: bigint, alpha: bigint): bigint {
  return (prev * (SCALE - alpha) + price * alpha) / SCALE;
}

function valueOf(qty: bigint, price: bigint): bigint {
  return (qty * price) / UNIT;
}

function equity(): bigint {
  let e = btcBalance;
  for (const s of states.values()) {
    if (s.qty > 0n && s.latestClose > 0n) e += valueOf(s.qty, s.latestClose);
  }
  return e;
}

function pendingBuySpend(): bigint {
  let total = 0n;
  for (const p of pending) if (p.side === "buy") total += p.spend;
  return total;
}

function allFlat(): boolean {
  for (const s of states.values()) if (s.qty > 0n) return false;
  return true;
}

// Settle this asset's pending orders at the open of its next candle
// (this line's open). Fills happen before the line is answered.
function settlePending(asset: string, open: bigint): void {
  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i];
    if (p.asset !== asset) continue;
    pending.splice(i, 1);
    const s = stateFor(asset);
    if (p.side === "buy") {
      const afterFee = (p.spend * FEE_NUM) / FEE_DEN;
      const qty = (afterFee * UNIT) / open;
      if (qty > 0n) {
        const prevQty = s.qty;
        s.costBasis =
          prevQty === 0n ? open : (s.costBasis * prevQty + open * qty) / (prevQty + qty);
        s.qty = prevQty + qty;
        btcBalance -= p.spend;
      }
    } else {
      const qty = p.qty > s.qty ? s.qty : p.qty;
      if (qty > 0n) {
        const proceeds = (valueOf(qty, open) * FEE_NUM) / FEE_DEN;
        s.qty -= qty;
        if (s.qty === 0n) s.costBasis = 0n;
        btcBalance += proceeds;
      }
    }
  }
}

function decide(asset: string, open: bigint, close: bigint): { action: string; pct?: number } {
  const s = stateFor(asset);
  settlePending(asset, open);

  // Update trend state with this candle's close.
  if (s.count === 0) {
    s.emaFast = close;
    s.emaSlow = close;
  } else {
    s.emaFast = emaStep(s.emaFast, close, ALPHA_FAST);
    s.emaSlow = emaStep(s.emaSlow, close, ALPHA_SLOW);
  }
  s.count += 1;
  s.latestClose = close;

  if (s.count < WARMUP) return { action: "hold" };

  const e = equity();
  if (e > peak) peak = e;
  if (!guardLatched && e * 10000n < peak * (10000n - BigInt(GUARD_BPS))) {
    guardLatched = true;
  }
  if (guardLatched && allFlat()) {
    peak = e;
    guardLatched = false;
  }

  if (s.qty > 0n) {
    // Holding: exit on guard, stop-loss, or trend reversal.
    const stop = s.costBasis > 0n && close * 10000n < s.costBasis * (10000n - BigInt(STOP_BPS));
    const reversed = s.emaFast < s.emaSlow;
    if (guardLatched || stop || reversed) {
      const qty = (e * UNIT) / close; // pct 100: sell the whole position
      pending.push({ asset, side: "sell", spend: 0n, qty });
      s.cooldownUntil = s.count + COOLDOWN;
      return { action: "sell", pct: 100 };
    }
    return { action: "hold" };
  }

  // Flat: enter only on a confirmed uptrend, no active guard, no cooldown.
  if (guardLatched) return { action: "hold" };
  const uptrend = s.emaFast * 10000n > s.emaSlow * (10000n + BigInt(ENTRY_HYST_BPS));
  if (!uptrend) return { action: "hold" };
  if (s.count < s.cooldownUntil) return { action: "hold" };

  const available = btcBalance - pendingBuySpend();
  if (available <= 0n) return { action: "hold" };
  const spend50 = (e * BigInt(BUY_PCT)) / 100n;
  if (spend50 <= available) {
    pending.push({ asset, side: "buy", spend: spend50, qty: 0n });
    return { action: "buy", pct: BUY_PCT };
  }
  const pct = Number((available * 100n) / e);
  if (pct >= 20) {
    const spend = (e * BigInt(pct)) / 100n;
    pending.push({ asset, side: "buy", spend, qty: 0n });
    return { action: "buy", pct };
  }
  return { action: "hold" };
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    let decision: { action: string; pct?: number } = { action: "hold" };
    try {
      const candle = JSON.parse(line) as {
        asset: string;
        t: number;
        open: string;
        high: string;
        low: string;
        close: string;
        volume: string;
      };
      const open = BigInt(candle.open);
      const close = BigInt(candle.close);
      decision = decide(candle.asset, open, close);
    } catch {
      decision = { action: "hold" };
    }
    process.stdout.write(JSON.stringify(decision) + "\n");
  }
}

void main();

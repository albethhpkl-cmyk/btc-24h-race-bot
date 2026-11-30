// BTC 24h race bot — dip-only engine (v1).
//
// Design, from first principles (jury assessment, 30 Nov 2026):
//   - The dev window (28 Nov 21:48Z -> 29 Nov 21:48Z, 1,440 one-minute bars) is
//     dead flat (+0.17%) with only ~3 tradeable deep-dip events. Frequent
//     trading bleeds to death here (the 4h-race design loses -$6.42 on this
//     dataset; every churn-based family tested is negative). Inactivity is a
//     feature: sit in cash through flat stretches, trade only the rare deep dip.
//   - Entry: the close is >= 150 bps below the trailing 120-bar high of
//     closes -> buy 70% of cash. Regime gate: skip the buy when the 60-bar
//     return is < -100 bps (do not catch a falling knife).
//   - Exits, whichever first: take-profit +300 bps / stop-loss -300 bps from
//     the fill price; trailing stop 150 bps below the highest close since entry.
//   - Max 1 open position, long only. All math integer / BigInt, deterministic
//     (no clock, no randomness, no environment), strictly causal (decisions use
//     closes up to the current bar only). Orders decided on bar k fill at bar
//     k+1's open, as the harness dictates.
//   - Lab expectation (assessment): +$21.05, 2 trades, fees $0.57, max DD 0.66%.
//     Honest limit: only 2 trades carry the whole dev PnL; on the unseen race
//     window the rule may fire 0-5 times, and 0 dips means ~$0. Do NOT add
//     clips / pacer / breakout riders to "fill the gaps" — every tested
//     addition loses money on this dataset.
//
// Slippage cap (judgement call, not tuned): 200 bps per order. Per-bar moves
// on the dev window are <= ~102 bps, so the cap should essentially never bind;
// it only guards against a fill far from the latest close.
//
// Revision v2 (after the v1 grade-local reproduced the lab exactly:
// +$21.051392, 2 trades, fees $0.568536, max DD 0.66%): the buy size is now
// also capped by the harness weight room for the symbol
// (state.weightRoom: max_weight_bps of equity minus the position's value).
// At this competition's cap (10,000 bps = 100% of equity) the cap does not
// bind on the dev window — the re-grade must reproduce v1's numbers exactly —
// but it keeps the bot inside the harness caps on the live window even if
// the caps ever differ.

import { runBars } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const BPS = 10_000n;

// Entry: dip threshold, size, lookbacks and regime gate.
const DIP_BPS = 150n;
const DIP_LOOKBACK = 120;
const SIZE_NUM = 70n;
const SIZE_DEN = 100n;
const GATE_LOOKBACK = 60;
const GATE_MIN_BPS = -100n;

// Exits, in bps from the fill price / trailing peak.
const TAKE_PROFIT_BPS = 300n;
const STOP_LOSS_BPS = 300n;
const TRAILING_BPS = 150n;

// Max slippage allowed per order, measured from the latest close.
const MAX_SLIPPAGE_BPS = 200;

/**
 * Floor division matching Python `//` for a negative numerator
 * (BigInt `/` truncates toward zero; `//` floors). Used for the dip and the
 * 60-bar return so a -100.4 bps return reads -101, not -100.
 */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  const r = a % b;
  return r !== 0n && ((r < 0n) !== (b < 0n)) ? q - 1n : q;
}

// Run state, kept in closure variables: the run is one deterministic pass,
// in bar order, so no other storage is needed.
const closes: bigint[] = [];
let pendingBuy: string | null = null;
let pendingSell: string | null = null;
let entryPrice: bigint | null = null;
let peak: bigint | null = null;
let orderNo = 0;

await runBars({
  onBatch(state, batch) {
    // Record this bar's close (one entry per bar that actually arrived).
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar !== undefined) closes.push(BigInt(bar.c));
    if (closes.length === 0) return [];
    const close = closes[closes.length - 1]!;

    // Fold this batch's fills in: a filled buy opens the position (its fill
    // price is the exit reference); a rejected order just clears the pending
    // flag so the bot can try again on a later bar.
    for (const fill of batch.fills) {
      if (pendingBuy !== null && fill.client_id === pendingBuy) {
        if (fill.status === 'filled') {
          entryPrice = BigInt(fill.price);
          peak = entryPrice;
        }
        pendingBuy = null;
      }
      if (pendingSell !== null && fill.client_id === pendingSell) {
        if (fill.status === 'filled') {
          entryPrice = null;
          peak = null;
        }
        pendingSell = null;
      }
    }

    // Warm-up bars cannot trade, but they still build history (recorded above).
    if (state.warmingUp) return [];

    // Wait for the pending fill to confirm before deciding anything new.
    if (pendingBuy !== null || pendingSell !== null) return [];

    const held = state.positions.get(SYMBOL)?.qty ?? 0n;

    if (held > 0n) {
      // In a position: evaluate exits against the current close.
      // Defensive fallback (should not happen): a held position with no
      // recorded fill price takes the current close as its reference.
      if (entryPrice === null) {
        entryPrice = close;
        peak = close;
      }
      if (peak === null || close > peak) peak = close;
      const tp = close * BPS >= entryPrice * (BPS + TAKE_PROFIT_BPS);
      const sl = close * BPS <= entryPrice * (BPS - STOP_LOSS_BPS);
      const trail = close * BPS <= peak * (BPS - TRAILING_BPS);
      if (tp || sl || trail) {
        const id = `s${++orderNo}`;
        pendingSell = id;
        return [{ side: 'sell', symbol: SYMBOL, qty: held, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
      }
      return [];
    }

    // Flat: look for a deep dip. The high is the trailing 120-bar high of
    // closes; the dip is measured from the current close to that high.
    if (closes.length < DIP_LOOKBACK) return [];
    const window = closes.slice(-DIP_LOOKBACK);
    let high = window[0]!;
    for (const c of window) if (c > high) high = c;
    if (high <= 0n) return [];
    const dipBps = floorDiv((high - close) * BPS, high);
    if (dipBps < DIP_BPS) return [];

    // Regime gate: skip the buy while the 60-bar return is a falling knife.
    if (closes.length > GATE_LOOKBACK) {
      const ago = closes[closes.length - 1 - GATE_LOOKBACK]!;
      const retBps = floorDiv((close - ago) * BPS, ago);
      if (retBps < GATE_MIN_BPS) return [];
    }

    // Size 70% of cash, never above the harness weight room for the symbol.
    const sized = (state.cash * SIZE_NUM) / SIZE_DEN;
    const room = state.weightRoom(SYMBOL);
    const notional = sized < room ? sized : room;
    if (notional <= 0n) return [];
    const id = `b${++orderNo}`;
    pendingBuy = id;
    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
  },
});

// BTC Ledger bot: simple trend-following with a drawdown brake.
//
// Strategy (see STRATEGY.md for the full description):
//   - Per asset, follow the 15-minute close against its 24-candle (6h) simple
//     moving average. Buy 25% of estimated total holdings when the close is
//     more than 1.0% above the average and we hold none of the asset; sell
//     the whole position when the close is more than 1.0% below the average.
//   - Always keep at least 25% of holdings in BTC: at most one 25% position
//     per asset, three assets, so at most 75% is ever invested.
//   - Drawdown brake: the bot tracks its own ledger (BTC balance + positions
//     valued at latest closes, fills modelled exactly as the rules state).
//     If estimated equity falls more than 4% below its peak, it sells every
//     position and buys nothing for the next 12 hours.
//   - Deterministic: integer (BigInt) arithmetic only, no clock, no random,
//     no network, no floats anywhere in the decision path.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle line in on stdin, one
// JSON decision line out on stdout, in lockstep, until stdin closes.

const STEP_MS = 15 * 60_000;
const SMA_LEN = 24; // 24 candles = 6 hours
const BAND_NUM = 10; // 1.0% band, in thousandths
const BAND_DEN = 1000;
const BUY_PCT = 25;
const SELL_PCT = 100;
const BRAKE_DROP_NUM = 96; // brake when equity < 96% of peak (4% drawdown)
const BRAKE_DROP_DEN = 100;
const COOLDOWN_MS = 12 * 60 * 60_000; // 12 hours
const START_PBTC = 1_000_000_000_000n; // 1 BTC in pBTC
const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const PICO = 1_000_000_000_000n; // 10^12, quantity/price scale
const HOLD = '{"action":"hold"}\n';

interface Pending {
  side: 'buy' | 'sell';
  t: number;
  spend: bigint; // buy: pBTC to spend; sell: quantity (1e-12 units) to sell
}

interface AssetState {
  closes: bigint[]; // last SMA_LEN closes, oldest first
  qty: bigint; // position in 1e-12 units
  lastClose: bigint;
  pending: Pending | null;
}

const assets = new Map<string, AssetState>();
let btcBalance: bigint = START_PBTC;
let pendingBuySpend = 0n; // pBTC reserved by buys waiting to fill
let equityPeak: bigint = START_PBTC;
let brakeUntil = 0; // ms timestamp; no buys while now < brakeUntil

function assetState(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { closes: [], qty: 0n, lastClose: 0n, pending: null };
    assets.set(asset, s);
  }
  return s;
}

/** Estimated total holdings E: BTC balance + positions at latest closes. */
function totalHoldings(): bigint {
  let e = btcBalance;
  for (const s of assets.values()) {
    if (s.qty > 0n && s.lastClose > 0n) e += (s.qty * s.lastClose) / PICO;
  }
  return e;
}

/**
 * Apply the fill of this asset's pending order, if this candle is the very
 * next step after the order was decided. Fills happen at this candle's open.
 * A later candle means the order was rejected (no candle at the next step).
 */
function applyPending(s: AssetState, t: number, open: bigint): void {
  const p = s.pending;
  s.pending = null;
  if (p === null) return;
  if (t !== p.t + STEP_MS) {
    // Rejected: no candle at the next step (or a gap). Nothing changes,
    // except a reserved buy spend is released.
    if (p.side === 'buy') pendingBuySpend -= p.spend;
    return;
  }
  if (p.side === 'buy') {
    pendingBuySpend -= p.spend;
    if (p.spend > btcBalance) return; // rejected: insufficient BTC
    const afterFee = (p.spend * FEE_NUM) / FEE_DEN;
    const qty = (afterFee * PICO) / open;
    if (qty === 0n) return; // rejected: zero quantity
    btcBalance -= p.spend;
    s.qty += qty;
  } else {
    // Sell: p.spend holds the quantity to sell.
    const qty = p.spend > s.qty ? s.qty : p.spend;
    if (qty === 0n) return; // rejected: nothing to sell
    const proceeds = ((qty * open) / PICO) * FEE_NUM / FEE_DEN;
    btcBalance += proceeds;
    s.qty -= qty;
  }
}

/** Simple moving average of the stored closes (full window required). */
function sma(s: AssetState): bigint | null {
  if (s.closes.length < SMA_LEN) return null;
  let sum = 0n;
  for (const c of s.closes) sum += c;
  return sum / BigInt(SMA_LEN);
}

function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const now = t as number;
  const o = BigInt(open);
  const k = BigInt(close);
  if (o === 0n || k === 0n) return HOLD;

  const s = assetState(asset as string);
  applyPending(s, now, o);

  // Record this candle, then value equity at its close.
  s.closes.push(k);
  if (s.closes.length > SMA_LEN) s.closes.shift();
  s.lastClose = k;

  const e = totalHoldings();
  if (e > equityPeak) equityPeak = e;

  // Drawdown brake: equity more than 4% below its peak.
  if (e * BigInt(BRAKE_DROP_DEN) < equityPeak * BigInt(BRAKE_DROP_NUM)) {
    brakeUntil = now + COOLDOWN_MS;
  }
  const braking = now < brakeUntil;

  // While braking, exit any position on its line and buy nothing.
  if (braking) {
    if (s.qty > 0n) {
      const qty = s.qty;
      s.pending = { side: 'sell', t: now, spend: qty };
      return `{"action":"sell","pct":${SELL_PCT}}\n`;
    }
    return HOLD;
  }

  const avg = sma(s);
  if (avg === null) return HOLD;

  // Trend signal with a 1.0% band around the moving average.
  const up = k * BigInt(BAND_DEN) > avg * BigInt(BAND_DEN + BAND_NUM);
  const down = k * BigInt(BAND_DEN) < avg * BigInt(BAND_DEN - BAND_NUM);

  if (up && s.qty === 0n && s.pending === null) {
    const spend = (e * BigInt(BUY_PCT)) / 100n;
    const free = btcBalance - pendingBuySpend;
    if (spend > 0n && spend <= free) {
      pendingBuySpend += spend;
      s.pending = { side: 'buy', t: now, spend };
      return `{"action":"buy","pct":${BUY_PCT}}\n`;
    }
    // Not enough free BTC for 25%: try the 20% minimum.
    const spend20 = (e * 20n) / 100n;
    if (spend20 > 0n && spend20 <= free) {
      pendingBuySpend += spend20;
      s.pending = { side: 'buy', t: now, spend: spend20 };
      return '{"action":"buy","pct":20}\n';
    }
    return HOLD;
  }

  if (down && s.qty > 0n && s.pending === null) {
    s.pending = { side: 'sell', t: now, spend: s.qty };
    return `{"action":"sell","pct":${SELL_PCT}}\n`;
  }

  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  const out = decide(line);
  if (!process.stdout.write(out)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}

# Strategy — BTC Ledger bot

## Idea in one paragraph

A simple, robust trend follower on the three BTC-quoted ratios (ETH/BTC,
SOL/BTC, RAY/BTC) with a hard drawdown brake. The score is
final BTC × (1 − worst drawdown), so a gain that costs a deep drawdown is
worth less than a smaller, steadier gain. The bot therefore trades small,
only with the trend, always keeps at least a quarter of its holdings in BTC,
and liquidates everything the moment its own equity falls 4% below its peak.

## Rules

1. **Trend signal (per asset).** Keep the last 24 closes (6 hours) and their
   simple moving average. The close must sit more than 1.0% above the
   average to count as an uptrend, more than 1.0% below it to count as a
   downtrend. The 1.0% band is well wider than the 0.3% fee, so a signal has
   to clear the round-trip cost before the bot acts, and it keeps the bot out
   of flat, noisy chop. (First version used a 16-candle average and a 0.5%
   band; on the practice window it traded 31 times and paid 0.025 BTC in
   fees against a 0.006 BTC gain, so the band was widened and the average
   lengthened to cut whipsaw trades rather than chase the practice moves.)
2. **Entries.** On an uptrend, when the bot holds none of that asset, it
   buys 25% of its estimated total holdings (20% if 25% does not fit the
   free BTC balance). At most one position per asset, so at most 75% of
   holdings is ever invested and at least 25% always stays in BTC.
3. **Exits.** On a downtrend it sells the whole position (100%). No
   profit target, no stop per trade: the trend and the brake do the work.
4. **Drawdown brake.** The bot keeps its own exact ledger — BTC balance
   plus positions valued at latest closes, with fills modelled exactly as
   the rules state (next candle's open, 0.3% fee). If estimated equity
   falls more than 4% below its peak, it sells every position and buys
   nothing for the next 12 hours.
5. **Warm-up.** No trades until 24 closes of an asset have been seen, so
   the average is a real 6-hour average, not a partial one.

## Why this shape, and what it deliberately avoids

- The final window (2026-12-11 to 2026-12-14) is future, unseen data. The
  practice window is only a sanity check, not something to fit. So there
  are no fitted thresholds beyond the round numbers above (24 candles,
  1.0%, 25%, 4%, 12 hours), no per-asset parameters, and no use of high/low
  or volume (volume is always 0; high/low are widened ratio extremes).
- Fills lag one candle (an order fills at the next candle's open), so the
  signal is deliberately slow (6-hour average) rather than a one-candle
  flip: a fast signal would mostly trade on stale prices.
- Determinism: integer (BigInt) arithmetic only, no wall clock, no random
  numbers, no network, no state outside the process. The same candles
  always produce the same decisions.

## Risks

- A sideways market with repeated 0.5% whipsaws around the average would
  bleed the 0.3% fee per trade. The band and the slow average limit this,
  but cannot remove it.
- A sharp gap move against a position costs up to the brake's 4% before
  the bot exits; the brake caps the damage rather than preventing it.
- Holding 25%+ in BTC at all times caps upside if all three alts trend up
  together for the whole window.

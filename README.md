[![make.fun competition](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/afgcdfhvcfghvc-hub/makefun-btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/afgcdfhvcfghvc-hub/makefun-btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# makefun-btc-ledger

A trading bot for the make.fun competition **BTC Ledger: Trade 14 assets,
keep the most** (`u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4`).

The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY
against BTC on 15-minute candles, scored on final BTC × (1 − worst
drawdown).

## Strategy

Simple trend following with a drawdown brake — see [STRATEGY.md](STRATEGY.md):

- Buy 25% of holdings when an asset's close is >1.0% above its 24-candle
  (6-hour) moving average; sell the whole position when it drops >1.0%
  below it.
- At most 75% invested, so at least 25% always stays in BTC.
- If estimated equity falls more than 4% below its peak, sell everything
  and pause buying for 12 hours.

## Run

```sh
node main.ts
```

Reads one JSON candle line per line on stdin, answers each with one JSON
decision line on stdout, exits when stdin closes. Node 22+, standard
library only, fully deterministic (integer arithmetic, no clock, no
randomness, no network).

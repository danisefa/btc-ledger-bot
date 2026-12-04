# BTC Ledger trend bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/danisefa/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/danisefa/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A deterministic EMA/momentum trend bot that trades ETH, SOL and RAY against BTC,
keeping the most BTC. Built for the [BTC Ledger: Trade 14 Assets, Keep the Most
BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
bounty on [make.fun](https://make.fun) ($50 in USDC).

## How it works

The harness sends one JSON candle line per asset per 15-minute step (ETH, SOL,
RAY, in that order) on stdin, with prices as decimal integer strings in pBTC.
The bot answers each line with exactly one JSON decision: `hold`, or `buy` /
`sell` with a whole percent (20–100). It rides clear per-asset uptrends versus
BTC (fast EMA 6 over slow EMA 32, 0.30% entry gap), buys 30% of holdings,
exits on trend reversal or a 1% stop-loss, and cuts all exposure when equity
falls 1.5% below its peak. No randomness, no network, no external files —
same candles, same decisions, every run. See [STRATEGY.md](STRATEGY.md).

Practice-window score (grade-local, 288 steps, 2026-12-01–2026-12-04):
**978,548,614,538 pBTC** (final 1.0030 BTC, worst drawdown 2.44%, 27 trades).

## Run

Requires Node 22:

```sh
node main.ts
```

The bot reads candle lines on stdin and writes one decision per line on stdout.

## Referral

New to make.fun? Sign up with referral code `d1pmpsvj`:
https://make.fun/r/d1pmpsvj

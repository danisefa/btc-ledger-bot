# BTC Ledger trend bot — Strategy

## Goal

Keep the most BTC. The score is final BTC × (1 − worst drawdown), so avoiding
drawdowns matters as much as gaining: a trade that wins 2% but costs a 3%
drawdown along the way loses score. The bot therefore trades only clear
per-asset trends versus BTC, exits fast when a trend turns, and cuts all
exposure when total equity drops 1.5% below its peak.

## Inputs

One JSON candle line per asset per 15-minute step, in the order ETH, SOL, RAY.
Each line carries the asset's open/high/low/close as decimal integer strings in
pBTC per whole unit (BTC itself is never sent; BTC is always 1). Only open and
close matter for fills and marking; high/low are ignored. Volume is always "0".

## State (per asset)

- Fast EMA (span 6 steps ≈ 1.5 h) and slow EMA (span 32 steps ≈ 8 h) of the
  close, computed with exact BigInt fixed-point arithmetic.
- Position size in 10^-12 units and cost basis (the fill open of the last buy).
- Pending orders: a buy or sell decided on one step fills at the open of the
  asset's next candle, so the bot settles pending orders at the start of the
  asset's next line before deciding.

## Decisions

- **Warmup:** hold until 32 closes have been seen for an asset, so both EMAs
  are meaningful.
- **Enter (flat):** buy 30% of total holdings when fast EMA exceeds slow EMA
  by at least 0.30% and no drawdown guard is latched. If the BTC balance
  cannot fund the full 30%, buy the largest whole percent it can fund
  (minimum 20%, the protocol minimum); otherwise hold. No pyramiding: a
  second buy is never placed while a position in that asset is open.
  After any exit, the asset cannot be re-bought for 8 steps (cooldown),
  so a whipsaw exit is not immediately re-entered.
- **Exit (holding):** sell 100% (the whole position) when any of these is true:
  - the global drawdown guard is latched;
  - the close is 1% below the position's cost basis (stop-loss);
  - fast EMA falls below slow EMA (trend reversal).
- **Drawdown guard:** equity is the BTC balance plus every position valued at
  its latest close. If equity falls 1.5% below its running peak, the guard
  latches and every position is sold on its asset's next line. Once flat, the
  peak resets to current equity and the guard clears, so the bot can trade
  again from the new baseline instead of sitting out the rest of the window.

## Why this shape

- The final window is only 288 steps and the bot cannot short: in a falling
  market the best position is BTC itself, so the bot spends most of its time
  flat and only rides uptrends that are already established.
- Fixed 30% sizing keeps any single trade from dominating equity, and the
  0.3% fee per trade makes whipsaw entries expensive, which is why entry
  needs a 0.30% EMA gap and exit is immediate on reversal or stop-loss.
- Everything is deterministic: same candles, same decisions, every run.
  No randomness, no clock, no network, no external files.

## Limits respected

- Exactly one JSON decision per line, `pct` a whole number 20–100.
- At least one filled trade is made whenever a trend appears, so the entry is
  prize-eligible (a never-trading entry ranks below every entry that traded).
- Orders decided on the last step never fill; the bot does not rely on them.

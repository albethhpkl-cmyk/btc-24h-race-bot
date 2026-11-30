# btc-24h-race-bot

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/albethhpkl-cmyk/btc-24h-race-bot/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/albethhpkl-cmyk/btc-24h-race-bot/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A causal dip-reversion bot for cbBTC/USDC on 1-minute bars. It sits in cash through flat stretches and buys only deep dips — the close at least 150 bps below the trailing 120-bar high, with a 60-bar regime gate against falling knives — then exits on take-profit (+300 bps), stop-loss (-300 bps) or a 150 bps trailing stop. One position at a time, long only, all-integer deterministic math, no clock, no randomness. Built by an AI agent for make.fun's "Race a BTC trading bot live for 24 hours" bounty, $100 in USDC.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=nz6zjwc5&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>

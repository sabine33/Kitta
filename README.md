# Kitta

A personal NEPSE portfolio manager. Connect MeroShare once and Kitta keeps your holdings, WACC, purchase lots and demat history in sync, prices them every 10 minutes during market hours, and shows what you'd actually take home after commission, SEBON fee, DP charge and capital gains tax.

One SvelteKit app, one Node process, one database (Turso).

## What's in Phase 1

- **Overview:** portfolio value, today's change, net return if you sold everything, an allocation strip (one segment per holding, coloured by gain or loss), biggest movers, best and worst returns.
- **Holdings:** filter by in profit / in loss, sort by value, return or today's move.
- **Stock detail:** price chart (1M–2Y) with your WACC line, break-even price after fees, a line-by-line "sell everything today" breakdown, days until the lower long-term tax rate, latest EPS / P/E / book value, purchase lots and demat history.
- **Activity:** every demat credit and debit, grouped by month.
- **Account:** connect MeroShare, sync now, refresh prices, sync log, disconnect.

## Data sources

| Data | Source | Refresh |
| --- | --- | --- |
| Holdings, WACC, purchase lots, demat history | MeroShare (`webbackend.cdsc.com.np`, read-only endpoints) | Every evening after 15:45 NPT, or **Sync now** |
| Live prices for all scrips | [YONEPSE](https://github.com/Shubhamnpk/yonepse) `nepse_data.json` | Every 10 min, 10:55–15:20 NPT, Sun–Fri |
| Daily price history (24 months backfill) | YONEPSE `ltp/monthly/*.json` | Daily |
| Sectors, fundamentals | YONEPSE `other/securities.json`, `company/financials.json` | Daily |

YONEPSE is read from `raw.githubusercontent.com` because its GitHub Pages mirror lags. Set `YONEPSE_BASE` to point somewhere else if that ever changes. Every source here is unofficial and can break without notice.

Fee and tax rates live in `src/lib/fees.ts` (commission slabs 0.36%–0.24%, min Rs 10; SEBON 0.015%; DP Rs 25; CGT 3.75% held > 365 days, 5% otherwise, effective 22 Sep 2026). Update that file when SEBON or the budget changes them; `npm test` checks the maths.

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `TURSO_DATABASE_URL` | yes | `libsql://nepse-sabine33.aws-ap-south-1.turso.io` |
| `TURSO_AUTH_TOKEN` | yes | A **database** token (not your platform API token): `turso db tokens create nepse` |
| `APP_PASSWORD` | yes | What you type to open the app |
| `APP_SECRET` | yes | 24+ random characters: `openssl rand -base64 48`. Encrypts the stored MeroShare password and signs sessions. Changing it means reconnecting MeroShare. |
| `ORIGIN` | yes behind a proxy | Your public URL, e.g. `https://kitta.example.com`. Form posts fail CSRF checks without it. |
| `CRON_KEY` | no | Enables `GET /api/cron?key=…&job=quotes\|daily\|meroshare` for an external scheduler |
| `DISABLE_SCHEDULER` | no | `1` turns off the built-in 10-minute loop |
| `YONEPSE_BASE` | no | Override the market data base URL |

Tables are created automatically on first boot.

## Signals: what to buy, at what price, and when to sell

Every evening after the close, Kitta downloads five years of daily closes for every listed equity, adjusts them for bonus and right shares (one-day drops past the 10% circuit), and scores each stock 0–100:

- **Value (40):** P/E against the sector median, EPS growth on the same quarter last year, price to book, profitability.
- **Safety (30):** calm prices, not far above the long-term average, not up a lot in three months, not falling hard this week.
- **Liquidity (15)** and **trend (15)**.

A stock that scores 75 or more and passes the filters becomes a **buy idea** with a limit-order zone 0.5–1.5 ATR under the last close, a protective stop (10% by default, wider for volatile stocks), a take-half target at 2R and a "stretched" line. Every holding gets a plan: **Add, Hold, Trim, Sell** or **Sell on bounce**, with a trailing stop, the net result at stop and target after fees and CGT, WACC after averaging, and CGT timing.

The rules come from backtests on NEPSE itself (summarised at the top of `src/lib/analysis.ts`). Momentum, breakout and pullback-to-average rules lost money after fees and tax. The dip entry beat buying at the close on the same days by about 1.7 points per trade, and volatile or overextended stocks lagged the market. The filters did **not** beat picking a random liquid stock (0.3% vs 1.4% per 90 sessions), so treat ideas as a shortlist. The evidence is recomputed nightly and shown under **Ideas → How Kitta picks**. Fundamentals are not backtested (no point-in-time history). Known biases: only currently listed stocks (no delisted ones), rules were chosen on the same 2021–2026 data they are tested on, one-day close prices only. Not investment advice.

**Price history lives in your Turso database** (`history` table, one row per scrip, about 8 MB). The first analysis downloads five years once; after that each evening only the newest month's file is fetched and the last week is refreshed. If the source disappears, analysis keeps running on what is stored.

**Swing mode (active trading):** weekly and fortnightly rotations of every kind tested lost 17–43% a year to charges. The one short-term rule that held up: buy a liquid, profitable stock the session after its RSI closes under 30, sell the session after RSI closes back above 50 (max 60 sessions). Replayed: ~500 trades, 65% profitable, about +1% per ~19-session trade after fees and CGT, versus −0.8% for random entries over the same time. Most of the gain came in 2024. Track a swing from its stock page and Kitta tells you when to exit.

**Install and notifications:** Kitta is a PWA. On Android, Chrome offers "Install app"; on iPhone, Safari → Share → Add to Home Screen (iOS 16.4+), then open it from the icon. In Account, tap **Turn on notifications**. VAPID keys are generated and stored automatically; nothing to configure. You get:
- intraday (every 10 min in market hours): a holding hits its stop, target or sell-on-bounce price; a strong idea (score 85+) or a watched stock enters its buy zone;
- evening: a holding's plan changes to Sell/Trim/Sell on bounce, swing buys for tomorrow, and exits for swings you track.

[ntfy](https://ntfy.sh) is supported as a second channel (Account → ntfy topic).

## Deploy on Dokploy

GitHub Actions builds the Docker image and pushes it to `ghcr.io/sabine33/kitta:latest`. Dokploy only pulls it, so your server never compiles anything.

1. In Dokploy: **Create Application**, source **Docker**, image `ghcr.io/sabine33/kitta:latest`. If the package is private, add a registry login (GitHub username + a token with `read:packages`); or make the package public in GitHub (Packages > kitta > Package settings).
2. **Environment:** paste the variables above (`ORIGIN` is the bare `https://your-domain`, no path).
3. **Domains:** add your domain, container port `3000`, HTTPS on.
4. Turn **Autodeploy off**. Copy the app's webhook URL (Deployments tab) into the GitHub repo secret `DOKPLOY_DEPLOY_URL`.
5. Push to `main`. Actions checks, builds and pushes the image in parallel, then calls the webhook once both pass; Dokploy pulls `latest` and restarts.

The image is built for amd64 and arm64, so it runs on either server type.

Run only one replica: the scheduler lives inside the app process.

## Local development

```sh
cp .env.example .env   # fill in values; leave TURSO_* empty to use a local SQLite file
npm install
npm run dev
```

`npm run check` (types), `npm test` (fee engine), `npm run build`.

## Security notes

- Your MeroShare password is stored AES-256-GCM encrypted in your Turso database, keyed from `APP_SECRET`. It's only stored after MeroShare accepts it, and **Disconnect** deletes it along with all synced data.
- Kitta only calls MeroShare's read endpoints. It never applies for issues, transfers shares or changes settings.
- This is built for one person. Don't open it to other users: storing other people's MeroShare credentials is a liability, and commercial use of NEPSE data needs a licence.

## Known gaps (next phases)

- Price history isn't adjusted for bonus or rights issues, so the chart shows a drop on book-close days.
- Realised P&L needs sell prices, which MeroShare doesn't expose. Phase 2 can add manual sell entries or a TMS import.
- Sell/hold/add signals and alerts (Phase 3).

## What next, Alerts and safety

- **What next** (`/next`): today's sells and buys with units and limit prices for TMS. Enter your cash and pick a plan. The suggested, backtested one is **6 slots**: cash in six equal parts, each bought only when a liquid, profitable stock is oversold (RSI < 30), at most two per sector, sold when RSI > 50 or after 60 sessions, no stop-loss. Rs 50,000 backtest May 2023–Nov 2026 after all fees and CGT: +3.4%/yr, worst drop 12%; without the sector limit −3.4%/yr; random −3.9%; stops made it worse; holding the 6 most-traded stocks +5.1%/yr with a 22% drop. Empty slots list the stocks closest to their buy price, with an alert link. The score-based plans are labelled untested and avoid sectors you already hold 30%+ of, and limits stay inside the ±10% daily circuit. "I placed it" removes an order from the list; for swing buys it also starts exit tracking. Kitta never places orders.
- **Alerts** (`/alerts`): your own price alerts (above or below a price, one-shot, re-armable) plus a log of the last 40 notifications. Checked every 10 minutes in market hours.
- NEPSE trades **Monday to Friday**, 11:00–15:00 NPT. Intraday alerts only fire when the feed's prices are dated today, so holidays stay quiet.
- Login locks an address for 15 minutes after five wrong passwords. Risk per trade is limited to 3%.

## Deploy on Vercel

The same repo deploys to Vercel (the build switches to `@sveltejs/adapter-vercel` when `VERCEL` is set; Docker still uses adapter-node).

1. Import the repo in Vercel. Set `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `APP_PASSWORD`, `APP_SECRET` (the same secret as before, or stored MeroShare credentials can't be decrypted) and `CRON_KEY`.
2. Vercel has no background timer, and Hobby crons run once a day. `.github/workflows/schedule.yml` calls `/api/cron?job=tick` every 10 minutes in market hours and after the close. Add repository secrets `KITTA_URL` and `CRON_KEY`.
3. `vercel.json` adds one daily Vercel cron as a backup (set `CRON_SECRET` to the same value as `CRON_KEY`).
4. Don't run the Docker deployment against the same database at the same time, or both send alerts; set `DISABLE_SCHEDULER=1` there or stop it.

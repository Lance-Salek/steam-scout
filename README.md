# Steam Scout

**Live demo: [steam-scout-one.vercel.app](https://steam-scout-one.vercel.app)**

A web app for finding Steam games worth buying. Search any game to see its Steam and Metacritic scores, a summary of what players say, live and historical player counts, and similar games. Save games to a wishlist and get a Discord message when one goes on sale. An advisor recommends games from a short questionnaire or a plain-language description.

![Home page](docs/home.jpg)

| Game page                                                 | Advisor                                |
| --------------------------------------------------------- | -------------------------------------- |
| ![Game page](docs/game.jpg)                               | ![Advisor](docs/advisor.jpg)           |
| ![Review summary and player chart](docs/game-details.jpg) | ![Search suggestions](docs/search.jpg) |

## Features

- **Search** with instant suggestions as you type, keyboard navigation (`/` to focus, arrow keys, Enter), recently viewed games, and support for pasting a Steam store link or app ID. Results rank the base game above its soundtrack and DLC.
- **Game pages** with price and discount (including when the sale ends), Steam review score, Metacritic score, description, genres, tags, screenshots and features.
- **Review consensus**: a short verdict plus what players praise and complain about, written by Claude from the most helpful positive and negative reviews.
- **Player counts**: the live count and a chart over 48 hours, 7 days, 30 days, 1 year or all time, with a table view.
- **Price history**: a chart of the game's Steam price over time, recorded daily for every game people view or wishlist, with the lowest price seen, the all-time low across stores (with its date), and a badge when today's price matches it.
- **User reviews** sortable by most helpful or most recent and filterable to positive or negative, with paging.
- **Related games** from Steam's own "More like this" recommendations.
- **Home page** with the best current deals on well-reviewed popular games (flagging all-time lowest prices), the most played games right now, and your wishlist with sale items first.
- **Accounts and wishlist**: email and password sign-up, a wishlist stored on the server, sorting by discount, price or rating.
- **Discord sale alerts**: link a Discord account to get DMs from a bot, or paste a channel webhook. A scheduled job checks prices (hourly when self-hosted, daily on Vercel's free plan) and sends one alert per sale, plus another if the price drops further.
- **Game advisor**: a guided questionnaire (genres, gameplay, solo or multiplayer, pace, budget, favourite games) or free-text chat with follow-ups like "cheaper ones" or "more like the first one".

Every feature works without API keys. Without an Anthropic key, review summaries come from keyword analysis and the advisor matches Steam tags. Without Discord app credentials, alerts go through a webhook.

## Tech stack

| Layer     | Choice                                                                                    |
| --------- | ----------------------------------------------------------------------------------------- |
| Front end | React 19, TypeScript, Vite, React Router, TanStack Query, Recharts, CSS Modules           |
| Back end  | Node.js, Express 5, TypeScript, Zod validation                                            |
| Database  | SQLite through libSQL: a local file in development, a hosted Turso database in production |
| Hosting   | Vercel (static front end, one serverless function, Vercel Cron), or any Node.js host      |
| AI        | Claude API through the official Anthropic SDK, with structured (schema-validated) output  |
| Testing   | Vitest and Supertest                                                                      |

## Getting started

Requires Node.js 20.19 or newer.

```bash
npm install
cp .env.example .env     # optional: add API keys here
npm run dev
```

Open http://localhost:5173. `npm run dev` starts the API on port 4000 and the Vite dev server on port 5173, which forwards `/api` requests to the API. The SQLite database is created automatically at `server/data/steam-scout.db`.

### Scripts

| Command             | What it does                                                                    |
| ------------------- | ------------------------------------------------------------------------------- |
| `npm run dev`       | API and front end with hot reload                                               |
| `npm test`          | Server unit and integration tests                                               |
| `npm run typecheck` | TypeScript checks for both packages                                             |
| `npm run format`    | Prettier over the whole repo                                                    |
| `npm run build`     | Builds the client into `client/dist` and compiles the server into `server/dist` |
| `npm start`         | Runs the compiled server, which also serves the built client                    |

## Deploying to Vercel

The repo is set up for Vercel with no code changes: [vercel.json](vercel.json) builds both packages, serves the React app from Vercel's CDN, sends every `/api/*` request to one serverless function ([api/index.js](api/index.js)), and schedules the background tasks with Vercel Cron. Vercel functions have no persistent disk, so the database is a hosted [Turso](https://turso.tech) (libSQL) database instead of a local file. Turso's free tier is plenty for this app.

1. **Push the repo to GitHub** (or GitLab or Bitbucket).
2. **Create the database.** Either add the Turso integration from the Vercel Marketplace, which creates a database and sets `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for you, or use the [Turso CLI](https://docs.turso.tech/cli/introduction):
   ```bash
   turso db create steam-scout
   turso db show steam-scout --url      # use as DATABASE_URL
   turso db tokens create steam-scout   # use as DATABASE_AUTH_TOKEN
   ```
   The tables are created automatically on the first request.
3. **Import the repo in Vercel** (Add New → Project). Leave the framework preset as "Other" and the root directory as the repo root; the build settings come from `vercel.json`.
4. **Set environment variables** in Project Settings → Environment Variables:

   | Variable                              | Required | Value                                                                                 |
   | ------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
   | `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | Yes      | From step 2 (not needed if the Turso integration set its own variables)               |
   | `CRON_SECRET`                         | Yes      | A long random string, e.g. the output of `node -e "console.log(crypto.randomUUID())"` |
   | `ANTHROPIC_API_KEY`                   | No       | Turns on the AI features                                                              |
   | `DISCORD_*`                           | No       | See [Setting up Discord alerts](#setting-up-discord-alerts)                           |
   | `PUBLIC_URL`                          | No       | Only if you use a custom domain; defaults to the project's `*.vercel.app` domain      |

5. **Deploy.** Open the site, make an account and wishlist a game to check the database is connected.

**Scheduled tasks.** Vercel calls `/api/cron/run` daily at 18:15 UTC, shortly after Steam's daily and weekly sales start. That one request checks wishlists and sends sale alerts, records today's price for every tracked game, takes player-count snapshots, and clears out expired sessions. Vercel's free Hobby plan only allows daily cron jobs; on a Pro plan, change the schedule in `vercel.json` to `"0 * * * *"` for hourly alerts. To run the tasks by hand:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://your-app.vercel.app/api/cron/run
```

### Self-hosting

```bash
npm run build
NODE_ENV=production PUBLIC_URL=https://your-domain.example npm start
```

The server listens on `PORT` (or 4000), serves both the API and the React app from one process, and runs the scheduled tasks itself every hour. It uses the local SQLite file unless `DATABASE_URL` is set.

## Configuration

All settings are environment variables, read from `.env` in the project root. See [.env.example](.env.example) for the full list.

| Variable                                     | Purpose                                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| `PUBLIC_URL`                                 | Address users open the site at. Used for OAuth redirects and links in Discord messages. |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN`        | A Turso database. Without them, a local SQLite file is used.                            |
| `CRON_SECRET`                                | Token Vercel Cron sends to `/api/cron/run`. Required for scheduled tasks on Vercel.     |
| `ANTHROPIC_API_KEY`                          | Turns on Claude review summaries and the conversational advisor.                        |
| `ANTHROPIC_MODEL`                            | Defaults to `claude-opus-5-5`.                                                          |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | Turn on "Connect Discord" (OAuth2).                                                     |
| `DISCORD_BOT_TOKEN`                          | Lets the bot send alert DMs to linked users.                                            |
| `DISCORD_GUILD_ID`                           | Server the bot is in. Linked users are added to it so the bot is allowed to DM them.    |
| `PRICE_CHECK_INTERVAL_MINUTES`               | How often a self-hosted server runs the scheduled tasks. Default 60.                    |

### Setting up Discord alerts

Webhook alerts need no setup on the server: in Discord, open a channel's settings, go to **Integrations → Webhooks**, create a webhook, and paste its URL on the Account page.

For direct messages:

1. Create an application at the [Discord Developer Portal](https://discord.com/developers/applications).
2. Under **OAuth2**, copy the client ID and secret, and add `<PUBLIC_URL>/api/discord/callback` as a redirect (for local development, `http://localhost:5173/api/discord/callback`).
3. Under **Bot**, reset and copy the token.
4. Discord only lets a bot DM people it shares a server with. Create a server (or use an existing one), invite the bot with the **Create Instant Invite** permission, and put the server's ID in `DISCORD_GUILD_ID`. When someone links their account, the app adds them to that server.
5. Set the four `DISCORD_*` variables and restart. Users can then press **Connect Discord** on the Account page and **Send a test message** to confirm it works.

## How it works

```mermaid
flowchart LR
  Browser["React app<br/>(static files on Vercel's CDN)"] -->|/api| API["Express API<br/>(one Vercel function)"]
  API --> DB[("libSQL / Turso<br/>users, sessions, wishlist,<br/>alerts, summaries, rate limits,<br/>player and price snapshots")]
  API --> Cache["In-memory TTL cache"]
  Cache --> Steam["Steam store and Web API"]
  Cache --> SC["SteamCharts"]
  Cache --> CS["CheapShark"]
  API --> Claude["Claude API"]
  Cron["Vercel Cron, daily"] -->|/api/cron/run| Jobs["Scheduled tasks<br/>(sale alerts, price recording,<br/>player snapshots)"]
  Jobs --> DB
  Jobs --> Cache
  Jobs --> Discord["Discord<br/>(bot DM or webhook)"]
```

The browser only talks to this app's API. The API combines several public data sources, caches each response in memory for a period suited to how often it changes (search results for 10 minutes, tag names for a day), and keeps user data in the database. Concurrent requests for the same uncached item share one upstream call. The in-memory cache lives as long as a function instance stays warm, so it saves upstream calls on Vercel too, just less of them than on a long-running server.

### Where the data comes from

| Data                                                                  | Source                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Search                                                                | Steam store search (`/api/storesearch`)                                               |
| Name, artwork, price, discount end date, review score, tags (batched) | Steam Web API `IStoreBrowseService/GetItems`                                          |
| Description, genres, developers, screenshots, Metacritic score        | Steam `appdetails`                                                                    |
| User reviews and review samples                                       | Steam `ajaxappreviews` (the endpoint the store's own review widget uses)              |
| Current players, most played games                                    | Steam Web API `GetNumberOfCurrentPlayers`, `GetMostPlayedGames`                       |
| Player history                                                        | SteamCharts chart data, falling back to the app's own hourly snapshots                |
| Related games                                                         | Steam's "More like this" panel, falling back to a store search on the game's top tags |
| Price history                                                         | Recorded daily by this app (see Design decisions)                                     |
| Deals and all-time low prices                                         | CheapShark                                                                            |

None of these need an API key. The Metacritic score is the one Steam publishes on each store page; games without one show "No critic score listed".

## Code tour

```
steam-scout/
├── vercel.json              Build, routing, security headers and cron schedule for Vercel
├── api/index.js             The Vercel function: re-exports the compiled server handler
├── shared/                  Types and constants used by both server and client
│   ├── types.ts             Every API response shape
│   └── advisorOptions.ts    Advisor questionnaire choices (they are Steam tag names)
├── server/
│   ├── src/
│   │   ├── index.ts         Long-running entry point (dev, self-hosting): DB, HTTP server, task timer
│   │   ├── serverless.ts    Vercel entry point: builds the app once per function instance
│   │   ├── app.ts           Express app: security headers, JSON parsing, sessions, routers, static client
│   │   ├── config.ts        Reads and validates environment variables with Zod
│   │   ├── middleware.ts    Session loading, CSRF origin check, validation helper, error handler
│   │   ├── db/
│   │   │   ├── index.ts         Opens a local file or a Turso database and applies migrations
│   │   │   ├── migrations.ts    Append-only schema versions, recorded in a schema_migrations table
│   │   │   └── repositories.ts  Every SQL statement, behind typed async functions
│   │   ├── lib/
│   │   │   ├── cache.ts     TTL + LRU cache with in-flight request sharing
│   │   │   ├── http.ts      fetch wrapper with timeouts, retries and backoff
│   │   │   ├── rateLimit.ts Rate limiting with counters in the database, shared by all instances
│   │   │   ├── text.ts      HTML-to-text, BBCode stripping, entity decoding, title normalization
│   │   │   └── errors.ts    HttpError and UpstreamError
│   │   ├── services/
│   │   │   ├── steam.ts            Steam endpoints and mapping raw responses to app types
│   │   │   ├── games.ts            Search ranking, game detail, player history, related games, home feed
│   │   │   ├── steamcharts.ts      Player history
│   │   │   ├── cheapshark.ts       Deals and historical lows
│   │   │   ├── tagSearch.ts        Tag-filtered store search that relaxes the filter when it's too narrow
│   │   │   ├── ai.ts               One Claude call with a Zod output schema and refusal fallback
│   │   │   ├── reviewConsensus.ts  Claude summary of reviews, or keyword analysis without a key
│   │   │   ├── recommender.ts      Advisor: Claude picks checked against Steam, or tag matching
│   │   │   ├── auth.ts             bcrypt password hashing and session tokens
│   │   │   ├── discord.ts          OAuth2, bot DMs, webhooks, alert message layout
│   │   │   └── notifier.ts         Chooses DM or webhook for a user and sends
│   │   ├── jobs/
│   │   │   ├── priceAlerts.ts  The sale-alert rule and the wishlist price check
│   │   │   ├── tasks.ts        All scheduled work: alerts, price recording, player snapshots, cleanup
│   │   │   └── scheduler.ts    Runs the tasks on a timer when self-hosted
│   │   └── routes/          games, account, wishlist, discord, advisor, cron
│   └── test/                Unit tests for the pure logic; API and task tests with an in-memory DB
└── client/
    └── src/
        ├── main.tsx         React root, React Query client, router
        ├── App.tsx          Routes, with every page except Home loaded on demand
        ├── api/client.ts    Typed wrapper for every API endpoint
        ├── hooks/           Session and wishlist state (with optimistic updates), debouncing, page titles
        ├── lib/             Number, price and date formatting; safe localStorage
        ├── components/      Layout, SearchBar, GameCard, PriceTag, PlayerChart, PriceHistoryChart, ReviewList, ...
        ├── pages/           Home, Search, Game, Wishlist, Account, Advisor
        └── styles/global.css  Design tokens (colours, radii, type) and shared classes
```

### Design decisions

**Sale alerts fire once per sale.** Each wishlist row stores the sale price the user was last alerted about (`notified_price_cents`). The rule in [`priceAlerts.ts`](server/src/jobs/priceAlerts.ts) is a pure function with its own tests: alert when a game goes on sale, alert again only if the price drops further, and clear the marker when the sale ends so the next sale alerts again. Adding a game that is already on sale counts as already alerted, since the user can see the price. If a user has no Discord method set up yet, the marker is left alone so they still get the alert once they add one. Failed deliveries are retried on the next run and logged to the user's alert history at most once a day.

**AI output is checked against Steam.** The advisor asks Claude for game titles and reasons as structured JSON (a Zod schema passed to the SDK's `messages.parse`), then looks each title up on Steam. Titles that don't resolve, resolve to DLC or soundtracks, or exceed a stated budget are dropped, so every recommendation links to a real store page. Review summaries get the most helpful positive and negative reviews in equal numbers, along with the overall percentage so the model can weigh complaints correctly, and the prompt tells it to treat review text as data rather than instructions. Summaries are stored for three days. Both features fall back to the non-AI path if the API call fails.

**Steam's tag filter is used for the non-AI advisor.** Steam's store search accepts several tags at once and only returns games that have all of them. [`tagSearch.ts`](server/src/services/tagSearch.ts) drops the least important tag and retries when a combination returns too few games, and the recommender then reorders results by rating weighted by review count, so a 98% game with 500,000 reviews ranks above a 100% game with 12.

**Price history is recorded, not fetched.** Steam doesn't publish past prices, so the app records them itself. Every time it sees a game's price (on its page, the home page or a wishlist) it upserts one row per game per UTC day, and the scheduled task records today's price for every game that's wishlisted, featured on the home page, or was viewed in the last 60 days, so tracked games keep a continuous history even when nobody visits. The upsert keeps the lowest price seen that day, so a sale that starts in the afternoon still shows up. The chart draws these as a step line, with CheapShark's all-time low as a dashed reference line.

**Serverless without a rewrite.** The same Express app runs as a long-lived server locally and as a single Vercel function in production. Everything that assumed one long-running process was moved out of it. The database is libSQL, which reads a local SQLite file in development and talks to Turso over HTTP in production, so the function needs no native modules. Migrations use `CREATE ... IF NOT EXISTS` and a `schema_migrations` table, so two instances starting at once can't trip over each other. Rate-limit counters live in the database, because in-memory counters reset whenever a request lands on a fresh instance. Background timers became [tasks.ts](server/src/jobs/tasks.ts), which a timer runs when self-hosted and Vercel Cron runs through an authenticated endpoint.

**One batched request per page of cards.** Steam's `GetItems` endpoint returns names, artwork, prices, review scores and tags for up to 50 apps in one call. Each app is cached on its own, so the home page, wishlist, related games and advisor reuse each other's lookups.

**Security.** Passwords are hashed with bcrypt (cost 12). Sessions are random 256-bit tokens in an `HttpOnly`, `SameSite=Lax` cookie, and only their SHA-256 hash is stored, so a leaked database doesn't expose live sessions. State-changing requests from another origin are rejected. Login takes the same time whether or not the email exists. Auth, advisor, review-summary and Discord test endpoints are rate limited, with counters stored in the database so the limits hold across serverless instances. The cron endpoint only runs with Vercel's `CRON_SECRET` bearer token. Discord webhook URLs must match Discord's own domain, so the server can't be pointed at arbitrary hosts. The OAuth flow uses a random `state` value checked in constant time. Steam's HTML descriptions and BBCode reviews are converted to plain text on the server, so the client never renders third-party HTML. Both the self-hosted server and `vercel.json` send a Content Security Policy that only allows scripts from the site itself and images from Steam's CDN.

## API

All endpoints are under `/api`. Responses are JSON; errors are `{ "error": "message" }`.

| Method        | Path                                                                                | Description                                                     |
| ------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| GET           | `/config`                                                                           | Which optional features are turned on                           |
| GET           | `/home`                                                                             | Best deals and most played games                                |
| GET           | `/search?q=&extras=1`                                                               | Search; `extras=1` includes DLC and soundtracks                 |
| GET           | `/games/:appid`                                                                     | Full game detail                                                |
| GET           | `/games/:appid/players?range=48h\|7d\|30d\|1y\|all`                                 | Player history                                                  |
| GET           | `/games/:appid/prices`                                                              | Recorded price history and the all-time low                     |
| GET           | `/games/:appid/reviews?sort=helpful\|recent&filter=all\|positive\|negative&cursor=` | One page of reviews                                             |
| GET           | `/games/:appid/consensus`                                                           | Review summary (204 if there are too few reviews)               |
| GET           | `/games/:appid/related`                                                             | Similar games                                                   |
| POST          | `/advisor`                                                                          | `{ mode: "guided", answers }` or `{ mode: "chat", messages }`   |
| POST          | `/auth/register`, `/auth/login`, `/auth/logout`                                     | Sign up, sign in, sign out                                      |
| GET           | `/auth/me`                                                                          | The signed-in user, or `null`                                   |
| PATCH, DELETE | `/account`                                                                          | Update display name and alert setting, or delete the account    |
| GET           | `/wishlist`                                                                         | The user's wishlist with current prices                         |
| PUT, DELETE   | `/wishlist/:appid`                                                                  | Add or remove a game                                            |
| GET           | `/discord/connect`, `/discord/callback`                                             | Discord OAuth2 flow                                             |
| DELETE        | `/discord`                                                                          | Unlink Discord                                                  |
| PUT           | `/discord/webhook`                                                                  | Set or clear the webhook URL                                    |
| POST          | `/discord/test`                                                                     | Send a test alert                                               |
| GET           | `/notifications`                                                                    | Recent alerts and delivery status                               |
| GET           | `/cron/run`                                                                         | Runs the scheduled tasks (needs the `CRON_SECRET` bearer token) |

## Testing

```bash
npm test
```

- `logic.test.ts`: the sale-alert rule, search ranking, Steam response mapping, HTML and BBCode cleanup, keyword review analysis, advisor tag extraction and ranking, webhook URL validation, the cache.
- `api.test.ts`: sign-up, sign-in and sign-out, wishlist endpoints, the cross-origin check, and the full price-check job across a sale starting, deepening, ending and restarting, daily price recording, and the price history endpoint, using an in-memory database with Steam and Discord replaced by fakes.
- `tasks.test.ts`: the scheduled tasks (which games get their price recorded), the cron endpoint's authentication, and rate limits being shared between two app instances on one database.
- `advisor.test.ts`: the Claude advisor path with the model mocked: titles resolve to Steam games, soundtracks and unknown titles are dropped, and budgets are enforced even if the model ignores them.

## Limitations

- Prices are fetched for the US store in USD. CheapShark only reports USD, so supporting other regions would mean dropping or replacing the historical-low feature.
- Price history starts the first time a game's price is seen here, so a newly viewed game shows only today's price until the next days are recorded. Steam and CheapShark don't publish past prices. IsThereAnyDeal does, but its API terms don't allow apps that compete with it, which a deal tracker with sale alerts arguably would.
- SteamCharts doesn't track every game. For those, the chart starts empty and fills in from the app's own hourly snapshots of wishlisted games.
- Several data sources (`ajaxappreviews`, "More like this", SteamCharts) are public but undocumented, so Steam or SteamCharts could change them. Each failure is isolated: the rest of the page still loads, and related games fall back to a tag search.
- On Vercel's free plan, sale alerts go out once a day (after Steam's daily sale change) rather than hourly.
- The deployment setup was verified by running the built function behind a local copy of `vercel.json`'s routing and by validating `vercel.json` against Vercel's schema, not by deploying to a real Vercel account. Steam's public endpoints also haven't been tested from Vercel's servers, which could see stricter rate limits than a home connection.

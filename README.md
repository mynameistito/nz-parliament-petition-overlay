# NZ Parliament Petition Overlay

A forkable, transparent signature-count overlay for public petitions hosted on [petitions.parliament.nz](https://petitions.parliament.nz/). It runs on Cloudflare Workers and updates connected browser sources in real time.

## Set your petition

Set these two values in `wrangler.jsonc`:

```jsonc
"vars": {
  "PETITION_ID": "your-petition-id",
  "PETITION_TITLE": "Your petition title",
}
```

Use the petition ID from its Parliament URL. For example, in `https://petitions.parliament.nz/<id>?lang=en`, the ID is the path segment between `/` and `?`. The title appears next to the count and is also used by screen readers and browser tabs. The same ID is used for the API request, live-update coordinator, and stored history. You can change petitions later without mixing their saved counts.

This project currently supports the public New Zealand Parliament petitions API; it is not a general adapter for unrelated petition platforms.

## Run locally

Prerequisites: [Bun](https://bun.sh/) and a [Cloudflare account](https://dash.cloudflare.com/) for deployment. After setting your petition values:

```powershell
bun install
bun run cf-typegen
bun run db:migrate:local
bun run dev
```

Open `http://localhost:8787/` to preview the overlay. Add `?demo` to try the separate demo counter; open it in more than one tab to see demo updates sync. Local development uses Wrangler's local SQLite/D1 storage and does not write to your remote database.

Add the deployed Worker URL to OBS as a **Browser Source**. The page background is transparent. Append `?demo` to the URL to use the demo counter instead of the live petition count.

## Deploy to Cloudflare

Create a D1 database (this adds its ID to `wrangler.jsonc`), apply the schema, and deploy:

```powershell
bun run db:create
bun run db:migrate:remote
bun run deploy
```

The Worker uses a five-minute scheduled check while no viewers are connected, and polls every two seconds while an overlay is open. Database migrations and Durable Object bindings are declared in `wrangler.jsonc`.

## Endpoints

| Path | Purpose |
| --- | --- |
| `GET /` | Transparent live overlay; add `?demo` for the isolated demo counter. |
| `GET /ws` | WebSocket for live petition updates. |
| `GET /demo-ws` | WebSocket used by the demo counter. |
| `GET /api/current` | Latest successful count and most recent check. |
| `GET /api/history?limit=100` | Recent checks, newest first; `limit` can be 1–1,440. |
| `GET /health` | `200` when the most recent check succeeded within eight minutes; otherwise `503`. |

Responses are public and sent with `Cache-Control: no-store`.

## Checks

```powershell
bun run typecheck
bun run test
bun run check
```

## License

[MIT](LICENSE).

# @antsdata/n8n-nodes-antsdata

Official-style n8n community node for the [AntsData](https://antsdata.com/en/) REST v2 API.

## Included Nodes

- **AntsData** (`usableAsTool: true` for AI Agents)
  - **Endpoint**: 72 Scraper endpoints + 7 Google SERP endpoints, driven by the verified REST v2 schema (`nodes/AntsData/schema/antsdata-v2-schema.json`). Supports `Run and Wait` (default async + polling), `Submit Only`, and `Run Sync`.
  - **Run**: `Get Status`, `Get Result`, `Get Records` (paginated), and `Download` (`json` / `csv` / `excel`).
  - **Unlocker**: Fetch any URL as Markdown (`/v1/unlocker`).
  - **Account**: `Get Balance` (`/v1/account/balance`, free).
- **AntsData Trigger**
  - Receives webhook deliveries from async AntsData scraper runs (`X-Run-Id`), with optional Header Auth verification and automatic `/result` enrichment.
  - Note: Self-hosted n8n requires a publicly reachable `WEBHOOK_URL` to receive webhooks.

## Credentials

Create an **AntsData API** credential in n8n:

- **API Key**: Your `ants_...` key from the AntsData console.
- **Base URL**: Defaults to `https://api.antsdata.com`.

The credential test calls `GET /v1/account/balance` (free). Never commit real API keys; use `.env` locally (see `.env.example`).

## Development & Build

```bash
npm install
npm run build
```

## Important Behavior Notes

- **Async by default**: `Run and Wait` submits asynchronously and polls every 3s (configurable) to avoid n8n execution timeouts.
- **No automatic POST retries**: Only `GET` polling requests retry on `429`/`5xx`. `POST` submit requests are never retried automatically to prevent duplicate charges.
- **Budget guard**: Setting `Record Limit = 0` freezes your full available balance unless `Budget` is specified.
- **v2 field names**: All endpoint fields follow REST v2 naming (for example `productUrl`, `query`, `resultLimit`), not legacy v1 / MCP names.

## License

MIT

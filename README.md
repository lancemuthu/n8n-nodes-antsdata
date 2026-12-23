# @antsdata/n8n-nodes-antsdata

Official-style n8n community node for the [AntsData](https://antsdata.com/en/) REST v2 API.

Ready-to-import workflows that use this node: [n8n-workflows](https://github.com/lancemuthu/n8n-workflows).

## Included Nodes

- **AntsData** (`usableAsTool: true` for AI Agents)
  - **Endpoint**: 72 Scraper endpoints + 7 Google SERP endpoints, driven by the verified REST v2 schema (`nodes/AntsData/schema/antsdata-v2-schema.json`). Supports `Run and Wait` (default async + polling), `Submit Only`, and `Run Sync`. Fields, rules and prices per endpoint: [docs/endpoints.md](docs/endpoints.md).
  - **Run**: `Get Status`, `Get Result`, `Get Records` (paginated), and `Download` (`json` / `csv` / `excel`).
  - **Unlocker**: Fetch any URL as Markdown (`/v1/unlocker`).
  - **Account**: `Get Balance` (`/v1/account/balance`, free).
- **AntsData Trigger**
  - Receives webhook deliveries from async AntsData scraper runs (`X-Run-Id`), with optional Header Auth verification and automatic `/result` enrichment.
  - Note: Self-hosted n8n requires a publicly reachable `WEBHOOK_URL` to receive webhooks.

## Installation

The node is not published to npm yet. Build it and load it into a self-hosted n8n as a custom extension.

```bash
git clone https://github.com/lancemuthu/n8n-nodes-antsdata.git
cd n8n-nodes-antsdata
npm install
npm run build
```

**Docker Compose**: mount the folder and point n8n at it, then restart n8n.

```yaml
services:
  n8n:
    environment:
      - N8N_CUSTOM_EXTENSIONS=/home/node/.n8n/custom
    volumes:
      - ./n8n-nodes-antsdata:/home/node/.n8n/custom/n8n-nodes-antsdata:ro
```

**Without Docker**: set `N8N_CUSTOM_EXTENSIONS` to a folder that contains `n8n-nodes-antsdata` (with its `dist/` and `package.json`) and restart n8n.

After the restart, search for **AntsData** in the node panel. Nodes loaded this way have the type `CUSTOM.antsData`; after an npm install the type becomes `@antsdata/n8n-nodes-antsdata.antsData`. Run `npm run build` again and restart n8n after updating the code.

## Credentials

Create an **AntsData API** credential in n8n:

- **API Key**: Your `ants_...` key from the AntsData console.
- **Base URL**: Defaults to `https://api.antsdata.com`.

The credential test calls `GET /v1/account/balance` (free). Never commit real API keys; use `.env` locally (see `.env.example`).

## Costs and Budget

AntsData charges real money for every record returned. Before running a workflow on a schedule or over many items:

- **Price per endpoint**: scrapers cost $0.45–$2 per 1,000 records, and Google SERP costs $1 per 1,000 queries. The endpoint list in the node shows the price, and so does [docs/endpoints.md](docs/endpoints.md).
- **Set Record Limit**: add **Options → Record Limit** to cap the records per run. Without it, the endpoint's default limit applies (up to 100 records for many endpoints).
- **One node run per input item**: 100 input items means 100 runs. Test with a single item first.
- **Record Limit = 0 is dangerous**: it holds your full available balance unless **Budget** is also set. Use it only with Budget.
- **What is not charged**: failed targets, targets that return 0 records, and input errors (4003) are not charged. With partial success, only the successful records are charged.
- **Web Unlocker** has no fixed price: each page costs at least 1 credit ($0.0003). The exact cost depends on page size and anti-bot difficulty (up to 90 credits / $0.027 per page in our tests). A target page that returns 404 is still charged.
- **Duplicate charges**: submits are never retried automatically, so a network error cannot silently create a second paid run.
- Every result item includes `_billing.chargedCredits` (USD), so you can add up spend inside the workflow.

## Important Behavior Notes

- **Async by default**: `Run and Wait` submits asynchronously and polls every 3s (configurable) to avoid n8n execution timeouts.
- **No automatic POST retries**: Only `GET` polling requests retry on `429`/`5xx`. `POST` submit requests are never retried automatically to prevent duplicate charges.
- **v2 field names**: All endpoint fields follow REST v2 naming (for example `productUrl`, `query`, `resultLimit`), not legacy v1 / MCP names.

Errors and how to fix them: [docs/troubleshooting.md](docs/troubleshooting.md).

## Development

```bash
npm install
npm run build
npm run docs    # regenerate docs/endpoints.md from the schema
```

### Live smoke test

`npm run smoke` runs every endpoint once through the compiled node with `recordLimit: 1`, using the inputs in `test/fixtures.json`. It spends real credits (about $0.12 for all 79 endpoints) and writes `test/smoke-report.json`.

```bash
ANTSDATA_API_KEY=ants_... npm run smoke             # all endpoints
ANTSDATA_API_KEY=ants_... npm run smoke -- tiktok   # only endpoints whose key contains "tiktok"
```

## License

MIT

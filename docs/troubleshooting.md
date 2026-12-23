# Errors and troubleshooting

AntsData responses use a `{code, message, data}` envelope; `code` 0 means success. The node unwraps it and turns any other code into an n8n error that includes the AntsData message (and `fieldErrors` when present). Include the run ID or the `X-Request-ID` response header when you report a problem to AntsData.

## Errors when submitting

| HTTP | Code | Meaning | What to do |
|---|---|---|---|
| 401 | 401 | Invalid API key | Re-enter the key in the **AntsData API** credential (it starts with `ants_`). |
| 402 | - | Insufficient balance | Top up, or lower **Record Limit** / **Budget**. Check with **Account → Get Balance** (free). |
| 403 | 1010 | Request blocked by the gateway (User-Agent) | The credential already sends a browser User-Agent. If you call the API with your own HTTP Request node, add one too. |
| 400 | 4003 | Input does not match the endpoint schema | The error lists `targets[0].<field>`. Fill the required field or one field of the "at least one of" group. See [endpoints.md](endpoints.md). Nothing is charged. |
| 400 | 4016 | **Budget** set while **Record Limit** is not 0 | Use Budget only together with Record Limit = 0. |
| 400 | 4017 | Budget too small for one record per target | Raise Budget or remove targets. |
| 404 | 4001 / 4002 | Unknown endpoint or path | Usually a typo when calling the API directly. In the node, pick the endpoint from the list. |
| 404 | - | Run not found | A SERP run must be read with **Product: SERP**, a scraper run with **Product: Scraper**. |
| 400 | 2301 | Unlocker received scraper options | Only happens outside the node; the Unlocker takes just a URL. |
| 422 | 2309 | Unlocker could not reach the page | Check the URL. Not charged. |
| 429 | - | Too many requests | The node retries status polling automatically. Submits are never retried, to avoid paying twice; re-run the node instead. |
| 5xx | - | Server error | Polling is retried automatically. For submits, retry later. |

The node also checks required fields, "at least one of" groups and start/end ordering (dates, pages) before sending, so most input mistakes fail fast in n8n with a clear message and no request.

## A run that finished but did not return what you expected

| Symptom | Cause | What to do |
|---|---|---|
| `Run … failed: The target resource is currently unavailable. (site 0x00030005)` | The page, profile or post no longer exists or is not public. | Check the target in a browser and use another one. Failed targets are not charged. |
| The run succeeds, but items only contain `_runId`, `_status`, `_billing` | The target returned 0 records (for example no reviews in the selected time range, or no matching profiles). | Widen the query or time range. Records that are not returned are not charged. |
| Some items have `_status: failed` and an `_error` | Partial success: some targets failed, others succeeded. | Only successful records are charged. Check `_error.message` for the failed target. |
| Amazon product without a price ("cannot be shipped") | No delivery location was set. | Set `marketplaceCountryCode` and `postalCode` (for example `US` / `10001`). |
| One item with a nested list (for example `repositories[]`) instead of one item per entry | Some endpoints (such as `github-scraper/repo-discover`) return a single wrapper record. | Add an n8n **Split Out** node on that field. |
| `Run … did not finish within the timeout` | Large runs can take longer than the node's timeout (600 s by default). | Raise **Timeout (Seconds)** in the options, or use **Submit Only** and read the run later with **Run → Get Status / Get Result**, or receive it with **AntsData Trigger**. |

## Webhook trigger

- **AntsData Trigger** only receives deliveries from async scraper runs; SERP does not support webhooks.
- The AntsData servers must be able to reach your n8n instance. Set `WEBHOOK_URL` to a public HTTPS address (a localhost URL does not work).
- AntsData sends the delivery's `config.authHeader` as the `Authorization` header. To verify it, set **Auth Header Name** to `Authorization` and **Auth Header Value** to the same string; mismatches are rejected with 401.

// Minimal live connectivity test for every endpoint in the v2 schema.
// Runs the compiled AntsData node (dist/) with a lightweight stand-in for the n8n runtime,
// one target per endpoint, recordLimit 1. This spends real credits (roughly $0.15 for all endpoints).
//
//   ANTSDATA_API_KEY=ants_... npm run smoke                 # all endpoints
//   ANTSDATA_API_KEY=ants_... npm run smoke -- amazon google # only keys containing "amazon" or "google"
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const { AntsData } = require(`${root}dist/nodes/AntsData/AntsData.node.js`);
const schema = require(`${root}nodes/AntsData/schema/antsdata-v2-schema.json`);
const fixtures = JSON.parse(readFileSync(`${root}test/fixtures.json`, 'utf8'));

const API_KEY = process.env.ANTSDATA_API_KEY;
const BASE_URL = (process.env.ANTSDATA_BASE_URL ?? 'https://api.antsdata.com').replace(/\/+$/, '');
const CONCURRENCY = Number(process.env.SMOKE_CONCURRENCY ?? 6);
const TIMEOUT_SECONDS = Number(process.env.SMOKE_TIMEOUT_SECONDS ?? 300);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

if (!API_KEY) {
	console.error('Set ANTSDATA_API_KEY first.');
	process.exit(1);
}

async function httpRequest(options) {
	const url = new URL(options.url);
	for (const [k, v] of Object.entries(options.qs ?? {})) url.searchParams.set(k, String(v));
	const res = await fetch(url, {
		method: options.method,
		headers: {
			...options.headers,
			Authorization: `Bearer ${API_KEY}`,
			'User-Agent': UA,
			...(options.body ? { 'Content-Type': 'application/json' } : {}),
		},
		body: options.body ? JSON.stringify(options.body) : undefined,
	});
	const text = await res.text();
	let body;
	try {
		body = JSON.parse(text);
	} catch {
		body = text;
	}
	if (!res.ok) {
		const err = new Error(`HTTP ${res.status}`);
		err.httpCode = String(res.status);
		err.response = { status: res.status, body };
		throw err;
	}
	return body;
}

function context(parameters) {
	const node = { id: 'smoke', name: 'AntsData', type: 'CUSTOM.antsData', typeVersion: 1, position: [0, 0], parameters };
	return {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _i, fallback) => (name in parameters ? parameters[name] : fallback),
		getCredentials: async () => ({ apiKey: API_KEY, baseUrl: BASE_URL }),
		getNode: () => node,
		continueOnFail: () => false,
		helpers: { httpRequestWithAuthentication: (_cred, options) => httpRequest(options) },
	};
}

/** Keep only fields the node exposes, and ask for as little data as possible. */
function minimalInput(ep, example) {
	const known = new Map(ep.fields.map((f) => [f.name, f]));
	const params = {};
	for (const [k, v] of Object.entries(example)) if (known.has(k)) params[`f_${k}`] = v;
	if (known.has('resultLimit')) params.f_resultLimit = 1;
	return params;
}

const isMetaOnly = (json) => Object.keys(json).every((k) => k.startsWith('_'));

async function runOne(ep) {
	const key = `${ep.platform}/${ep.resource}`;
	const started = Date.now();
	const result = { endpoint: key, priceCredits: ep.priceCredits ?? null };
	const example = fixtures[key];
	if (!example) return { ...result, ok: false, error: 'no fixture' };

	const parameters = {
		resource: 'endpoint',
		operation: 'runAndWait',
		endpoint: key,
		options: { recordLimit: 1, flatten: true, pollIntervalSeconds: 3, timeoutSeconds: TIMEOUT_SECONDS },
		...minimalInput(ep, example),
	};
	try {
		const [items] = await new AntsData().execute.call(context(parameters));
		const records = items.filter((i) => !isMetaOnly(i.json));
		const first = items[0]?.json ?? {};
		return {
			...result,
			ok: records.length > 0 && !first._error,
			records: records.length,
			status: first._status,
			error: first._error
				? first._error.message ?? JSON.stringify(first._error)
				: records.length
					? undefined
					: `run ${first._status ?? 'finished'} with 0 records`,
			charged: first._billing?.chargedCredits ?? null,
			seconds: Math.round((Date.now() - started) / 100) / 10,
		};
	} catch (e) {
		return { ...result, ok: false, error: e.description ? `${e.message} (${e.description})` : e.message, seconds: Math.round((Date.now() - started) / 100) / 10 };
	}
}

const filters = process.argv.slice(2);
const selected = schema.endpoints.filter((ep) =>
	filters.length ? filters.some((f) => `${ep.platform}/${ep.resource}`.includes(f)) : true,
);

const results = [];
let next = 0;
await Promise.all(
	Array.from({ length: Math.min(CONCURRENCY, selected.length) }, async () => {
		while (next < selected.length) {
			const r = await runOne(selected[next++]);
			results.push(r);
			console.log(
				`${r.ok ? 'PASS' : 'FAIL'}  ${r.endpoint.padEnd(36)} records=${r.records ?? '-'}  charged=${r.charged ?? '-'}  price/1k=${r.priceCredits ?? '-'}  ${r.seconds ?? '-'}s${r.error ? `  ${r.error}` : ''}`,
			);
		}
	}),
);

results.sort((a, b) => a.endpoint.localeCompare(b.endpoint));
writeFileSync(`${root}test/smoke-report.json`, JSON.stringify(results, null, 2) + '\n');
const passed = results.filter((r) => r.ok).length;
const spent = results.reduce((sum, r) => sum + Number(r.charged ?? 0), 0);
console.log(`\n${passed}/${results.length} passed. Charged: ${spent.toFixed(4)}. Report: test/smoke-report.json`);
process.exit(passed === results.length ? 0 : 1);

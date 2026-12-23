import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	INodeExecutionData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import type { SchemaEndpoint } from './schema';

export const CREDENTIAL_NAME = 'antsDataApi';

export const TERMINAL_STATUSES = ['succeeded', 'failed'];

const RETRYABLE_STATUS = [429, 500, 502, 503, 504];
const MAX_GET_ATTEMPTS = 3;

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function statusOf(err: any): number | undefined {
	return err?.httpCode ? Number(err.httpCode) : err?.response?.status ?? err?.statusCode;
}

function bodyOf(err: any): any {
	let body = err?.response?.body ?? err?.response?.data ?? err?.cause?.body ?? err?.context?.data;
	if (typeof body === 'string') {
		try {
			body = JSON.parse(body);
		} catch {
			// keep as text
		}
	}
	return body;
}

/** Turn an AntsData error into a readable message, including fieldErrors when present. */
function explainError(err: any): string {
	const body = bodyOf(err);
	if (body && typeof body === 'object') {
		const fieldErrors = body.data?.fieldErrors;
		if (Array.isArray(fieldErrors) && fieldErrors.length) {
			const details = fieldErrors
				.map((f: any) => `${f.path ?? f.field ?? '?'}: ${f.message ?? f.error ?? JSON.stringify(f)}`)
				.join('; ');
			return `${body.message ?? 'Validation failed'} — ${details}`;
		}
		if (body.message) return String(body.message);
	}
	if (typeof body === 'string' && body) return body;
	return err?.message ?? 'Unknown AntsData error';
}

/**
 * Call the AntsData API with the stored credential.
 * - Unwraps the {code, message, data} envelope and returns `data`.
 * - Retries GET requests on 429/5xx only. POST requests are never retried,
 *   because a retried submit would create a second run and charge again.
 */
export async function antsRequest(
	this: IExecuteFunctions,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
): Promise<any> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const baseUrl = String(credentials.baseUrl ?? 'https://api.antsdata.com').replace(/\/+$/, '');

	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}${path}`,
		json: true,
		headers: { Accept: 'application/json' },
	};
	if (body !== undefined) options.body = body as IDataObject;
	if (qs !== undefined) options.qs = qs;

	const maxAttempts = method === 'GET' ? MAX_GET_ATTEMPTS : 1;

	for (let attempt = 1; ; attempt++) {
		try {
			const response: any = await this.helpers.httpRequestWithAuthentication.call(
				this,
				CREDENTIAL_NAME,
				options,
			);
			if (response && typeof response === 'object' && 'code' in response && response.code !== 0) {
				throw new NodeOperationError(
					this.getNode(),
					`AntsData error ${response.code}: ${response.message ?? 'unknown'}`,
				);
			}
			return response?.data ?? response;
		} catch (err: any) {
			const status = statusOf(err);
			if (attempt < maxAttempts && status !== undefined && RETRYABLE_STATUS.includes(status)) {
				await sleep(1000 * 2 ** (attempt - 1));
				continue;
			}
			if (err instanceof NodeOperationError) throw err;
			throw new NodeApiError(this.getNode(), err as unknown as JsonObject, {
				message: explainError(err),
				httpCode: status !== undefined ? String(status) : undefined,
			});
		}
	}
}

export function productOf(ep: SchemaEndpoint): 'scraper' | 'serp' {
	return ep.family === 'serp' ? 'serp' : 'scraper';
}

/** Poll a run until it reaches a terminal status. Returns the last run detail payload. */
export async function waitForRun(
	this: IExecuteFunctions,
	product: 'scraper' | 'serp',
	runId: string,
	intervalMs: number,
	timeoutMs: number,
): Promise<any> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const data = await antsRequest.call(this, 'GET', `/v2/${product}/runs/${runId}`);
		const status: string | undefined = data?.run?.status ?? data?.status;
		if (status && TERMINAL_STATUSES.includes(status)) return data;
		if (Date.now() >= deadline) {
			throw new NodeOperationError(
				this.getNode(),
				`Run ${runId} did not finish within the timeout (last status: ${status ?? 'unknown'}). ` +
					'Use the Run > Get Status operation later to check it, or increase the timeout.',
			);
		}
		await sleep(intervalMs);
	}
}

const isEmptyValue = (v: unknown): boolean =>
	v === undefined ||
	v === null ||
	v === '' ||
	(Array.isArray(v) && v.length === 0);

/**
 * Check required fields, anyOf groups and start/end date order before sending a request.
 * This gives a clear error instead of a 4003 response from the API.
 */
export function validateFields(
	this: IExecuteFunctions,
	ep: SchemaEndpoint,
	values: IDataObject,
): void {
	const missing = ep.fields.filter((f) => f.required && isEmptyValue(values[f.name])).map((f) => f.name);
	if (missing.length) {
		throw new NodeOperationError(
			this.getNode(),
			`Missing required field(s) for ${ep.platform}/${ep.resource}: ${missing.join(', ')}`,
		);
	}

	for (const group of ep.anyOf ?? []) {
		if (!group.fields.some((name) => !isEmptyValue(values[name]))) {
			throw new NodeOperationError(
				this.getNode(),
				`${ep.platform}/${ep.resource} needs at least one of: ${group.fields.join(', ')}`,
			);
		}
	}

	for (const [start, end] of [
		['startDate', 'endDate'],
		['reviewStartDate', 'reviewEndDate'],
		['createdStartDate', 'createdEndDate'],
	]) {
		const s = values[start];
		const e = values[end];
		if (typeof s === 'string' && typeof e === 'string' && s && e && s > e) {
			throw new NodeOperationError(this.getNode(), `${start} must be on or before ${end}`);
		}
	}

	const { startPage, endPage } = values;
	if (typeof startPage === 'number' && typeof endPage === 'number' && startPage > endPage) {
		throw new NodeOperationError(this.getNode(), 'startPage must be less than or equal to endPage');
	}
}

/**
 * Turn an AntsData response into n8n items.
 * flatten = true: one item per record, with _runId / _targetIndex / _input / _status / _error / _billing.
 * flatten = false: a single item with the raw payload.
 */
export function toItems(data: any, runId: string | undefined, flatten: boolean): INodeExecutionData[] {
	if (!flatten || !data || typeof data !== 'object') {
		return [{ json: (data ?? {}) as IDataObject }];
	}

	const resolvedRunId = data.run?.id ?? runId;
	const billing = data.billing ?? undefined;
	const out: INodeExecutionData[] = [];

	if (Array.isArray(data.results)) {
		for (const r of data.results) {
			const meta: IDataObject = {
				_runId: resolvedRunId,
				_targetIndex: r.targetIndex,
				_input: r.input,
				_status: r.status,
				_error: r.error ?? undefined,
				_billing: billing,
			};
			if (Array.isArray(r.items) && r.items.length) {
				for (const item of r.items) {
					out.push({
						json: { ...(typeof item === 'object' && item !== null ? item : { value: item }), ...meta },
					});
				}
			} else {
				out.push({ json: meta });
			}
		}
		return out.length ? out : [{ json: { _runId: resolvedRunId, _billing: billing } }];
	}

	if (Array.isArray(data.items)) {
		for (const item of data.items) {
			out.push({
				json: {
					...(typeof item === 'object' && item !== null ? item : { value: item }),
					_runId: resolvedRunId,
					_billing: billing,
				},
			});
		}
		return out.length ? out : [{ json: { _runId: resolvedRunId, _billing: billing } }];
	}

	if (data.result !== undefined) {
		const result = data.result;
		const json =
			typeof result === 'object' && result !== null && !Array.isArray(result)
				? (result as IDataObject)
				: ({ result } as IDataObject);
		return [{ json: { ...json, _runId: resolvedRunId, _billing: billing } }];
	}

	return [{ json: data as IDataObject }];
}

/** Convert the raw value of a dynamic field into the type the API expects. Returns undefined to omit. */
export function coerceFieldValue(type: string, raw: unknown): unknown {
	if (raw === undefined || raw === null) return undefined;
	switch (type) {
		case 'number': {
			const n = Number(raw);
			return Number.isFinite(n) && n !== 0 ? n : undefined;
		}
		case 'boolean': {
			if (raw === '' || raw === undefined) return undefined;
			if (typeof raw === 'boolean') return raw;
			return String(raw) === 'true';
		}
		case 'array': {
			if (Array.isArray(raw)) return raw.length ? raw : undefined;
			const text = String(raw).trim();
			if (!text) return undefined;
			if (text.startsWith('[')) {
				try {
					return JSON.parse(text);
				} catch {
					throw new Error(`Invalid JSON array: ${text}`);
				}
			}
			const list = text
				.split(',')
				.map((s) => s.trim())
				.filter(Boolean);
			return list.length ? list : undefined;
		}
		default: {
			const text = String(raw).trim();
			return text === '' ? undefined : text;
		}
	}
}

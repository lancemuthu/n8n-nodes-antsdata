import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	antsRequest,
	coerceFieldValue,
	productOf,
	TERMINAL_STATUSES,
	toItems,
	validateFields,
	waitForRun,
} from './GenericFunctions';
import {
	buildEndpointProperties,
	endpointOptions,
	findEndpoint,
	fieldParamName,
	type SchemaEndpoint,
} from './schema';

const DEFAULT_ENDPOINT = 'amazon-scraper/product';

export class AntsData implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'AntsData',
		name: 'antsData',
		icon: 'fa:database',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
		description: 'Run AntsData scrapers and SERP endpoints (REST v2), manage runs, use the Web Unlocker, and check balance',
		defaults: {
			name: 'AntsData',
		},
		inputs: ['main'],
		outputs: ['main'],
		usableAsTool: true,
		credentials: [
			{
				name: 'antsDataApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Endpoint', value: 'endpoint', description: 'Run a scraper or SERP endpoint' },
					{ name: 'Run', value: 'run', description: 'Read an existing run (status, result, records, download)' },
					{ name: 'Unlocker', value: 'unlocker', description: 'Fetch a web page as Markdown' },
					{ name: 'Account', value: 'account', description: 'Account information' },
				],
				default: 'endpoint',
			},

			// ---------- Endpoint ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['endpoint'] } },
				options: [
					{
						name: 'Run and Wait',
						value: 'runAndWait',
						action: 'Run an endpoint and wait for results',
						description: 'Submit asynchronously, poll until finished, then return the results',
					},
					{
						name: 'Submit Only',
						value: 'submit',
						action: 'Submit an endpoint run',
						description: 'Submit asynchronously and return the run ID immediately',
					},
					{
						name: 'Run Sync',
						value: 'runSync',
						action: 'Run an endpoint synchronously',
						description: 'Synchronous request. If the server times out it falls back to polling',
					},
				],
				default: 'runAndWait',
			},
			{
				displayName: 'Endpoint',
				name: 'endpoint',
				type: 'options',
				displayOptions: { show: { resource: ['endpoint'] } },
				options: endpointOptions,
				default: DEFAULT_ENDPOINT,
				description: 'Platform and resource (72 scraper endpoints and 7 SERP endpoints)',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['endpoint'] } },
				options: [
					{
						displayName: 'Record Limit',
						name: 'recordLimit',
						type: 'number',
						typeOptions: { minValue: 0 },
						default: 100,
						description: 'Maximum records to collect. 0 freezes the full available balance unless Budget is set',
					},
					{
						displayName: 'Budget',
						name: 'budget',
						type: 'string',
						default: '',
						description: 'Maximum spend as a decimal string (for example "0.5"). Only valid when Record Limit is 0',
					},
					{
						displayName: 'Flatten Items',
						name: 'flatten',
						type: 'boolean',
						default: true,
						description: 'Whether to output one item per record (adds _runId, _targetIndex, _input, _status, _error, _billing)',
					},
					{
						displayName: 'Poll Interval (Seconds)',
						name: 'pollIntervalSeconds',
						type: 'number',
						typeOptions: { minValue: 1 },
						default: 3,
						description: 'How often to check run status when waiting',
					},
					{
						displayName: 'Timeout (Seconds)',
						name: 'timeoutSeconds',
						type: 'number',
						typeOptions: { minValue: 10 },
						default: 600,
						description: 'Maximum time to wait for a run. Keep it under your n8n execution timeout',
					},
				],
			},

			// ---------- Run ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['run'] } },
				options: [
					{ name: 'Get Status', value: 'getStatus', action: 'Get run status' },
					{ name: 'Get Result', value: 'getResult', action: 'Get all results of a run' },
					{ name: 'Get Records', value: 'getRecords', action: 'Get paginated records of a run' },
					{ name: 'Download', value: 'download', action: 'Download run results as a file' },
				],
				default: 'getStatus',
			},
			{
				displayName: 'Product',
				name: 'product',
				type: 'options',
				displayOptions: { show: { resource: ['run'] } },
				options: [
					{ name: 'Scraper', value: 'scraper', description: 'Run created by a scraper endpoint' },
					{ name: 'SERP', value: 'serp', description: 'Run created by a SERP endpoint' },
				],
				default: 'scraper',
				description: 'Runs are read from the product line that created them',
			},
			{
				displayName: 'Run ID',
				name: 'runId',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['run'] } },
				default: '',
			},
			{
				displayName: 'Page',
				name: 'page',
				type: 'number',
				typeOptions: { minValue: 1 },
				displayOptions: { show: { resource: ['run'], operation: ['getRecords'] } },
				default: 1,
			},
			{
				displayName: 'Page Size',
				name: 'pageSize',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 100 },
				displayOptions: { show: { resource: ['run'], operation: ['getRecords'] } },
				default: 20,
				description: 'Maximum 100',
			},
			{
				displayName: 'Format',
				name: 'format',
				type: 'options',
				displayOptions: { show: { resource: ['run'], operation: ['download'] } },
				options: [
					{ name: 'JSON', value: 'json' },
					{ name: 'CSV', value: 'csv' },
					{ name: 'Excel', value: 'excel' },
				],
				default: 'json',
			},
			{
				displayName: 'Flatten Items',
				name: 'flatten',
				type: 'boolean',
				displayOptions: { show: { resource: ['run'], operation: ['getResult', 'getRecords'] } },
				default: true,
				description: 'Whether to output one item per record',
			},

			// ---------- Unlocker ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['unlocker'] } },
				options: [{ name: 'Fetch as Markdown', value: 'fetch', action: 'Fetch a URL as markdown' }],
				default: 'fetch',
			},
			{
				displayName: 'URL',
				name: 'url',
				type: 'string',
				required: true,
				displayOptions: { show: { resource: ['unlocker'] } },
				default: '',
				placeholder: 'https://example.com',
				description: 'Page to fetch. Failed fetches are not charged',
			},

			// ---------- Account ----------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [{ name: 'Get Balance', value: 'getBalance', action: 'Get account balance' }],
				default: 'getBalance',
			},

			// ---------- Dynamic endpoint fields (generated from antsdata-v2-schema.json) ----------
			...buildEndpointProperties(),
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				let out: INodeExecutionData[];

				if (resource === 'endpoint') out = await executeEndpoint.call(this, i);
				else if (resource === 'run') out = await executeRun.call(this, i);
				else if (resource === 'unlocker') out = await executeUnlocker.call(this, i);
				else out = await executeAccount.call(this);

				for (const item of out) {
					returnData.push({ ...item, pairedItem: { item: i } });
				}
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw error;
			}
		}

		return [returnData];
	}
}

// ---------------------------------------------------------------------------
// Endpoint
// ---------------------------------------------------------------------------

async function executeEndpoint(this: IExecuteFunctions, itemIndex: number): Promise<INodeExecutionData[]> {
	const operation = this.getNodeParameter('operation', itemIndex) as string;
	const key = this.getNodeParameter('endpoint', itemIndex) as string;
	const options = this.getNodeParameter('options', itemIndex, {}) as IDataObject;

	const ep = findEndpoint(key);
	if (!ep) {
		throw new NodeOperationError(this.getNode(), `Unknown endpoint: ${key}`, { itemIndex });
	}

	const fields = collectFields.call(this, ep, itemIndex);
	validateFields.call(this, ep, fields);

	const product = productOf(ep);
	const mode = operation === 'runSync' ? 'sync' : 'async';

	const requestOptions: IDataObject = { mode };
	if (typeof options.recordLimit === 'number') requestOptions.recordLimit = options.recordLimit;
	if (typeof options.budget === 'string' && options.budget.trim() !== '') {
		requestOptions.budget = options.budget.trim();
	}

	const body: IDataObject =
		ep.family === 'scraper'
			? { targets: [fields], options: requestOptions }
			: { input: fields, options: requestOptions };

	const flatten = options.flatten !== false;
	const intervalMs = Math.max(1, Number(options.pollIntervalSeconds ?? 3)) * 1000;
	const timeoutMs = Math.max(10, Number(options.timeoutSeconds ?? 600)) * 1000;

	const submitted = await antsRequest.call(this, 'POST', ep.path, body);
	const runId: string | undefined = submitted?.run?.id;
	const status: string | undefined = submitted?.run?.status;

	if (operation === 'submit') {
		return [
			{
				json: {
					runId,
					status,
					endpoint: key,
					statusUrl: `/v2/${product}/runs/${runId}`,
				},
			},
		];
	}

	if (!runId) {
		// Some sync responses return results without a run object. Use them directly.
		return toItems(submitted, undefined, flatten);
	}

	let data: any = submitted;
	const hasPayload = Array.isArray(submitted?.results) || submitted?.result !== undefined || Array.isArray(submitted?.items);

	if (!(TERMINAL_STATUSES.includes(status ?? '') && hasPayload)) {
		await waitForRun.call(this, product, runId, intervalMs, timeoutMs);
		data = await antsRequest.call(this, 'GET', `/v2/${product}/runs/${runId}/result`);
	}

	if (data?.run?.status === 'failed') {
		const firstError = Array.isArray(data.results)
			? data.results.find((r: any) => r.error)?.error
			: undefined;
		throw new NodeOperationError(
			this.getNode(),
			`Run ${runId} failed${firstError ? `: ${describeTargetError(firstError)}` : ''}`,
			{ itemIndex },
		);
	}

	return toItems(data, runId, flatten);
}

/** Target errors are objects like {category, code, message}. */
function describeTargetError(error: unknown): string {
	if (typeof error !== 'object' || error === null) return String(error);
	const { message, code, category } = error as { message?: string; code?: string; category?: string };
	const details = [category, code].filter(Boolean).join(' ');
	return `${message ?? JSON.stringify(error)}${details ? ` (${details})` : ''}`;
}

/** Read the dynamic fields for the selected endpoint and convert them to API types. */
function collectFields(this: IExecuteFunctions, ep: SchemaEndpoint, itemIndex: number): IDataObject {
	const values: IDataObject = {};
	for (const field of ep.fields) {
		const raw = this.getNodeParameter(fieldParamName(field.name), itemIndex, undefined);
		let value: unknown;
		try {
			value = coerceFieldValue(field.type, raw);
		} catch (err) {
			throw new NodeOperationError(this.getNode(), `${field.name}: ${(err as Error).message}`, { itemIndex });
		}
		if (value !== undefined) values[field.name] = value as IDataObject[keyof IDataObject];
	}
	return values;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

async function executeRun(this: IExecuteFunctions, itemIndex: number): Promise<INodeExecutionData[]> {
	const operation = this.getNodeParameter('operation', itemIndex) as string;
	const product = this.getNodeParameter('product', itemIndex) as 'scraper' | 'serp';
	const runId = String(this.getNodeParameter('runId', itemIndex)).trim();

	if (!runId) {
		throw new NodeOperationError(this.getNode(), 'Run ID is required', { itemIndex });
	}

	if (operation === 'getStatus') {
		const data = await antsRequest.call(this, 'GET', `/v2/${product}/runs/${runId}`);
		return [{ json: { ...data, _runId: runId } }];
	}

	if (operation === 'getResult') {
		const flatten = this.getNodeParameter('flatten', itemIndex, true) as boolean;
		const data = await antsRequest.call(this, 'GET', `/v2/${product}/runs/${runId}/result`);
		return toItems(data, runId, flatten);
	}

	if (operation === 'getRecords') {
		const flatten = this.getNodeParameter('flatten', itemIndex, true) as boolean;
		const page = this.getNodeParameter('page', itemIndex, 1) as number;
		const pageSize = this.getNodeParameter('pageSize', itemIndex, 20) as number;
		const data = await antsRequest.call(this, 'GET', `/v2/${product}/runs/${runId}/records`, undefined, {
			page,
			pageSize,
		});
		const items = toItems(data, runId, flatten);
		if (!flatten) return items;
		return items.map((it) => ({ json: { ...it.json, _pagination: data?.pagination } }));
	}

	// download
	const format = this.getNodeParameter('format', itemIndex, 'json') as string;
	const credentials = await this.getCredentials('antsDataApi');
	const baseUrl = String(credentials.baseUrl ?? 'https://api.antsdata.com').replace(/\/+$/, '');

	const response: any = await this.helpers.httpRequestWithAuthentication.call(this, 'antsDataApi', {
		method: 'GET',
		url: `${baseUrl}/v2/${product}/runs/${runId}/download`,
		qs: { format },
		encoding: 'arraybuffer',
		returnFullResponse: true,
	});

	const mimeByFormat: Record<string, string> = {
		json: 'application/json',
		csv: 'text/csv',
		excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	};
	const extByFormat: Record<string, string> = { json: 'json', csv: 'csv', excel: 'xlsx' };
	const fileName = `antsdata-${product}-${runId}.${extByFormat[format] ?? 'bin'}`;

	const buffer = Buffer.from(response.body as ArrayBuffer);
	const binary = await this.helpers.prepareBinaryData(buffer, fileName, mimeByFormat[format]);

	return [{ json: { runId, product, format, fileName }, binary: { data: binary } }];
}

// ---------------------------------------------------------------------------
// Unlocker
// ---------------------------------------------------------------------------

async function executeUnlocker(this: IExecuteFunctions, itemIndex: number): Promise<INodeExecutionData[]> {
	const url = String(this.getNodeParameter('url', itemIndex)).trim();
	if (!/^https?:\/\//i.test(url)) {
		throw new NodeOperationError(this.getNode(), 'URL must start with http:// or https://', { itemIndex });
	}

	// Unlocker is a v1 endpoint. v2 does not cover it.
	const data = await antsRequest.call(this, 'POST', '/v1/unlocker', {
		url,
		method: 'GET',
		format: 'markdown',
	});
	return [{ json: data as IDataObject }];
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

async function executeAccount(this: IExecuteFunctions): Promise<INodeExecutionData[]> {
	const data = await antsRequest.call(this, 'GET', '/v1/account/balance');
	return [{ json: data as IDataObject }];
}
import type {
	IDataObject,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';

export class AntsDataTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'AntsData Trigger',
		name: 'antsDataTrigger',
		icon: 'fa:database',
		group: ['trigger'],
		version: 1,
		subtitle: 'Webhook delivery for async scraper runs',
		description:
			'Triggers a workflow when an AntsData async scraper run finishes and posts to this webhook (requires a publicly reachable WEBHOOK_URL on self-hosted n8n)',
		defaults: {
			name: 'AntsData Trigger',
		},
		inputs: [],
		outputs: ['main'],
		credentials: [
			{
				name: 'antsDataApi',
				required: false,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'antsdata',
			},
		],
		properties: [
			{
				displayName: 'Auth Header Name',
				name: 'authHeaderName',
				type: 'string',
				default: '',
				placeholder: 'X-Webhook-Secret',
				description:
					'Optional header name to verify incoming requests (must match deliveries[].config.authHeader). Leave empty to skip header verification.',
			},
			{
				displayName: 'Auth Header Value',
				name: 'authHeaderValue',
				type: 'string',
				typeOptions: { password: true },
				default: '',
				displayOptions: {
					hide: {
						authHeaderName: [''],
					},
				},
				description: 'Expected value of the auth header',
			},
			{
				displayName: 'Fetch Full Run Result',
				name: 'fetchRunResult',
				type: 'boolean',
				default: false,
				description:
					'Whether to call GET /v2/scraper/runs/{id}/result using the AntsData API credential to enrich the webhook payload with run, stats, and billing',
			},
		],
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const headers = (req.headers ?? {}) as Record<string, string | string[] | undefined>;

		const authHeaderName = String(this.getNodeParameter('authHeaderName', '')).trim().toLowerCase();
		if (authHeaderName) {
			const expected = String(this.getNodeParameter('authHeaderValue', ''));
			const actual = headers[authHeaderName];
			const actualStr = Array.isArray(actual) ? actual[0] : actual;
			if (!actualStr || actualStr !== expected) {
				const res = this.getResponseObject();
				res.status(401).json({ error: 'Unauthorized webhook request' });
				return { noWebhookResponse: true };
			}
		}

		const body = this.getBodyData() as IDataObject;
		const rawRunId = headers['x-run-id'] ?? (body?.run as IDataObject | undefined)?.id ?? body?.runId;
		const runId = Array.isArray(rawRunId) ? rawRunId[0] : rawRunId ? String(rawRunId) : undefined;

		let output: IDataObject = {
			runId,
			headers,
			body,
		};

		const fetchRunResult = this.getNodeParameter('fetchRunResult', false) as boolean;
		if (fetchRunResult && runId) {
			const credentials = await this.getCredentials('antsDataApi');
			const baseUrl = String(credentials.baseUrl ?? 'https://api.antsdata.com').replace(/\/+$/, '');
			const result: any = await this.helpers.httpRequestWithAuthentication.call(this, 'antsDataApi', {
				method: 'GET',
				url: `${baseUrl}/v2/scraper/runs/${runId}/result`,
				json: true,
				headers: { Accept: 'application/json' },
			});
			output = {
				runId,
				...(result?.data ?? result),
				_webhookBody: body,
			};
		}

		return {
			workflowData: [this.helpers.returnJsonArray(output)],
		};
	}
}

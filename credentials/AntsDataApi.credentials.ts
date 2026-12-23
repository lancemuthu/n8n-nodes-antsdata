import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class AntsDataApi implements ICredentialType {
	name = 'antsDataApi';

	displayName = 'AntsData API';

	documentationUrl = 'https://antsdata.com/en/';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			placeholder: 'ants_...',
			required: true,
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.antsdata.com',
			description: 'AntsData API base URL. Leave the default unless AntsData tells you otherwise.',
		},
	];

	// The gateway rejects default library User-Agents with 403 (error code 1010),
	// so a browser-like User-Agent is always sent.
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
			},
		},
	};

	// Balance lookup is free and is used to verify the key.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/v1/account/balance',
			method: 'GET',
		},
	};
}

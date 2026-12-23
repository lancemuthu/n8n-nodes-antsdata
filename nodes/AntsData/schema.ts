import type { INodeProperties } from 'n8n-workflow';
import schemaJson from './schema/antsdata-v2-schema.json';

/**
 * Authoritative REST v2 input schema, verified against the live v2 validator
 * (see schema/antsdata-v2-schema.json). Do not use MCP get_scraper field names
 * for v2 requests; they are v1 names.
 */

export type FieldType = 'string' | 'number' | 'boolean' | 'array';

export interface SchemaField {
	name: string;
	type: FieldType;
	required: boolean;
}

export interface SchemaAnyOfGroup {
	fields: string[];
}

export interface SchemaEndpoint {
	platform: string;
	resource: string;
	family: 'scraper' | 'serp';
	method: string;
	path: string;
	requestFieldContainer: 'targets' | 'input';
	fields: SchemaField[];
	anyOf?: SchemaAnyOfGroup[];
	priceCredits?: string;
	defaultRecordLimit?: number;
	docsUrl?: string;
	crossFieldRules?: string[];
}

interface SchemaFile {
	endpoints: SchemaEndpoint[];
}

const schema = schemaJson as unknown as SchemaFile;

export const endpoints: SchemaEndpoint[] = schema.endpoints;

export const endpointKey = (ep: SchemaEndpoint): string => `${ep.platform}/${ep.resource}`;

export function findEndpoint(key: string): SchemaEndpoint | undefined {
	return endpoints.find((ep) => endpointKey(ep) === key);
}

/** Prefix for dynamic field parameters, so they never collide with node-level parameters. */
export const FIELD_PARAM_PREFIX = 'f_';

export const fieldParamName = (fieldName: string): string => `${FIELD_PARAM_PREFIX}${fieldName}`;

/** Build one n8n parameter per (endpoint, field), shown only when that endpoint is selected. */
export function buildEndpointProperties(): INodeProperties[] {
	const props: INodeProperties[] = [];

	for (const ep of endpoints) {
		const key = endpointKey(ep);
		const anyOfFields = new Set((ep.anyOf ?? []).flatMap((g) => g.fields));

		for (const field of ep.fields) {
			const hints: string[] = [];
			if (field.required) hints.push('Required.');
			if (anyOfFields.has(field.name)) {
				const group = (ep.anyOf ?? []).find((g) => g.fields.includes(field.name));
				if (group) hints.push(`At least one of: ${group.fields.join(', ')}.`);
			}
			if (ep.docsUrl) hints.push(`Docs: ${ep.docsUrl}`);

			const base = {
				displayName: field.name,
				name: fieldParamName(field.name),
				displayOptions: { show: { resource: ['endpoint'], endpoint: [key] } },
				description: hints.join(' '),
			};

			switch (field.type) {
				case 'number':
					// 0 means "not set" for this field.
					props.push({ ...base, type: 'number', default: 0 });
					break;
				case 'boolean':
					props.push({
						...base,
						type: 'options',
						default: '',
						options: [
							{ name: 'Not Set', value: '' },
							{ name: 'True', value: 'true' },
							{ name: 'False', value: 'false' },
						],
					});
					break;
				case 'array':
					props.push({
						...base,
						type: 'string',
						default: '',
						placeholder: 'value1, value2   or   ["value1", "value2"]',
						description: `${base.description} Comma-separated or JSON array.`.trim(),
					});
					break;
				default:
					props.push({ ...base, type: 'string', default: '' });
			}
		}
	}

	return props;
}

export const endpointOptions = endpoints.map((ep) => ({
	name: `${ep.platform} / ${ep.resource}`,
	value: endpointKey(ep),
	description: [
		ep.family === 'serp' ? 'SERP' : 'Scraper',
		ep.path,
		ep.priceCredits ? `$${ep.priceCredits} per 1,000 records` : undefined,
	]
		.filter(Boolean)
		.join(' · '),
}));

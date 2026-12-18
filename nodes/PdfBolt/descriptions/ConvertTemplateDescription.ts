import type { INodeProperties } from 'n8n-workflow';

const UUID_REGEX = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

export const convertTemplateFields: INodeProperties[] = [
	// Version 1 (1.0.x): plain text. Saved workflows keep typeVersion 1 and this field, so they run unchanged.
	{
		displayName: 'Template ID',
		name: 'templateId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'c2b5f574-19bc-4e34-9049-566176e6dc48',
		description: 'UUID of a published template. Templates must be created and published in the <a href="https://app.pdfbolt.com/templates" target="_blank">Templates Dashboard</a> before use. <a href="https://pdfbolt.com/docs/parameters#templateid" target="_blank">Learn&nbsp;more</a>.',
		displayOptions: {
			show: {
				'@version': [1],
				operation: ['convertTemplate'],
			},
		},
	},
	// Version 2: pick a published template from the list, or enter or map its ID.
	{
		displayName: 'Template',
		name: 'templateId',
		type: 'resourceLocator',
		required: true,
		default: { mode: 'list', value: '' },
		description: 'Published template to use. Drafts are not listed, so publish your template in <a href="https://app.pdfbolt.com/templates" target="_blank">Templates</a> first. To use an ID from an earlier node, select By ID. <a href="https://pdfbolt.com/docs/parameters#templateid" target="_blank">Learn&nbsp;more</a>.',
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: {
					searchListMethod: 'searchPublishedTemplates',
					searchable: true,
				},
			},
			{
				displayName: 'By ID',
				name: 'id',
				type: 'string',
				placeholder: 'c2b5f574-19bc-4e34-9049-566176e6dc48',
				validation: [
					{
						type: 'regex',
						properties: {
							regex: `^\\s*${UUID_REGEX}\\s*$`,
							errorMessage: 'Enter a template ID, for example c2b5f574-19bc-4e34-9049-566176e6dc48',
						},
					},
				],
			},
		],
		displayOptions: {
			show: {
				'@version': [{ _cnd: { gte: 2 } }],
				operation: ['convertTemplate'],
			},
		},
	},
	{
		displayName: 'Template Data',
		name: 'templateData',
		type: 'json',
		required: true,
		default: '{}',
		placeholder: '{"customerName": "John Doe", "invoiceNumber": "INV-001"}',
		description: 'JSON object with data for your template. Property names must match the {{variableName}} placeholders in your template. To use values from earlier nodes, write the whole object as one expression, for example <code>{{ { name: $&#106;son.name } }}</code>. Values inserted into JSON text can break it when they contain quotes or line breaks. <a href="https://pdfbolt.com/docs/parameters#templatedata" target="_blank">Learn&nbsp;more</a>.',
		displayOptions: {
			show: {
				operation: ['convertTemplate'],
			},
		},
	},
];

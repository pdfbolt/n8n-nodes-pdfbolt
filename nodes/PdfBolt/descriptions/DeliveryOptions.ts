import type { INodeProperties } from 'n8n-workflow';

const CONVERT_OPERATIONS = ['convertHtml', 'convertUrl', 'convertTemplate'];

const customS3PresignedUrl: INodeProperties = {
	displayName: 'Custom S3 Presigned URL',
	name: 'customS3PresignedUrl',
	type: 'string',
	default: '',
	placeholder: 'https://s3-your-bucket.com?token=abcdef',
	description: 'Presigned URL for uploading the PDF directly to your own S3 bucket. If not set, PDFs are stored in PDFBolt S3 for 24 hours. Available on paid plans. <a href="https://pdfbolt.com/docs/s3-bucket-upload" target="_blank">Learn&nbsp;more</a>.',
};

const retryDelays: INodeProperties = {
	displayName: 'Retry Delays (Minutes)',
	name: 'retryDelays',
	type: 'string',
	default: '',
	placeholder: '1,5,15',
	description: 'Comma-separated retry delays in minutes for failed conversions, in strictly ascending order (e.g. 1,5,15). Max 5 values, integers only, max 1440 per value. Webhook is sent only on final success or failure. <a href="https://pdfbolt.com/docs/api-endpoints/async#retrydelays" target="_blank">Learn&nbsp;more</a>.',
};

// Versions 1 and 2 (1.0.x and 1.1.x): top-level fields, kept only for compatibility and hidden from new nodes.
// Saved workflows keep their typeVersion and these parameters, so they run unchanged; removing the fields would
// drop the stored values when n8n loads such a workflow.
export const deliveryFieldsV1: INodeProperties[] = [
	{
		...customS3PresignedUrl,
		displayOptions: {
			show: {
				'@version': [1, 2],
				operation: CONVERT_OPERATIONS,
				endpointType: ['sync', 'async'],
			},
		},
	},
	{
		...retryDelays,
		displayOptions: {
			show: {
				'@version': [1, 2],
				operation: CONVERT_OPERATIONS,
				endpointType: ['async'],
			},
		},
	},
];

// Version 3: the same optional fields in one collection.
export const deliveryOptions: INodeProperties = {
	displayName: 'Delivery Options',
	name: 'deliveryOptions',
	type: 'collection',
	placeholder: 'Add Option',
	default: {},
	displayOptions: {
		show: {
			'@version': [{ _cnd: { gte: 3 } }],
			operation: CONVERT_OPERATIONS,
			endpointType: ['sync', 'async'],
		},
	},
	options: [
		customS3PresignedUrl,
		{
			...retryDelays,
			displayOptions: {
				show: {
					'/endpointType': ['async'],
				},
			},
		},
	],
};

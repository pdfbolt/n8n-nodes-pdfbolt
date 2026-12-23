import type {
	IExecuteFunctions,
	ILoadOptionsFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IDataObject,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

import { version as packageVersion } from '../../package.json';

export const USER_AGENT = `n8n-nodes-pdfbolt/${packageVersion}`;

const EMPTY_HEADER_FOOTER = '<span></span>';

export function base64Encode(str: string): string {
	return Buffer.from(str).toString('base64');
}

function decodeBinaryErrorBody(data: unknown): IDataObject | undefined {
	let bytes: Buffer | undefined;
	if (Buffer.isBuffer(data)) {
		bytes = data;
	} else if (
		data && typeof data === 'object' &&
		(data as { type?: string }).type === 'Buffer' &&
		Array.isArray((data as { data?: unknown }).data)
	) {
		bytes = Buffer.from((data as { data: number[] }).data);
	}
	if (!bytes) return undefined;
	try {
		const parsed: unknown = JSON.parse(bytes.toString('utf-8'));
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as IDataObject) : undefined;
	} catch {
		return undefined;
	}
}

function extractApiError(error: unknown): { errorCode?: string; errorMessage?: string } | undefined {
	const err = error as JsonObject & { context?: { data?: unknown } };

	const data = err.context?.data;
	if (!data) return undefined;

	// Already parsed JSON object (n8n 2.x)
	if (typeof data === 'object' && !Buffer.isBuffer(data)) {
		const obj = data as { errorCode?: string; errorMessage?: string; type?: string; data?: number[] };
		if (obj.errorCode || obj.errorMessage) {
			return { errorCode: obj.errorCode, errorMessage: obj.errorMessage };
		}
		// Serialized Buffer format
		if (obj.type === 'Buffer' && Array.isArray(obj.data)) {
			try {
				return JSON.parse(Buffer.from(obj.data).toString('utf-8')) as { errorCode?: string; errorMessage?: string };
			} catch { /* not JSON */ }
		}
		return undefined;
	}

	// Buffer or string
	try {
		const decoded = Buffer.isBuffer(data) ? data.toString('utf-8') : String(data);
		return JSON.parse(decoded) as { errorCode?: string; errorMessage?: string };
	} catch {
		return undefined;
	}
}

/** nginx answers 413 with an HTML page above the 10 MB body limit; same text as the Zapier app. */
export const PAYLOAD_TOO_LARGE_MESSAGE =
	'The request exceeds the size limit of your plan. Shorten the HTML or link to images by URL.';

/** Added to the API's own message, which names the limit that was hit. The node does not retry by itself. */
export const RATE_LIMIT_HINT =
	"You've hit your plan's rate limit. Wait and run again, add a Wait node between items, or turn on Retry On Fail with a longer wait. Limits: https://pdfbolt.com/docs/rate-limits";

/** HTTP status of a failed request, whatever wrapper n8n put around it. */
export function getHttpStatus(error: unknown): number | undefined {
	const err = error as {
		httpCode?: string | number | null;
		statusCode?: number;
		status?: number;
		response?: { status?: number };
		cause?: { status?: number; statusCode?: number; response?: { status?: number } };
	};
	const candidates = [
		err.httpCode,
		err.statusCode,
		err.status,
		err.response?.status,
		err.cause?.status,
		err.cause?.statusCode,
		err.cause?.response?.status,
	];
	for (const candidate of candidates) {
		const status = Number(candidate);
		if (Number.isInteger(status) && status >= 100) return status;
	}
	return undefined;
}

/** Text for a failed item when the node continues on error. Never empty: n8n reads an empty `error` as success. */
export function getErrorText(error: unknown): string {
	const message = (error as Error | undefined)?.message?.trim() || 'Unknown error';
	if (getHttpStatus(error) !== 429) return message;
	return `${/[.!?]$/.test(message) ? message : `${message}.`} ${RATE_LIMIT_HINT}`;
}

/** The backend accepts only these characters in `filename`; others become `_`, as in the Zapier app. */
export function sanitizeFilename(name: string): string {
	return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

const NUMERIC_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/**
 * An expression in a number field can give text such as "0.5"; the API rejects it, while Make and Zapier
 * convert it. Text that is entirely a number after trimming becomes a number; anything else stays as it is.
 */
export function toNumber<T>(value: T): T | number {
	if (typeof value !== 'string') return value;
	const text = value.trim();
	return NUMERIC_TEXT.test(text) ? Number(text) : value;
}

/** Text "true" or "false" (any case, trimmed) from an expression in a boolean field becomes a boolean. */
export function toBoolean<T>(value: T): T | boolean {
	if (typeof value !== 'string') return value;
	const text = value.trim().toLowerCase();
	if (text === 'true') return true;
	if (text === 'false') return false;
	return value;
}

const NUMBER_OPTIONS = ['scale', 'deviceScaleFactor', 'timeout'];
const BOOLEAN_OPTIONS = [
	'landscape',
	'preferCssPageSize',
	'printBackground',
	'javaScriptEnabled',
	'tagged',
	'isMobile',
	'applyExtraHTTPHeadersToAllResources',
	'preserveBlack',
];

/** Template ID from a version 1 text field or a version 2 resource locator. */
export function getTemplateId(this: IExecuteFunctions, itemIndex: number): string {
	const raw = this.getNodeParameter('templateId', itemIndex, '', { extractValue: true }) as unknown;
	const value =
		raw && typeof raw === 'object' && 'value' in (raw as IDataObject)
			? (raw as IDataObject).value
			: raw;
	return String(value ?? '').trim();
}

export async function pdfBoltApiRequest(
	this: IExecuteFunctions | ILoadOptionsFunctions,
	method: IHttpRequestMethods,
	endpoint: string,
	body?: IDataObject,
	options?: Partial<IHttpRequestOptions>,
): Promise<IDataObject | Buffer> {
	const baseUrl = 'https://api.pdfbolt.com';

	const requestOptions: IHttpRequestOptions = {
		method,
		url: `${baseUrl}${endpoint}`,
		json: true,
		...options,
		headers: {
			...options?.headers,
			'User-Agent': USER_AGENT,
		},
	};

	if (body && Object.keys(body).length > 0) {
		requestOptions.body = body;
	}

	try {
		return await this.helpers.httpRequestWithAuthentication.call(
			this,
			'pdfBoltApi',
			requestOptions,
		) as IDataObject | Buffer;
	} catch (error) {
		const apiError = extractApiError(error);
		const status = getHttpStatus(error);
		if (apiError?.errorCode || apiError?.errorMessage) {
			const message = apiError.errorMessage || 'API error';
			const code = `Error code: ${apiError.errorCode || 'UNKNOWN'}`;
			const description = status === 429 ? `${code}. ${RATE_LIMIT_HINT}` : code;
			if (error instanceof NodeApiError) {
				error.message = message;
				error.description = description;
				const decodedBody = decodeBinaryErrorBody(error.context?.data);
				if (decodedBody) {
					error.context.data = decodedBody;
				}
			}
			throw new NodeApiError(this.getNode(), error as JsonObject, { message, description });
		}
		if (status === 429) {
			if (error instanceof NodeApiError) {
				error.message = 'Request limit exceeded.';
				error.description = RATE_LIMIT_HINT;
			}
			throw new NodeApiError(this.getNode(), error as JsonObject, {
				message: 'Request limit exceeded.',
				description: RATE_LIMIT_HINT,
				httpCode: '429',
			});
		}
		if (status === 413) {
			if (error instanceof NodeApiError) {
				error.message = PAYLOAD_TOO_LARGE_MESSAGE;
				error.description = 'HTTP 413 Payload Too Large';
			}
			throw new NodeApiError(this.getNode(), error as JsonObject, {
				message: PAYLOAD_TOO_LARGE_MESSAGE,
				description: 'HTTP 413 Payload Too Large',
				httpCode: '413',
			});
		}
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

export function buildRequestBody(
	this: IExecuteFunctions,
	operation: string,
	endpointType: string,
	itemIndex: number,
): IDataObject {
	const body: IDataObject = {};

	// Source parameters
	if (operation === 'convertHtml') {
		const html = this.getNodeParameter('html', itemIndex, '') as string;
		if (html) {
			body.html = base64Encode(html);
		}
	} else if (operation === 'convertUrl') {
		const url = (this.getNodeParameter('url', itemIndex, '') as string).trim();
		if (url) {
			body.url = url;
		}
	} else if (operation === 'convertTemplate') {
		const templateId = getTemplateId.call(this, itemIndex);
		if (templateId) {
			body.templateId = templateId;
		}
		const templateDataRaw = this.getNodeParameter('templateData', itemIndex, '{}');
		let templateData: IDataObject;
		if (typeof templateDataRaw === 'string') {
			try {
				templateData = JSON.parse(templateDataRaw) as IDataObject;
			} catch {
				throw new NodeOperationError(
					this.getNode(),
					'Template Data contains invalid JSON. Please check the format.',
					{ itemIndex },
				);
			}
		} else {
			templateData = templateDataRaw as IDataObject;
		}
		body.templateData = templateData ?? {};
	}

	// Endpoint-specific parameters. Version 3 keeps the optional ones in Delivery Options, versions 1 and 2 at the top level.
	const isVersion3 = this.getNode().typeVersion >= 3;
	// Read only for Sync and Async, so Direct never evaluates the hidden collection.
	const deliveryOptions =
		isVersion3 && (endpointType === 'sync' || endpointType === 'async')
			? (this.getNodeParameter('deliveryOptions', itemIndex, {}) as IDataObject)
			: {};
	const deliveryOption = (name: string): unknown =>
		isVersion3 ? deliveryOptions[name] : this.getNodeParameter(name, itemIndex, '');
	if (endpointType === 'sync' || endpointType === 'async') {
		let customS3PresignedUrl: string;
		if (isVersion3) {
			// An added option whose expression gives no text must not silently send the PDF to PDFBolt storage instead.
			const s3Value = deliveryOptions.customS3PresignedUrl;
			if ('customS3PresignedUrl' in deliveryOptions && typeof s3Value !== 'string') {
				throw new NodeOperationError(
					this.getNode(),
					'Custom S3 Presigned URL must be text. Check the expression, or remove the option to store the PDF in PDFBolt storage.',
					{ itemIndex },
				);
			}
			customS3PresignedUrl = ((s3Value as string | undefined) ?? '').trim();
		} else {
			// The 1.1.x code, unchanged, so saved workflows give the same requests and the same errors.
			customS3PresignedUrl = (this.getNodeParameter('customS3PresignedUrl', itemIndex, '') as string).trim();
		}
		if (customS3PresignedUrl) {
			body.customS3PresignedUrl = customS3PresignedUrl;
		}
	}

	if (endpointType === 'async') {
		const webhook = (this.getNodeParameter('webhook', itemIndex, '') as string).trim();
		if (webhook) {
			body.webhook = webhook;
		}

		const additionalWebhookHeaders = this.getNodeParameter(
			'additionalWebhookHeaders.values',
			itemIndex,
			[],
		) as Array<{ key: string; value: string }>;
		const filteredWebhookHeaders = additionalWebhookHeaders.filter((h) => h.key);
		if (filteredWebhookHeaders.length > 0) {
			const headers: IDataObject = {};
			for (const header of filteredWebhookHeaders) {
				headers[header.key] = header.value;
			}
			body.additionalWebhookHeaders = headers;
		}

		const retryDelaysRaw = deliveryOption('retryDelays');
		const retryDelayValues = String(retryDelaysRaw ?? '')
			.split(',')
			.map((s) => s.trim())
			.filter((s) => s !== '');
		const invalidRetryDelay = retryDelayValues.find((s) => !/^\d+$/.test(s));
		if (invalidRetryDelay !== undefined) {
			throw new NodeOperationError(
				this.getNode(),
				`Retry Delays must be whole minutes separated by commas, e.g. 1,5,15. Invalid value: "${invalidRetryDelay}"`,
				{ itemIndex },
			);
		}
		if (retryDelayValues.length > 0) {
			body.retryDelays = retryDelayValues.map((s) => parseInt(s, 10));
		}
	}

	// Additional Options
	const additionalOptions = {
		...(this.getNodeParameter('additionalOptions', itemIndex, {}) as IDataObject),
	};
	for (const key of NUMBER_OPTIONS) {
		if (key in additionalOptions) additionalOptions[key] = toNumber(additionalOptions[key]);
	}
	for (const key of BOOLEAN_OPTIONS) {
		if (key in additionalOptions) additionalOptions[key] = toBoolean(additionalOptions[key]);
	}

	// Version 2 sends every boolean and number option the user added, also false and 1, so a value saved in a
	// template can be switched back. Version 1 keeps the 1.0.x rules, so saved workflows give the same PDF.
	const sendAsSet = this.getNode().typeVersion >= 2;
	// An added option whose expression gives empty text or null for this item counts as not set, like an empty
	// Wait For Selector.
	if (sendAsSet) {
		for (const key of [...NUMBER_OPTIONS, ...BOOLEAN_OPTIONS]) {
			const value = additionalOptions[key];
			if (key in additionalOptions && (value === null || (typeof value === 'string' && value.trim() === ''))) {
				delete additionalOptions[key];
			}
		}
	}
	const added = (key: string) => sendAsSet && key in additionalOptions;

	// Page Layout
	if (additionalOptions.format) body.format = additionalOptions.format;
	if (added('landscape') || additionalOptions.landscape) body.landscape = additionalOptions.landscape;
	if (additionalOptions.width) body.width = (additionalOptions.width as string).trim();
	if (additionalOptions.height) body.height = (additionalOptions.height as string).trim();
	if (additionalOptions.pageRanges) body.pageRanges = (additionalOptions.pageRanges as string).trim();
	if (added('scale') || (additionalOptions.scale !== undefined && additionalOptions.scale !== 1)) {
		body.scale = additionalOptions.scale;
	}
	if (added('preferCssPageSize') || additionalOptions.preferCssPageSize) {
		body.preferCssPageSize = additionalOptions.preferCssPageSize;
	}

	// Margin
	const marginTop = (additionalOptions.marginTop as string | undefined)?.trim();
	const marginRight = (additionalOptions.marginRight as string | undefined)?.trim();
	const marginBottom = (additionalOptions.marginBottom as string | undefined)?.trim();
	const marginLeft = (additionalOptions.marginLeft as string | undefined)?.trim();
	if (marginTop || marginRight || marginBottom || marginLeft) {
		const margin: IDataObject = {};
		if (marginTop) margin.top = marginTop;
		if (marginRight) margin.right = marginRight;
		if (marginBottom) margin.bottom = marginBottom;
		if (marginLeft) margin.left = marginLeft;
		body.margin = margin;
	}

	// Header & Footer (auto-enable displayHeaderFooter when templates are set)
	const headerTemplate = additionalOptions.headerTemplate as string | undefined;
	const footerTemplate = additionalOptions.footerTemplate as string | undefined;
	if (headerTemplate || footerTemplate) {
		body.displayHeaderFooter = true;
		// For HTML and URL sources Chromium fills a missing template with its default (date and title at
		// the top, URL and page numbers at the bottom). A template's own header or footer must stay.
		const fill = operation === 'convertTemplate' ? undefined : EMPTY_HEADER_FOOTER;
		const header = headerTemplate || fill;
		const footer = footerTemplate || fill;
		if (header) body.headerTemplate = base64Encode(header);
		if (footer) body.footerTemplate = base64Encode(footer);
	}

	// Rendering
	if (added('printBackground')) body.printBackground = additionalOptions.printBackground;
	else if (additionalOptions.printBackground) body.printBackground = true;
	if (additionalOptions.emulateMediaType) body.emulateMediaType = additionalOptions.emulateMediaType;
	if (added('javaScriptEnabled') || additionalOptions.javaScriptEnabled === false) {
		body.javaScriptEnabled = additionalOptions.javaScriptEnabled;
	}
	if (added('timeout') || additionalOptions.timeout) body.timeout = additionalOptions.timeout;
	if (additionalOptions.waitUntil) body.waitUntil = additionalOptions.waitUntil;
	if (additionalOptions.waitForFunction) body.waitForFunction = additionalOptions.waitForFunction;
	if (added('tagged')) body.tagged = additionalOptions.tagged;
	else if (additionalOptions.tagged) body.tagged = true;

	// Wait For Selector
	const waitForSelectorValues = this.getNodeParameter(
		'additionalOptions.waitForSelector.values',
		itemIndex,
		{},
	) as { selector?: string; state?: string };
	// An empty selector (for example an expression empty for this item) means no wait, whatever the State.
	if (String(waitForSelectorValues.selector ?? '').trim()) {
		body.waitForSelector = {
			selector: waitForSelectorValues.selector,
			state: waitForSelectorValues.state || 'visible',
		};
	}

	// Viewport & Device
	const viewportRaw = this.getNodeParameter(
		'additionalOptions.viewportSize.values',
		itemIndex,
		{},
	) as { width?: unknown; height?: unknown };
	const viewportValues = {
		width: toNumber(viewportRaw.width),
		height: toNumber(viewportRaw.height),
	};
	if (viewportValues.width || viewportValues.height) {
		if (!viewportValues.width || !viewportValues.height) {
			throw new NodeOperationError(
				this.getNode(),
				'Viewport Size requires both Width and Height.',
				{ itemIndex },
			);
		}
		body.viewportSize = {
			width: viewportValues.width,
			height: viewportValues.height,
		};
	}
	if (added('isMobile')) body.isMobile = additionalOptions.isMobile;
	else if (additionalOptions.isMobile) body.isMobile = true;
	if (
		added('deviceScaleFactor') ||
		(additionalOptions.deviceScaleFactor && additionalOptions.deviceScaleFactor !== 1)
	) {
		body.deviceScaleFactor = additionalOptions.deviceScaleFactor;
	}

	// HTTP
	const httpCreds = this.getNodeParameter(
		'additionalOptions.httpCredentials.values',
		itemIndex,
		{},
	) as { username?: string; password?: string };
	if (httpCreds.username || httpCreds.password) {
		body.httpCredentials = {
			...(httpCreds.username ? { username: httpCreds.username } : {}),
			...(httpCreds.password ? { password: httpCreds.password } : {}),
		};
	}

	const extraHTTPHeaders = this.getNodeParameter(
		'additionalOptions.extraHTTPHeaders.values',
		itemIndex,
		[],
	) as Array<{ key: string; value: string }>;
	const filteredExtraHeaders = extraHTTPHeaders.filter((h) => h.key);
	if (filteredExtraHeaders.length > 0) {
		const headers: IDataObject = {};
		for (const header of filteredExtraHeaders) {
			headers[header.key] = header.value;
		}
		body.extraHTTPHeaders = headers;

		if (
			added('applyExtraHTTPHeadersToAllResources') ||
			additionalOptions.applyExtraHTTPHeadersToAllResources === false
		) {
			body.applyExtraHTTPHeadersToAllResources = additionalOptions.applyExtraHTTPHeadersToAllResources;
		}
	}

	if (additionalOptions.cookies) {
		try {
			let parsed = additionalOptions.cookies;
			if (typeof parsed === 'string') {
				parsed = JSON.parse(parsed);
			}
			body.cookies = Array.isArray(parsed) ? parsed : [parsed];
		} catch {
			throw new NodeOperationError(
				this.getNode(),
				'Cookies contains invalid JSON. Please check the format.',
				{ itemIndex },
			);
		}
	}

	// Output
	const filename = (additionalOptions.filename as string | undefined)?.trim();
	if (filename) body.filename = sanitizeFilename(filename);
	if (additionalOptions.contentDisposition) body.contentDisposition = additionalOptions.contentDisposition;
	if (additionalOptions.compression) body.compression = additionalOptions.compression;

	// Print Production: only the values the user chose. Preserve Black changes nothing without CMYK or a
	// PDF Standard, so it is sent only with one of them.
	const colorSpace = additionalOptions.colorSpace as string | undefined;
	const iccProfile = additionalOptions.iccProfile as string | undefined;
	const preserveBlack = additionalOptions.preserveBlack as boolean | undefined;
	const pdfStandard = additionalOptions.pdfStandard as string | undefined;
	const printProduction: IDataObject = {};
	if (pdfStandard) printProduction.pdfStandard = pdfStandard;
	if (colorSpace) printProduction.colorSpace = colorSpace;
	if (iccProfile) printProduction.iccProfile = iccProfile;
	if (preserveBlack !== undefined && (colorSpace === 'cmyk' || pdfStandard)) {
		printProduction.preserveBlack = preserveBlack;
	}
	if (Object.keys(printProduction).length > 0) body.printProduction = printProduction;

	return body;
}

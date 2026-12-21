import type {
	IDataObject,
	ILoadOptionsFunctions,
	INodeListSearchItems,
	INodeListSearchResult,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { getHttpStatus, pdfBoltApiRequest } from './GenericFunctions';

/**
 * Template picker (version 2). The editor alone calls it, so an error here never stops a workflow and the
 * By ID mode stays available. The endpoint returns every published template of the team, sorted by name,
 * without pagination; the search filters it here.
 */
export async function searchPublishedTemplates(
	this: ILoadOptionsFunctions,
	filter?: string,
): Promise<INodeListSearchResult> {
	let response: IDataObject;
	try {
		response = (await pdfBoltApiRequest.call(this, 'GET', '/v1/published-templates')) as IDataObject;
	} catch (error) {
		const status = getHttpStatus(error);
		if (status === 401 || status === 403) {
			throw new NodeOperationError(
				this.getNode(),
				'PDFBolt rejected the API key: it is invalid, disabled, or blocked. Copy a key from API keys (https://app.pdfbolt.com/api-keys) into the PDFBolt credential. You can still enter a template ID with By ID.',
			);
		}
		const message = ((error as Error).message ?? '').trim();
		const reason = message && !/[.!?]$/.test(message) ? `${message}.` : message;
		throw new NodeOperationError(
			this.getNode(),
			`Could not load your templates${status ? ` (HTTP ${status})` : ''}: ${reason} Try again, or enter a template ID with By ID.`,
		);
	}

	const templates = response?.templates;
	if (!Array.isArray(templates)) {
		throw new NodeOperationError(
			this.getNode(),
			'PDFBolt returned an unexpected list of templates. Try again, or enter a template ID with By ID.',
		);
	}
	if (templates.length === 0) {
		throw new NodeOperationError(
			this.getNode(),
			'No published templates yet. Publish a template in Templates (https://app.pdfbolt.com/templates) first, then open this list again.',
		);
	}

	const query = filter?.trim().toLowerCase();
	const results: INodeListSearchItems[] = (templates as IDataObject[])
		.map((template) => ({
			name: String(template.name),
			value: String(template.id),
			url: `https://app.pdfbolt.com/templates/edit/${String(template.id)}`,
		}))
		.filter(
			(item) =>
				!query || item.name.toLowerCase().includes(query) || item.value.toLowerCase().includes(query),
		);

	return { results };
}

// Runs against the build: npm run build && npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { NodeApiError } = require('n8n-workflow');
const { PdfBolt } = require('../dist/nodes/PdfBolt/PdfBolt.node.js');
const { RATE_LIMIT_HINT, PAYLOAD_TOO_LARGE_MESSAGE } = require('../dist/nodes/PdfBolt/GenericFunctions.js');

const NODE = { id: '1', name: 'PDFBolt', type: 'n8n-nodes-pdfbolt.pdfBolt', typeVersion: 2, position: [0, 0], parameters: {} };
const PDF = Buffer.from('%PDF-1.7');
const RATE_LIMIT_MESSAGE = 'Request limit exceeded for the last minute';

// The check n8n 3.6.8 makes in WorkflowExecute.handleNodeErrorOutput. Older versions accept fewer extra
// fields, so the tests below also require `error` to be the only one.
const goesToErrorOutput = (item) =>
	Boolean(item.error) ||
	(Boolean(item.json.error) &&
		Object.keys(item.json).every((key) => ['error', 'message', 'details'].includes(key)));

/** What n8n's request helper throws: a NodeApiError with the response body in `context.data`. */
function httpError(status, body) {
	const error = new NodeApiError(NODE, { message: `Request failed with status code ${status}` }, { httpCode: String(status) });
	if (body !== undefined) error.context.data = body;
	return error;
}
const apiError = (status, errorCode, errorMessage) => httpError(status, { httpErrorCode: status, errorCode, errorMessage });

/** Runs the node once per entry of `responses`; an Error is thrown by the request, anything else is returned. */
async function run(responses, { params = {}, continueOnFail = true, typeVersion = 2 } = {}) {
	const values = { operation: 'convertHtml', endpointType: 'direct', html: '<p>Hi</p>', ...params };
	let call = 0;
	const context = {
		getInputData: () => responses.map((_, n) => ({ json: { n } })),
		getNode: () => ({ ...NODE, typeVersion }),
		getNodeParameter: (name, _item, fallback) => (name in values ? values[name] : fallback),
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: async () => {
				const response = responses[call++];
				if (response instanceof Error) throw response;
				return response;
			},
			prepareBinaryData: async (_data, fileName, mimeType) => ({ data: '', fileName, mimeType }),
		},
	};
	const [items] = await new PdfBolt().execute.call(context);
	return items;
}

function assertErrorItem(item, text, index = 0) {
	assert.deepEqual(item, { json: { error: text }, pairedItem: { item: index } });
	assert.ok(goesToErrorOutput(item));
}

test('429 puts the API message and the hint in the error text', async () => {
	const [item] = await run([apiError(429, 'TOO_MANY_REQUESTS', RATE_LIMIT_MESSAGE)]);
	assertErrorItem(item, `${RATE_LIMIT_MESSAGE}. ${RATE_LIMIT_HINT}`);
});

test('429 does not double the full stop of the API message', async () => {
	const [item] = await run([apiError(429, 'TOO_MANY_REQUESTS', `${RATE_LIMIT_MESSAGE}.`)]);
	assertErrorItem(item, `${RATE_LIMIT_MESSAGE}. ${RATE_LIMIT_HINT}`);
});

test('429 without an API error body', async () => {
	const [item] = await run([httpError(429)]);
	assertErrorItem(item, `Request limit exceeded. ${RATE_LIMIT_HINT}`);
});

for (const status of [400, 401, 403, 413, 422]) {
	test(`${status} keeps the API message as the error text`, async () => {
		const [item] = await run([apiError(status, 'SOME_CODE', `Message for ${status}`)]);
		assertErrorItem(item, `Message for ${status}`);
	});
}

test('413 with an HTML page from the proxy', async () => {
	const [item] = await run([httpError(413, '<html>413</html>')]);
	assertErrorItem(item, PAYLOAD_TOO_LARGE_MESSAGE);
});

test('network error', async () => {
	const [item] = await run([Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:443'), { code: 'ECONNREFUSED' })]);
	assert.deepEqual(Object.keys(item.json), ['error']);
	assert.ok(item.json.error.length > 0);
	assert.ok(goesToErrorOutput(item));
});

for (const [name, params] of [
	['Get Usage', { operation: 'getUsage' }],
	['Sync', { endpointType: 'sync' }],
	['Async', { endpointType: 'async', webhook: 'https://example.com/hook' }],
	['Template', { operation: 'convertTemplate', templateId: 'id', templateData: '{}' }],
]) {
	test(`${name}: 429 and 403 give error items`, async () => {
		const items = await run([apiError(429, 'TOO_MANY_REQUESTS', RATE_LIMIT_MESSAGE), apiError(403, 'FORBIDDEN', 'No access')], { params });
		assertErrorItem(items[0], `${RATE_LIMIT_MESSAGE}. ${RATE_LIMIT_HINT}`, 0);
		assertErrorItem(items[1], 'No access', 1);
	});
}

test('an error found before the request gives an error item', async () => {
	const [item] = await run([PDF], { params: { operation: 'convertTemplate', templateId: 'id', templateData: '{bad' } });
	assertErrorItem(item, 'Template Data contains invalid JSON. Please check the format.');
});

test('only the failed items count as errors', async () => {
	const items = await run([PDF, apiError(429, 'TOO_MANY_REQUESTS', RATE_LIMIT_MESSAGE), PDF]);
	assert.deepEqual(items.map(goesToErrorOutput), [false, true, false]);
	assert.equal(items[0].binary.data.fileName, 'document.pdf');
	assert.deepEqual(items.map((item) => item.pairedItem.item), [0, 1, 2]);
});

test('version 1 behaves the same', async () => {
	const [item] = await run([apiError(429, 'TOO_MANY_REQUESTS', RATE_LIMIT_MESSAGE)], { typeVersion: 1 });
	assertErrorItem(item, `${RATE_LIMIT_MESSAGE}. ${RATE_LIMIT_HINT}`);
});

test('Stop Workflow still throws the message with the hint in the description', async () => {
	await assert.rejects(run([apiError(429, 'TOO_MANY_REQUESTS', RATE_LIMIT_MESSAGE)], { continueOnFail: false }), (error) => {
		assert.equal(error.message, RATE_LIMIT_MESSAGE);
		assert.equal(error.description, `Error code: TOO_MANY_REQUESTS. ${RATE_LIMIT_HINT}`);
		return true;
	});
});

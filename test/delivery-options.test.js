// Runs against the build: npm run build && npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { PdfBolt } = require('../dist/nodes/PdfBolt/PdfBolt.node.js');

const S3_URL = 'https://bucket.example.com/doc.pdf?sig=abc';

/** Runs the node once and returns the request options it sent. */
async function request(params, typeVersion) {
	const values = { operation: 'convertHtml', html: '<p>Hi</p>', ...params };
	const requests = [];
	const context = {
		getInputData: () => [{ json: {} }],
		getNode: () => ({ id: '1', name: 'PDFBolt', type: 'n8n-nodes-pdfbolt.pdfBolt', typeVersion, position: [0, 0], parameters: {} }),
		getNodeParameter: (name, _item, fallback) => (name in values ? values[name] : fallback),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (_credentials, options) => {
				requests.push(options);
				return options.url.endsWith('/v1/direct') ? Buffer.from('%PDF-1.7') : { requestId: 'r' };
			},
			prepareBinaryData: async (_data, fileName, mimeType) => ({ data: '', fileName, mimeType }),
		},
	};
	await new PdfBolt().execute.call(context);
	assert.equal(requests.length, 1);
	return requests[0];
}

for (const typeVersion of [1, 2]) {
	test(`version ${typeVersion} reads the top-level fields`, async () => {
		const async = await request(
			{ endpointType: 'async', webhook: 'https://example.com/hook', customS3PresignedUrl: ` ${S3_URL} `, retryDelays: '1, 5,15' },
			typeVersion,
		);
		assert.equal(async.url, 'https://api.pdfbolt.com/v1/async');
		assert.equal(async.body.customS3PresignedUrl, S3_URL);
		assert.deepEqual(async.body.retryDelays, [1, 5, 15]);

		const sync = await request({ endpointType: 'sync', customS3PresignedUrl: S3_URL, retryDelays: '1' }, typeVersion);
		assert.equal(sync.body.customS3PresignedUrl, S3_URL);
		assert.equal('retryDelays' in sync.body, false);

		// A collection of the same name in a saved workflow is not read before version 3.
		const ignored = await request(
			{ endpointType: 'async', webhook: 'https://example.com/hook', deliveryOptions: { customS3PresignedUrl: S3_URL, retryDelays: '1' } },
			typeVersion,
		);
		assert.equal('customS3PresignedUrl' in ignored.body, false);
		assert.equal('retryDelays' in ignored.body, false);
	});
}

test('version 3 reads Delivery Options', async () => {
	const async = await request(
		{ endpointType: 'async', webhook: 'https://example.com/hook', deliveryOptions: { customS3PresignedUrl: ` ${S3_URL} `, retryDelays: '1,5,15' } },
		3,
	);
	assert.equal(async.body.webhook, 'https://example.com/hook');
	assert.equal(async.body.customS3PresignedUrl, S3_URL);
	assert.deepEqual(async.body.retryDelays, [1, 5, 15]);

	const sync = await request({ endpointType: 'sync', deliveryOptions: { customS3PresignedUrl: S3_URL, retryDelays: '1' } }, 3);
	assert.equal(sync.url, 'https://api.pdfbolt.com/v1/sync');
	assert.equal(sync.body.customS3PresignedUrl, S3_URL);
	assert.equal('retryDelays' in sync.body, false);

	const empty = await request({ endpointType: 'async', webhook: 'https://example.com/hook', deliveryOptions: {} }, 3);
	assert.equal('customS3PresignedUrl' in empty.body, false);
	assert.equal('retryDelays' in empty.body, false);

	// Top-level values left over from an older version are not read.
	const leftover = await request({ endpointType: 'async', webhook: 'https://example.com/hook', customS3PresignedUrl: S3_URL, retryDelays: '1' }, 3);
	assert.equal('customS3PresignedUrl' in leftover.body, false);
	assert.equal('retryDelays' in leftover.body, false);
});

for (const typeVersion of [1, 2]) {
	test(`version ${typeVersion}: a Custom S3 value that is not text still fails the item as in 1.1.x`, async () => {
		for (const value of [undefined, null, 123]) {
			await assert.rejects(request({ endpointType: 'sync', customS3PresignedUrl: value }, typeVersion), /trim/);
		}
	});
}

test('version 3: an added Custom S3 option that gives no text fails instead of using PDFBolt storage', async () => {
	for (const value of [undefined, null, 123]) {
		await assert.rejects(
			request({ endpointType: 'sync', deliveryOptions: { customS3PresignedUrl: value } }, 3),
			/Custom S3 Presigned URL must be text/,
		);
	}
	const empty = await request({ endpointType: 'sync', deliveryOptions: { customS3PresignedUrl: '  ' } }, 3);
	assert.equal('customS3PresignedUrl' in empty.body, false);
});

test('version 3: retry delays from an expression that gives a number', async () => {
	const async = await request({ endpointType: 'async', webhook: 'https://example.com/hook', deliveryOptions: { retryDelays: 2 } }, 3);
	assert.deepEqual(async.body.retryDelays, [2]);
});

test('version 3: sync ignores retry delays left in Delivery Options', async () => {
	const sync = await request({ endpointType: 'sync', deliveryOptions: { retryDelays: '1,5' } }, 3);
	assert.deepEqual(Object.keys(sync.body), ['html']);
});

test('version 3: Direct does not read Delivery Options', async () => {
	const direct = await request({ endpointType: 'direct', deliveryOptions: { customS3PresignedUrl: null } }, 3);
	assert.deepEqual(Object.keys(direct.body), ['html']);
});

test('version 3 rejects retry delays that are not whole minutes', async () => {
	await assert.rejects(
		request({ endpointType: 'async', webhook: 'https://example.com/hook', deliveryOptions: { retryDelays: '1,2.5' } }, 3),
		/Retry Delays must be whole minutes/,
	);
});

test('direct ignores delivery options', async () => {
	for (const typeVersion of [1, 2, 3]) {
		const direct = await request(
			{ endpointType: 'direct', customS3PresignedUrl: S3_URL, retryDelays: '1', deliveryOptions: { customS3PresignedUrl: S3_URL, retryDelays: '1' } },
			typeVersion,
		);
		assert.equal(direct.url, 'https://api.pdfbolt.com/v1/direct');
		assert.deepEqual(Object.keys(direct.body), ['html']);
	}
});

test('every field sits where its version shows it', () => {
	const { description } = new PdfBolt();
	assert.deepEqual(description.version, [1, 2, 3]);
	assert.equal(description.defaultVersion, 3);
	const endpoint = description.properties.find((p) => p.name === 'endpointType');
	assert.equal(endpoint.required, true);
	assert.equal(endpoint.default, 'direct');
	for (const name of ['customS3PresignedUrl', 'retryDelays']) {
		const fields = description.properties.filter((p) => p.name === name);
		assert.equal(fields.length, 1);
		assert.deepEqual(fields[0].displayOptions.show['@version'], [1, 2]);
	}
	const collection = description.properties.find((p) => p.name === 'deliveryOptions');
	assert.deepEqual(collection.displayOptions.show['@version'], [{ _cnd: { gte: 3 } }]);
	assert.deepEqual(collection.options.map((o) => o.name), ['customS3PresignedUrl', 'retryDelays']);
});

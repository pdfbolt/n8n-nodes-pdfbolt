# PDFBolt node for n8n

n8n community node for [PDFBolt](https://pdfbolt.com), an HTML to PDF API. Generate PDFs from HTML, web pages, or reusable templates in your workflows, then email the files, upload them to storage, or let an AI agent share a download link.

## Install

Only an instance owner or admin can install community nodes. After installation, everyone on the instance can use the node.

### n8n Cloud

On the canvas, open the nodes panel with **+** or the **N** key, search for **PDFBolt**, select it, and click **Install node**. See the [n8n guide to verified community nodes](https://docs.n8n.io/integrations/community-nodes/installation-and-management/install-verified-community-nodes) for details.

### Self-hosted n8n

Follow the steps for n8n Cloud. Verified community nodes appear in the nodes panel unless the instance sets `N8N_VERIFIED_PACKAGES_ENABLED` to `false`.

If your instance installs community nodes from npm (`N8N_UNVERIFIED_PACKAGES_ENABLED` set to `true`), you can also open **Settings > Community nodes**, click **Install**, enter `n8n-nodes-pdfbolt`, confirm that you understand the risks, and click **Install**. See the [n8n installation guide](https://docs.n8n.io/integrations/community-nodes/installation-and-management/gui-installation).

## Generate your first PDF

1. If you don't have a PDFBolt account, [sign up](https://app.pdfbolt.com/register?utm_source=n8n-readme). The Free plan includes 50 document conversions per month. No credit card is required.
2. Open [API keys](https://app.pdfbolt.com/api-keys) in your PDFBolt dashboard and copy a key from the **API keys** section.
3. Open the example workflow [first-pdf.json](https://raw.githubusercontent.com/pdfbolt/n8n-nodes-pdfbolt/main/examples/first-pdf.json), which converts a sample invoice page to PDF, and copy all of it.
4. In n8n, create a workflow, click the empty canvas, and paste with **Ctrl+V** (**Cmd+V** on a Mac). You get a **Manual Trigger** connected to a **PDFBolt** node. If n8n also offers to connect an AI tool, skip it. The example doesn't need it.
5. Open the **PDFBolt** node. Under **Credential**, select **Create new credential**, paste your API key into **API Key**, and click **Save**.
6. Click **Execute step**. In the output panel, the `data` field holds `document.pdf`. Click **Download** to save it.

To convert your own page, change the **URL** in the **PDFBolt** node and run the workflow again. To convert HTML or a PDFBolt template, change the **Operation**.

## Operations

| Operation | Description |
| --- | --- |
| Convert HTML to PDF | Render HTML and CSS as a PDF. Enter HTML directly or use HTML from a previous node. |
| Convert URL to PDF | Save a web page as a PDF. |
| Convert Template to PDF | Generate a PDF from a published PDFBolt template and JSON data. Choose the template from a list or enter its ID. |
| Get Usage | Check your plan, remaining credits, and when those credits expire. |

## Endpoints

| Endpoint | What the node returns |
| --- | --- |
| Direct (PDF in Response) **(default)** | The PDF file in the `data` binary field. Use this option when the next node needs the file, for example as an email attachment. |
| Sync (PDF via URL) | JSON with a download link in `documentUrl`, valid for 24 hours. On paid plans, add **Custom S3 Presigned URL** in **Delivery Options** to upload the PDF to your own bucket instead (nodes added before 1.1.2 show the field directly under **Endpoint**). |
| Async (PDF via Webhook) | The node immediately returns JSON with a `requestId`. When the conversion finishes, PDFBolt sends the result to your HTTPS webhook as a signed JSON payload. Available on paid plans. |

See the [PDFBolt API endpoint documentation](https://pdfbolt.com/docs/api-endpoints) for request and response examples.

## PDF options

Use **Additional Options** to customize the PDF for any conversion.

- **Page layout:** paper format or custom dimensions, orientation, margins, scale, and page ranges
- **Headers and footers:** HTML templates with page numbers and total page counts
- **Rendering:** background colors and images, CSS media type (print or screen), JavaScript, wait conditions, and timeout
- **Output:** filename, compression, content disposition (inline or attachment), and structural tags for screen readers
- **Viewport:** viewport size, device scale factor, and mobile emulation
- **Page access:** cookies, extra HTTP headers, and HTTP basic authentication
- **Print production (Growth plan and above):** PDF/X standards, CMYK color space, ICC profiles, and pure black preservation

See the [conversion parameters reference](https://pdfbolt.com/docs/parameters) for details.

## Use PDFBolt with an AI Agent

Connect **PDFBolt Tool** to the **Tool** input on the **AI Agent** node. Select **Sync (PDF via URL)** so the agent can share the download link from `documentUrl` in its reply.

## Resources

- [PDFBolt n8n integration guide](https://pdfbolt.com/docs/automation-platform-integrations/n8n-integration-guide/pdfbolt-community-node)
- [PDFBolt API keys](https://app.pdfbolt.com/api-keys)
- [PDFBolt API documentation](https://pdfbolt.com/docs)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](https://github.com/pdfbolt/n8n-nodes-pdfbolt/blob/main/LICENSE)

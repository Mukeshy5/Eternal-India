# Billing / Invoice

Both panels expose **Operations → Billing / Invoice** at `/admin/invoices` and `/technical/invoices`. This module is independent of Journey Vouchers. Existing Admin and Technical roles can view, create, edit, download, print and delete invoices; other roles, disabled accounts and unauthenticated callers cannot access it. Panel-specific endpoints also enforce access to the requested panel.

## Workflow

New invoices preselect up to three of the most recently added company contact numbers. The permanent number fills a spare slot. You can change the selections before saving. The saved numbers appear in the header and footer of the preview, printout and PDF.

Enter a unique invoice number when creating an invoice. Select a saved office address in **Printout top address** to display it under the invoice title in the preview and PDF. Choose one to three saved company contact numbers to show on the invoice. Enter the date (defaults to today in Asia/Kolkata), client name, optional agent name and recipient address, positive whole number of persons, positive INR base amount, description and notes. GST percentage is optional: enable **Add GST percentage** and enter a rate from 0 to 100; it is added to the base amount and shown separately in the final invoice total. Select the document logo to use the corresponding brand's logo, stamp, QR code and bank details. Both brands require a saved branch address. Joy Vacation's GST-number selector is optional, while Eternal India requires a saved GST number. The backend validates all monetary amounts in integer paise and sets the bank account and actor identity.

The register includes global invoice count/amount and today's/month's invoice counts, plus the matching count and amount for the current filters. Search by number/client, exact date, date range, month, year, latest/oldest sorting and 10/20/50/100-row pagination are server-backed. Combined date filters intersect. Today/month use invoice dates and India time. Clear filters resets the register.

View shows saved details and audit identities. Edit preserves the number and bank/QR snapshot. Changes and deletions require the version last reviewed; a stale operation returns 409. Reopen the invoice to review changes and retry. Deletion asks for confirmation and permanently removes the invoice; allocated numbers are never reused. If a server stops during deletion, its claim can be retried after 60 seconds.

PDF preview, print and download use the same authenticated server-generated A4 PDF. **Print** opens the browser's print dialog directly; choose a physical printer as the destination if the browser currently defaults to “Save as PDF.” The download name is `Invoice-[InvoiceNumber].pdf`, with characters such as slashes replaced by hyphens in the filename. **Download Word** saves a Word-compatible `.doc` rendered from the same invoice template and styles as the on-screen/print preview, with logo, stamp and payment QR images embedded in the file. **WhatsApp** opens a prefilled message with the invoice number, client, date and total; WhatsApp links cannot attach files, so download the PDF or Word document and attach it in WhatsApp if needed. Eternal India's `frontend/src/assets/paymentpng/payment-QR.png` and Joy Vacation's `frontend/src/assets/QR/Joyvacation QR.jpeg` are imported by Vite for the screen document and embedded directly by the backend PDF generator, with their aspect ratios preserved. The corresponding logo and stamp are similarly embedded. Bank details are selected by brand from `shared/invoices.js`; no payment processor or new QR is created. Long recipient details and notes continue on subsequent pages with repeated headers/footers. The signature/stamp area is intentionally blank.

## API and storage

The canonical API is `/api/invoices`; equivalent endpoints are available under `/api/admin/invoices` and `/api/technical/invoices`. All use the existing HttpOnly JWT authentication and active MongoDB session records.

| Method | Path | Contract |
| --- | --- | --- |
| GET | `/api/invoices` | `invoices`, pagination, global `stats`, `filteredAmount` |
| POST | `/api/invoices` | Validated form including `invoiceNumber`, plus UUID `requestId`. Returns `{ invoice }`. |
| GET | `/api/invoices/:id` | Returns `{ invoice }` |
| PUT | `/api/invoices/:id` | Complete form plus integer `version` |
| DELETE | `/api/invoices/:id` | JSON `{ version }`; returns 204 |
| GET | `/api/invoices/:id/pdf` | PDF attachment (`?inline=1` for inline disposition) |

List query fields: `search`, `invoiceNumber`, `clientName`, `date`, `from`, `to`, `month` (`YYYY-MM`), `year`, `sort` (`latest`/`oldest`), `page`, `pageSize`. Invalid filters, values and unknown keys return 400. IDs, dates, lengths, numeric bounds and pagination are checked server-side. Amounts have at most two decimal places and totals cannot exceed INR 9,999,999,999.99. The tax-invoice label is selectable; the requested quantity × rate formula does not add a separate tax calculation.

`billing_invoices` has a strict MongoDB validator, unique number/request indexes and a date index. It stores billing data, integer paise, bank/QR snapshot identifiers, audit identities/timestamps and version. `invoice_requests` reserves each entered invoice number and retains minimal issuance metadata, hashes and deletion tombstones for safe retries. These collections have no TTL. Retrying the same account/request ID returns the same invoice. Duplicate numbers and changed payloads for the same request return 409. Retrying a deleted invoice returns 410. The API supports standalone MongoDB.

The existing authenticated Socket.IO service distributes `invoices:changed` through its persisted outbox, including across server instances and reconnects. The dashboard additionally reloads on focus, visibility changes and every 30 seconds as a fallback. Unsaved form input is preserved; version checks protect concurrent saves. No invoice data or authentication state is stored in localStorage.

## Deployment and verification

Deploy the repository root on the backend, retaining `shared/`, the font in `Backend/staff/fonts/`, and the original frontend logo/QR assets. The existing Render configuration includes these paths. Vite emits hashed image URLs for the frontend, so no manually copied QR or public asset route is needed. Collection validation and indexes initialize on startup. There are no new environment variables or dependencies.

```powershell
# Uses a unique eternal_india_test_* database and removes only that database.
node --test --test-concurrency=1 Backend/test/invoices.test.js
npm --prefix frontend run verify:invoices
npm run build
```

To use the local MongoDB service for tests without changing `.env`, set `$env:MONGO_URI = 'mongodb://127.0.0.1:27017'` in the test shell. Optional `INVOICE_QA_DIR` saves normal/multipage test PDFs for visual inspection. Test data is isolated and never inserted into the operational database.

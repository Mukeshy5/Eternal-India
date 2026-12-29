# Eternal India

React/Vite travel website with a Node/Express API, MongoDB enquiries and an administrator inbox.

## Run locally

Start your local MongoDB service at `mongodb://localhost:27017`.

Install dependencies once, then start the website and API together from this project directory:

```powershell
npm --prefix Backend install
npm --prefix frontend install
npm run dev
```

- Website and enquiry form: `http://localhost:5173/request-quote`
- Admin sign-in: `http://localhost:5173/admin/login`
- Technical panel: `http://localhost:5173/technical/login`
- Staff panel: `http://localhost:5173/staff/login` — accounts are created in Technical Panel → Staff Login Accounts.
- API health: `http://localhost:5000/api/health`

`npm run dev` also works inside `frontend`. The launcher starts the backend, waits for its health check and then opens Vite; this prevents form submissions from reaching a missing API. If a healthy Eternal India backend is already running, it is reused. Stopping the launcher stops only the services it started. For backend source watching, start `npm run dev` inside `Backend` first; the frontend launcher will reuse it.

Vite forwards `/api` to the backend address in `Backend/.env` (port 5000 by default). Both localhost and 127.0.0.1 work in development. After `npm run build`, the backend can also serve the built website and admin panel from `http://localhost:5000`. A static-only host cannot run this MongoDB backend.

## Configuration and admin account

`Backend/config/env.js` loads `Backend/.env`; `Backend/config/database.js` connects MongoDB and creates indexes. `.env` is ignored by Git. A local `.env` has been created with `MONGO_URI=mongodb://localhost:27017`, database `eternal_india`, admin email `admin@eternal-india.local`, a unique admin password and a random session secret. Open that file to read the password; it is not included in the frontend.

To use MongoDB Atlas instead of a local MongoDB/Compass connection, replace `MONGO_URI` in the ignored `Backend/.env` with the `mongodb+srv://...` connection string from the Atlas **Connect → Drivers** dialog. Keep `MONGO_DB=eternal_india` (or choose the intended database), allow the deployed backend's network address in the Atlas network access list, and URL-encode special characters in the database user's password. Compass is not used by the application; the backend connects directly with the MongoDB driver. Never put Atlas credentials in frontend settings, source control, or chat.

On first startup the server creates the admin account from `.env`, storing a bcrypt password hash. Existing scrypt password hashes are upgraded to bcrypt after a successful login. Editing `.env` alone does not replace an existing account password. To change it, update `ADMIN_PASSWORD` (minimum 8 characters) and run `npm run admin:password` from `Backend`. This invalidates existing authentication. To configure a new checkout, copy `.env.example` to `.env` and replace all placeholder values, including secrets and connection strings.

Panel logins are verified by the backend and issue an HttpOnly JWT cookie; each token's revocation record and expiry are stored in MongoDB and roles are rechecked against the account on protected API requests. Anonymous OTP challenges use a separate MongoDB-backed HttpOnly session cookie. Neither credential is stored in browser localStorage. Login attempts and submissions are rate limited. Enquiry listing and updates require server authentication. For deployment use HTTPS, set `NODE_ENV=production`, `MONGO_URI` to a reachable MongoDB deployment such as MongoDB Atlas, and `FRONTEND_ORIGIN` to the exact Vercel origin. Production cookies use secure cross-site settings because the frontend and API are separate deployments. The production server binds to `0.0.0.0` by default so Render can reach it; local development still binds to loopback.

## Panel accounts and password recovery

The admin login has **Create account** and **Forgot password** options. Both public registration and administrator-created credentials require Gmail OTP verification before any account is inserted. Public account requests still need approval in **Panel accounts**; pending requests expire after seven days. Administrators can create active Admin or Technical accounts, edit their Gmail/panel/password, and delete accounts, including configured owners and their own account. Changing an email requires fresh Gmail verification. A signed-in or configured owner account can retain its existing email when changing its password without OTP. Other older unverified accounts require Gmail verification when edited. Editing or deleting the signed-in account returns to sign-in with a confirmation message. The last active administrator cannot be deleted or moved to the Technical Panel until another active administrator exists. Startup initializes the first administrator once, so renamed/deleted owner credentials are not recreated on restart. Technical-only accounts cannot manage accounts.

## Render backend deployment

Production frontend: `https://www.eternal-india.com/`. Production API: `https://eternal-india-1qze.onrender.com`. `frontend/vercel.json` forwards `/api/*` HTTP requests to the Render backend before the React route fallback. The authenticated Socket.IO connection uses the Render origin directly because Vercel's HTTP rewrite does not support WebSocket upgrades; a short-lived, single-use socket ticket is issued through the authenticated same-origin API. Leave Vercel's `VITE_API_BASE_URL` unset or blank for the HTTP proxy setup. Set `VITE_SOCKET_URL` only if the Socket.IO server is hosted at a different origin. API requests allow up to 60 seconds for a Render Free cold start.

Render automatically uses this exact frontend origin for password reset links and allows it in addition to configured `FRONTEND_ORIGIN` values, including when copied settings still contain localhost. Set `FRONTEND_URL=https://www.eternal-india.com` in Render to keep its dashboard configuration aligned. Vercel should use Root Directory `frontend`, Build Command `npm run build` and Output Directory `dist`. Both services deploy branch `main`. After deployment, both `https://eternal-india-1qze.onrender.com/api/health` and `https://www.eternal-india.com/api/health` must return the backend JSON health response, never `index.html`.

For the existing Render service, deploy branch `main`, leave **Root Directory** blank (repository root), set **Build Command** to `npm --prefix Backend ci` and **Start Command** to `npm --prefix Backend start`. The backend imports `shared/` from outside `Backend`, so that directory must remain available. Use `/api/health` as the health check path. Keep MongoDB, session, account and SMTP secrets in Render environment variables; set `FRONTEND_ORIGIN` to the actual frontend origin. Render detection forces production cookies and binds HTTP to `0.0.0.0` using the supplied `PORT`, even if copied development settings contain `HOST=127.0.0.1` or `NODE_ENV=development`. Deploy the latest commit: older deployments do not contain this fix.

SMTP verification starts after HTTP begins listening and does not hold up health checks. Render Free services block outbound SMTP ports 25, 465 and 587, so Gmail SMTP cannot work on that plan; use a plan supporting SMTP or an HTTPS email delivery integration. Switching between Gmail ports 465 and 587 does not bypass the restriction. See [Render port binding](https://render.com/docs/web-services#port-binding) and [Free service limitations](https://render.com/docs/free#other-limitations). The deployment can serve account editing and other non-email operations even when SMTP is unavailable.

### Render Free: OTP and password recovery over HTTPS

The backend supports Brevo's HTTPS API on port 443 for both Gmail verification codes and password reset emails. No SMTP connection or Gmail App Password is used in this mode. In Brevo, verify a sender domain you own, then create an API key with sending permission. Add these privately to **Render → your existing backend service → Environment**, save and redeploy:

```dotenv
EMAIL_PROVIDER=brevo
BREVO_API_KEY=your-private-brevo-api-key
BREVO_SENDER_EMAIL=otp@your-verified-domain.com
BREVO_SENDER_NAME=Eternal India
```

Use your actual verified sender domain in `BREVO_SENDER_EMAIL`; a `gmail.com` sender does not support production delivery to arbitrary users. OTP recipients can still be Gmail addresses. Never put the API key in chat, frontend/Vite variables or Git. Existing SMTP settings can remain; `EMAIL_PROVIDER=brevo` uses HTTPS exclusively. `EMAIL_PROVIDER=auto` selects Brevo when `BREVO_API_KEY` is present, otherwise Resend when `RESEND_API_KEY` is present; explicitly choose `smtp` only on a host that allows it. Resend remains supported via `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and `EMAIL_FROM`.

Missing configuration, rejected sends, provider outages and rate limits produce errors rather than a false success or SMTP fallback. Failed deliveries remove the OTP challenge and release send-limit reservations. OTP hashing, expiry, retry limits and one-time verification are unchanged. Startup only reports HTTPS configuration readiness; it does not claim a real email was delivered. Automated tests simulate the external provider and cannot establish real inbox delivery.

For actual delivery verification, set `OTP_TEST_EMAIL` to a Gmail inbox you own and run `npm --prefix Backend run verify:email`. The interactive runner sends real emails and asks for the received codes; `verify:gmail` remains an alias. Real delivery requires a valid API key and a verified sender domain. Official setup: [Brevo SMTP API](https://developers.brevo.com/docs/api-smtp-email), [Brevo sender domains](https://developers.brevo.com/docs/authentication#api-key).

### Resend HTTPS (alternative)

Instead of Brevo, you may use Resend's HTTPS API on port 443. Verify a sender domain you own, then create an API key with sending permission. Add these privately to **Render → your existing backend service → Environment**, save and redeploy:

```dotenv
EMAIL_PROVIDER=resend
RESEND_API_KEY=your-private-resend-api-key
EMAIL_FROM=otp@your-verified-domain.com
```

Use your actual verified sender domain in `EMAIL_FROM`; a `gmail.com` sender or the Resend testing sender does not support production delivery to arbitrary users. OTP recipients can still be Gmail addresses. Never put the API key in chat, frontend/Vite variables or Git.

### Gmail OTP setup and real delivery testing

Set these values privately in the ignored `Backend/.env` file:

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=your-sender@gmail.com
SMTP_PASSWORD=your-google-app-password
SMTP_FROM=your-sender@gmail.com
COMPANY_NAME=Eternal India
OTP_TEST_EMAIL=your-test-inbox@gmail.com
```

Enable Google 2-Step Verification and generate a Google App Password; never use the normal Gmail password. `GMAIL_USER` / `GMAIL_APP_PASSWORD` are supported as alternatives to `SMTP_USER` / `SMTP_PASSWORD`. `OTP_HASH_SECRET` can be a dedicated random secret of at least 32 characters; otherwise the backend session secret is used. No email secrets belong in frontend/Vite variables. Official setup: [Google App Passwords](https://support.google.com/accounts/answer/185833) and [Nodemailer Gmail](https://nodemailer.com/guides/using-gmail).

`SMTP_FROM` is optional: if left blank, the backend uses `SMTP_USER` as the sender address.

The existing registration handler is shared by `POST /api/auth/register` and the legacy panel registration routes. `POST /api/auth/send-otp` sends a real Gmail message; `POST /api/auth/verify-otp` verifies the latest challenge in the same HttpOnly browser session. Account management uses the same endpoints with a separately authorised creation/edit purpose. There are no frontend verification tokens, localStorage flags, returned OTPs, dummy codes or delivery fallbacks.

Six-digit codes use cryptographic randomness and keyed SHA-256 hashing. MongoDB stores challenge hashes, attempt counters, expiry and verification status. Codes expire after five minutes, resend is locked for 60 seconds, and a challenge permits five attempts. Persistent per-Gmail and per-IP limits permit five sends per 15 minutes; IP rate limits also protect send/verify endpoints. Verified session proofs expire after ten minutes and are atomically consumed once. Used proofs are removed; TTL indexes remove expired challenges and rate-limit records. Gmail case/dot/tag/googlemail aliases share one canonical registration identity.

After configuring the actual sender and a Gmail inbox you own, run:

```powershell
npm --prefix Backend run verify:gmail
```

This interactive integration runner uses actual Gmail SMTP, actual received codes and an isolated real MongoDB test database. It covers delivery, five-minute expiry enforcement, the real resend delay, public registration/approval/login, managed creation, verified email editing and deletion. It sends four real emails and asks for their received codes. It cleans only its own test database afterward. Without sender credentials and `OTP_TEST_EMAIL`, it stops without sending or creating an account. Automated API/UI security checks use real HTTP and MongoDB to verify that missing delivery configuration never grants verification; these checks do not replace the real Gmail delivery test.

Both panels support email password recovery. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` in `Backend/.env` using your email provider's credentials. Reset links expire after 30 minutes, work once and revoke the account's existing sessions. The API reports that email is unavailable until SMTP is configured. Reset tokens are hashed in MongoDB and removed after use or during cleanup after expiry.

**Journey Voucher billing and history** in both panels include backend-reserved five-digit invoices, saved hotel/GST/office selection, CP/MAP/AP meal plans, create/edit/delete, filtered totals, Excel/PDF exports and A4 print preview. **Address Add** manages shared office addresses; **Add GST** manages registration numbers with a single GST Number field. Master changes update open selectors live; issued vouchers retain their saved details. See [Journey billing setup, API and verification](docs/JOURNEY_BILLING.md).

**Billing / Invoice** is available under Operations in both panels, with manually entered invoice numbers, client/person/rate billing, server-calculated totals, search/date filters, audit details, shared live updates, and A4 PDF preview/download/print containing the original payment QR and complete bank details. See [Invoice workflow, API and verification](docs/INVOICES.md).

**Program Management** in Admin, Technical and Staff panels supports saved tour itineraries and A4 PDFs. Upload a header image that fills the A4 page width and adjust its height; choose whether the quotation table, hotel details and package terms appear in each PDF. These sections remain enabled by default for existing programs.

## Permanent deletion and database maintenance

Deleting staff permanently removes their profile, photo and attendance records. Individual attendance records can be deleted from the calendar details. Deleting an offer removes its `tour_promotions` document and any image no other offer uses. Removing or replacing an offer image also deletes the unused image. `offer_images` contains uploaded image bytes, content type, upload time and uploader identity; it does not contain login passwords.

**Submit attendance** disables after a successful save and displays a success message next to the button. Changing a saved status enables submission again. The saved state survives refresh and is separate for each date and page. Attendance calendars and reports have **Delete this week/month** actions for their selected dates and staff filters, including matching records on other pages. These actions require delete permission, remove MongoDB records permanently and immediately notify connected panels; date boundaries and staff scope are shown before confirmation.

Deleting a festival also deletes its schedules, related activity and unused banner. **Activity History** in Festival Management allows authorised settings managers to delete individual records or clear history. Activity uses compact summaries and expires after 30 days. Unattached image uploads expire after 24 hours; saved images have no upload expiry.

Startup cleanup removes records already marked deleted, orphan attendance, activity for deleted festivals, unused images older than 24 hours, and expired reset tokens. It preserves active/inactive staff, saved vouchers and referenced images. To inspect or run the same cleanup manually:

```powershell
npm --prefix Backend run db:clean
npm --prefix Backend run db:clean -- --apply
```

## Enquiries and recordings

All Enquiries has Delete buttons on desktop rows and mobile cards, with permanent-deletion confirmation. Direct Website, Gmail and WhatsApp sections consistently group form handoffs and provider messages; notification labels and source counts use the same rules. Alerts show the guest/subject and auto-dismiss after ten seconds, pausing during interaction.

Public pages load Admin/Staff code on demand. Homepage, trip-form, Buddhist-tour, bank-transfer and footer certification images use smaller WebP derivatives; supplied originals remain available for documents. Rebuild these assets with `node frontend/scripts/optimize-site-images.mjs` (requires the installed Backend `sharp` dependency). Homepage images have responsive sizes, and footer artwork loads lazily.

Notification repairs, per-user history and sound settings, the shared dark enquiry interface, and integration verification are documented in [Notification repairs](docs/NOTIFICATION_REPAIR.md).

The existing inbox now unifies **Website, WhatsApp Business and Gmail** enquiries in both Admin and Technical Panels, with source/status filters, assignment, complete-message details, permanent archiving and authenticated realtime notifications using the supplied **Notification Ring** MP3. Configure the business WhatsApp webhook and Gmail OAuth connection on the backend; existing website/contact handoffs continue working. See [Unified enquiry setup, API and verification](docs/UNIFIED_ENQUIRIES.md).

The form has a direct **Submit enquiry** button plus WhatsApp/email options. Every option first validates and saves to MongoDB. A reference is displayed and the selected Hindi or English recording plays only after the save succeeds. Retries of the same unchanged submission reuse an idempotency key to prevent duplicates. The admin inbox supports search, filters, pagination and New / Contacted / Closed statuses.

Recordings are in `frontend/src/assets/Plan your trip page Voice/`. Only the language selector is displayed; recordings play in the background without a player, welcome heading or replay controls. Welcome playback is attempted on page mount. If the browser blocks automatic sound, playback retries on the first pointer or keyboard interaction. Audio stops when leaving the page, and one hidden audio element prevents overlapping recordings.

## Technical panel and tour offers

Open `/technical/login` with an authorised technical account. This panel includes enquiry search, filters, pagination, details, status changes, deletion, hotel inventory, journey vouchers and voucher history with print/PDF. Administrators create Technical Panel credentials from **Panel accounts**.

Choose **Tour amounts & offers** under Tools. All 35 entries are available: 4 tour packages, 17 places, 6 India/beyond journeys, 5 regions and 3 featured journeys. Select an entry, enter its INR package amount, optionally enable an offer, add its title and discounted amount, then choose either a mini image upload or a text badge. JPG, PNG, WebP and GIF files up to 2 MB are supported. Click **Save changes** to show the saved details on the website. Uploading an image alone does not publish it. A card preview shows the draft before saving, and public cards reserve space at the bottom for the amount and offer.

Saved details appear on matching cards and detail-page hero/gallery images. Public pages fetch updated offers on navigation, focus and every 30 seconds. Leave the amount blank to hide it, disable an offer to keep it for later, remove its mini image separately, or use **Remove amount & offer** to clear both. Discounted amounts must be lower than the original price, which is shown crossed out.

The `/api/technical` API shares authenticated admin handlers and MongoDB sessions. Prices and offers are stored in `tour_promotions`, and uploaded images in `offer_images`. `GET /api/promotions` supplies public display data without staff or guest details. All edits and uploads require authentication. `shared/travelCatalog.js` keeps the frontend and backend target lists aligned.

## Verification

**Joining Letter and Experience Letter Management** are available under **People** in both panels, using the existing staff records, authentication and shared MongoDB backend. Features include editable company-branded letters, employment autofill, permanent PDF storage, preview/download/print, searchable history and version-protected edits/deletion. See [Employment letters: workflow, API, permissions and rollout](docs/EMPLOYMENT_LETTERS.md).

Razorpay Standard Checkout is available on the navbar's **Online Payment** page. Technical accounts can set up Test Mode credentials, verify the Razorpay API keys, configure the webhook endpoint and set INR limits under **Technical Panel → Razorpay Setup**. Authorized administrators manage transactions at `/admin/payments`. See [Razorpay implementation, deployment and testing](docs/RAZORPAY_PAYMENTS.md) for APIs, transaction ownership, idempotency, limits, refunds and real-account verification requirements. Secrets remain encrypted on the backend; the existing bank and QR options are preserved.

The Technical Panel also includes **Special Days & Festival Management** with 36 reusable effects, festival drafts/publication, backend scheduling, isolated preview, master ON/OFF and activity history. The Staff Workspace has a monthly interactive calendar: active staff can be searched and selected, dates can be inspected, corrected or deleted, Present/Absent/Leave/Half Day records show distinct indicators, and Sundays plus configured weekly holidays default to Weekly Off when no saved status exists. Access uses existing accounts with technical permissions. See [the implementation and operations guide](docs/FESTIVAL_MANAGEMENT.md) for models, API endpoints, permissions, file inventory and verification details; the permanent deletion policy above supersedes its historical retention descriptions.

```powershell
cd Backend
npm test
cd ../frontend
npm run verify
npm run build
```

Backend integration tests create a unique `eternal_india_test_*` database on the configured MongoDB server, test actual API/authentication/enquiry behaviour and remove only that test database afterwards.

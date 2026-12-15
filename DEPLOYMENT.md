# Adarsh Video Games — Production Deployment, Operations & Recovery Guide

This guide documents setup, credential rotation, free-tier limits, backups, rollback, and launch verification for the Adarsh Video Games web application.

---

## 1. Pre-Deployment Security & Credential Rotation (Mandatory)

Treat any credentials previously stored in `.env` before this upgrade as potentially exposed. **Before deploying to production, rotate:**
1. `GEMINI_API_KEY` (Google AI Studio -> revoke old key, generate a new restricted key).
2. `RAZORPAY_KEY_SECRET` (Razorpay Dashboard -> Settings -> API Keys -> regenerate / use fresh Live or Test keys).
3. `ADMIN_PASSWORD` (use a strong 12+ character passphrase).
4. `ADMIN_SESSION_SECRET` (generate a unique 64-char hex secret via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).

Never commit `.env`, database backups (`data/backups/`), or private credentials to Git.

---

## 2. MongoDB Atlas Free Tier (M0) Setup

1. Create a free **M0 Cluster** in MongoDB Atlas (512 MB storage, shared RAM/vCPU, 500 concurrent connections limit, 3-node replica set). Pick a cloud region close to your Render service (e.g., Mumbai `ap-south-1` or Singapore `ap-southeast-1`).
2. **Database User (Least Privilege)**:
   - Go to **Database Access -> Add New Database User**.
   - Create a dedicated user (e.g., `avg_app_user`) with a strong random password.
   - Grant **Read and write to any database** (or scope specifically to `adarsh_video_games`) — do **not** use an Atlas Admin/Organization Owner credential in application `.env`.
3. **Network Access**:
   - Because Render Free Web Services use dynamic outbound IPs unless static outbound IPs are purchased, either whitelist Render's published outbound CIDR ranges for your region or add `0.0.0.0/0` temporarily while keeping TLS + SCRAM-SHA-256 authentication strong. If you later upgrade to a plan with static outbound IPs, restrict Atlas Network Access strictly to those IPs.
4. **Connection String**:
   - Copy the Node.js connection string: `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority`
   - Set `MONGODB_URI` and `MONGODB_DB_NAME=adarsh_video_games`.
5. **Indexes Created Automatically on Connect**:
   - `products`: unique `id`, compound `{ section, visible, sortOrder }`
   - `orders`: unique `orderId`, partial unique `idempotencyKey`, `razorpayOrderId`, `razorpayPaymentId`, `manualUpiRef`
   - `payment_events`: unique `eventId`
   - `admin_sessions`: unique `jti`, TTL index on `expiresAt` (`expireAfterSeconds: 0`)

---

## 3. Catalogue Migration, Backup & Restore

Before running the live server against MongoDB for the first time, migrate `data/catalog.json` explicitly:

```bash
# 1. Verify .env contains MONGODB_URI (and optionally CLOUDINARY_* if migrating custom assets)
# 2. Run idempotent migration (backs up catalog.json and existing MongoDB docs into data/backups/)
npm run migrate:catalog
```

- **Idempotency**: Re-running `npm run migrate:catalog` inserts only missing products and **preserves** any price, stock, or visibility edits already made in MongoDB. Pass `--overwrite-existing` only if intentionally resetting from a file. Pass `--seed-defaults` only for fresh initialization when `data/catalog.json` does not exist.
- **Full Database Backup**: M0 Free Tier does not include continuous point-in-time recovery. Run backups regularly and before major changes:
  ```bash
  npm run backup:data
  ```
  This exports `products`, `orders`, and `payment_events` to `data/backups/store-backup-<timestamp>.json` with a SHA-256 checksum. You can also export backups from `/admin` (`Export Backup` for products, `Export Orders Backup` for orders).
- **Restore Catalogue**:
  ```bash
  node scripts/restore-catalog.js --file data/backups/catalog.source.<timestamp>.json
  ```
  You can also restore a product backup JSON inside `/admin` via **Restore Backup**.

---

## 4. Cloudinary Free Setup

1. Create a free Cloudinary account (25 monthly credits covering combined storage, bandwidth, and transformations).
2. Copy **Cloud Name**, **API Key**, and **API Secret** from the Cloudinary Console Dashboard into `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`.
3. **Storage & Privacy Separation**:
   - **Product photos** uploaded via Store Manager (`/admin`) are stored in `adarsh-video-games/products` with `type: 'upload'` and delivered via account-scoped HTTPS URLs (`f_auto,q_auto,w_1200,c_limit`). The Content Security Policy restricts external images strictly to `https://res.cloudinary.com/<your_cloud_name>/`.
   - **Customer manual UPI payment receipts** are stored in `adarsh-video-games/receipts` with `type: 'authenticated'` (unauthenticated public URLs return 401/404). Only an authenticated Store Manager session can view them via the short-lived server proxy `/api/admin/orders/:orderId/receipt`.

---

## 5. Razorpay Setup (Test Mode, Live Mode, Auto-Capture & Webhooks)

1. **Test Mode First**:
   - In Razorpay Dashboard, toggle **Test Mode**.
   - Under **Account & Settings -> API Keys**, generate Test Key ID (`rzp_test_...`) and Key Secret.
   - Set `PAYMENT_MODE=test`, `RAZORPAY_KEY_ID=rzp_test_...`, `RAZORPAY_KEY_SECRET=...`.
2. **Automatic Payment Capture (Critical)**:
   - Go to **Razorpay Dashboard -> Account & Settings -> Payment Capture** (or Payment Methods / Checkout settings).
   - Enable **Automatic Capture** for all payments (`capture: automatic`) so payments do not remain stuck in `authorized` and auto-refund after 3–5 days.
   - Note: Even with automatic capture, the backend verifies `payment.status === 'captured'` and `payment.captured === true` before marking any order `paid`.
3. **Webhook Configuration**:
   - Go to **Account & Settings -> Webhooks -> Add New Webhook**.
   - **Webhook URL**: `https://<your-domain-or-render-url>/api/webhooks/razorpay`
   - **Secret**: Set a strong random webhook secret and store the exact same value in `RAZORPAY_WEBHOOK_SECRET` on Render.
   - **Active Events** (select all):
     - `payment.captured`
     - `payment.failed`
     - `payment.authorized`
     - `order.paid`
     - `refund.created`
     - `refund.processed`
     - `refund.failed`
   - Configure **separate** webhook secrets for Test Mode and Live Mode.
4. **Live Mode Cutover**:
   - Complete Razorpay business KYC verification.
   - Switch Razorpay Dashboard to **Live Mode**, generate Live Keys (`rzp_live_...`), create the Live Mode Webhook, and update `PAYMENT_MODE=live`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` together. The server refuses to start in production if `PAYMENT_MODE` and key prefix (`rzp_test_` vs `rzp_live_`) mismatch.

---

## 6. Render Free Deployment & Custom Domain

### Render Service Configuration
- `render.yaml` is included at the repository root.
- **Runtime**: Node (`engines.node >= 20.19.0`, uses LTS Node).
- **Build Command**: `npm ci`
- **Start Command**: `npm start` (binds to `0.0.0.0` and `process.env.PORT`).
- **Health Check Path**: `/health` (pings MongoDB and returns `503` if the database is unreachable).

### Required Render Environment Variables
Set all variables listed in `.env.example` inside **Render Dashboard -> Environment** (never commit secrets).

### Custom Domain Connection
1. In **Render -> Settings -> Custom Domains**, add your domain (e.g., `adarshvideogames.com` and `www.adarshvideogames.com`).
2. Update your DNS provider with the `CNAME` / `A` records shown by Render.
3. Wait for Render to issue the automatic TLS certificate.
4. Set `PUBLIC_BASE_URL=https://your-custom-domain.com` in Render Environment Variables and update the Razorpay Webhook URL to use the custom domain.

### Known Free-Tier Limitations & Upgrade Path
- **Render Free**: 750 instance hours/month; automatically spins down after **15 minutes of inactivity**, causing a **~50–60 second cold start** on the next visitor request. Razorpay webhooks arriving during cold start may time out on the first attempt and be retried automatically by Razorpay's retry schedule. Ephemeral local disk files are lost on restart/redeploy (all mutable data now lives in MongoDB Atlas + Cloudinary).
- **Upgrading to Paid / Always-On**: Switching Render plan from `free` to `starter` (always-on, zero cold starts) requires **zero code changes**.
- **MongoDB Atlas M0**: 512 MB storage, shared CPU/RAM, no built-in PITR snapshots.
- **Cloudinary Free**: 25 monthly credits; monitor credit usage in Cloudinary Dashboard as traffic grows.
- **Gemini API Free Tier**: Rate-limited (RPM/TPM/RPD). If quota is exhausted, `/api/chat` returns a friendly message without disrupting product browsing or checkout.

---

## 7. WhatsApp & Manual UPI Notes

- **Manual UPI QR Ownership Confirmation (Owner Action)**: Before going live, the store owner must explicitly verify that `assets/upi-qr-adarsh.webp` and `manangupta88998@okicici` belong to the active business/merchant bank account intended to receive payments.
- **Click-to-Chat Behavior**: WhatsApp ordering (`wa.me/918899822334`) prepares an encoded message and opens WhatsApp; the customer must tap **Send** (and attach screenshots in WhatsApp if not uploaded privately). Orders are always persisted in MongoDB beforehand regardless of whether the customer completes WhatsApp sending.
- **Optional Future Upgrade**: Automated WhatsApp status notifications require an official **WhatsApp Business Cloud API** account (Meta Business verification, approved message templates, and per-conversation Meta fees) and are intentionally left out to keep infrastructure zero-cost.

---

## 8. Customer Data Retention, Deletion & Missing Business Info

- **Data Retention & Access**: Only order-necessary fields (name, phone, email where required, address, PIN, optional consent-based GPS pin, payment references) are stored in MongoDB `orders`. Customer card numbers, CVVs, and UPI PINs are never collected or stored. Only authenticated Store Manager sessions (`HttpOnly`, `SameSite=Strict`, `Secure`) can view or export orders.
- **Deletion Requests**: Owners can handle deletion/anonymization requests by exporting a financial compliance copy if needed and removing/redacting customer PII in Atlas or updating records directly.
- **Missing Business Details Flagged for Owner Approval** (not invented on the site):
  1. Legal business entity name and GSTIN / MSME registration number (if applicable).
  2. Explicit cancellation/refund turnaround timeline (e.g., 5–7 business days) for approved Razorpay defect/out-of-stock refunds.
  3. Final confirmation of the active merchant UPI ID / QR code (`assets/upi-qr-adarsh.webp`).

---

## 9. Rollback & Data Recovery Instructions

1. **Application Code Rollback**:
   - In Render Dashboard -> **Deploys**, click **Rollback to previous deploy**, or in Git revert/checkout `main` (`git checkout main`).
2. **Catalogue Rollback**:
   - Restore the pre-migration/pre-edit backup via `/admin` -> **Restore Backup**, or CLI:
     `node scripts/restore-catalog.js --file data/backups/<backup-file>.json`
3. **Order Recovery**:
   - If a customer reports money debited during browser closure/network drop, open `/admin` -> **Orders & Payments**, locate the order by phone/name/ID, and click **Reconcile with Razorpay** (`POST /api/admin/orders/:orderId/reconcile`).

---

## 10. Final Production Launch Checklist

- [ ] Rotated `GEMINI_API_KEY`, `RAZORPAY_KEY_SECRET`, `ADMIN_PASSWORD`, and generated strong `ADMIN_SESSION_SECRET`.
- [ ] Created MongoDB Atlas M0 cluster, restricted DB user, configured Network Access, and ran `npm run migrate:catalog`.
- [ ] Verified product count (21+ items) and prices in MongoDB Atlas match store inventory.
- [ ] Created Cloudinary account and set `CLOUDINARY_*` env vars; tested uploading one product photo in `/admin`.
- [ ] Confirmed `assets/upi-qr-adarsh.webp` & `STORE_UPI_ID` belong to the intended store account.
- [ ] Tested Razorpay **Test Mode** end-to-end (success, failure, cancelled modal, webhook delivery, reconciliation).
- [ ] Switched `PAYMENT_MODE=live`, Live Razorpay keys, Live Webhook (`https://<domain>/api/webhooks/razorpay`), and enabled Razorpay **Automatic Capture**.
- [ ] Verified `/health` returns `200 {"ok":true,"db":"connected"}`.
- [ ] Verified `/.env`, `/server.js`, `/package.json`, `/data/catalog.json` return `404`.
- [ ] Verified owner approved Privacy Policy, Terms & Conditions, Shipping, Returns, and business contact info.

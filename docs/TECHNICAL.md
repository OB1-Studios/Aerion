# Aerion technical documentation

BuilderSpace Challenge 2026 · Team lead: Muhammad Aamir Saifi · Repository: https://github.com/OB1-Studios/Aerion · Live: https://aerion-706385395971.asia-south1.run.app

Contents: [1. Overview](#1-project-overview) · [2. Technology stack](#2-technology-stack) · [3. Architecture](#3-architecture) · [4. How the main features work](#4-how-the-main-features-work) · [5. Google technologies](#5-google-technologies) · [6. Data model](#6-data-model) · [7. Security](#7-security) · [8. Reliability and testing](#8-reliability-and-testing) · [9. Setup instructions](#9-setup-instructions) · [10. Deployment on Google Cloud](#10-deployment-on-google-cloud) · [11. Configuration](#11-configuration) · [12. Limits and next steps](#12-limits-and-next-steps)

---

## 1. Project overview

**Aerion** runs the finance back office for Pakistani software houses and IT freelancers who are paid from abroad.

**The problem.** Exporters are paid by SWIFT wire, Payoneer or Wise. Each payment brings paperwork that decides how the income is taxed: the purpose code on the transfer, the bank's ePRC (electronic Proceeds Realization Certificate) proving it was export income, withholding certificates, PSEB registration, and the banking-channel share. Today someone checks all of it by hand, every week, across bank emails, wallet exports and client threads.

**The solution.** Aerion reads the paperwork (bank advices, certificates, photos, SMS alerts, client emails), matches every payment to its invoice, explains fees and exchange rates, spots problems, and drafts the emails and bank letters that fix them. A person approves before anything goes out, and Aerion never moves money.

**The core design rule:** *Gemini reads and rewords; code decides and checks every figure; a person approves.*

**Users:** a software house's owner and finance staff, freelancers, and their outside accountant. Roles: owner, finance, accountant, viewer.

**Main features**

| Area | What it does |
| --- | --- |
| Weekly run | Eight steps every Monday, when mail arrives, or on **Run now**: plan, pull, read, reconcile, flag, draft, send, follow up |
| Reading | PDFs, photos, scans, CSVs, pasted bank SMS. Every extracted value must quote the text it came from |
| Matching | Payments to invoices, transfers between own accounts, fees and FX explained, part payments |
| Problems | Short or duplicate payments, wrong purpose codes, missing ePRCs, overdue invoices, suspicious bank-detail changes, broken promises to pay, high FX spread, low banking-channel share, PSEB renewal |
| Emails | Reminders, payment breakdowns, bank letters; Gemini rewording with the numbers check; supervised or autopilot approval |
| Explain | Any problem explained simply, in English or Urdu |
| Ask your books | Plain-language questions answered from the records |
| Invoices | Invoice editor with payment-route advice, A4 PDFs, retainers, credit notes, write-offs, voids |
| Tax and close | Tax-year file and one-zip tax pack; month-end close with statement checks and a PDF report; ESFCA tracking |
| Team | Invitations, roles, two-factor sign-in, audit log, CSV imports, full data export |
| AI usage | Every Gemini call with its purpose, tokens, cost and time |

---

## 2. Technology stack

| Layer | Technology | Version / notes |
| --- | --- | --- |
| Language | TypeScript on Node.js | TypeScript 5.9; Node 22+ (images use Node 24) |
| Web | Next.js (App Router, Server Components, Server Actions), React | Next.js 16, React 19 |
| Styling | Tailwind CSS | 4; light and dark; charts in plain HTML and CSS |
| Database | PostgreSQL, Drizzle ORM, node-postgres | PostgreSQL 17 on Cloud SQL; 44 tables; SQL migrations |
| Job queue | pg-boss | 12; inside PostgreSQL |
| Sign-in | better-auth | email and password, two-factor codes, anonymous demo sessions |
| Money | decimal.js | exact decimals, never floating point |
| AI | Google Gemini through `@google/genai` | `gemini-3.5-flash-lite` (text), `gemini-3.8-flash` (photos); Vertex AI or an AI Studio key |
| PDF | pdf-lib, unpdf | making invoices and reports, reading bank PDFs |
| Email | ImapFlow, mailparser, Nodemailer | reading the mailbox, sending approved emails |
| Files | Cloud Storage via `@aws-sdk/client-s3` | S3-compatible API; a local folder in development |
| Encryption | AES-256-GCM (Node crypto) | mailbox passwords and backups |
| Testing | Vitest | 281 tests in 35 files, including whole weekly runs on a real database |
| Tooling | pnpm workspaces, tsx, drizzle-kit, embedded-postgres | no Docker needed for development |
| Hosting | Cloud Run, Cloud SQL, Cloud Storage, Secret Manager, Cloud Build, Artifact Registry | region `asia-south1` |
| CI | GitHub Actions | type checks, migrations, tests, production build, Docker images, demo sign-in |

---

## 3. Architecture

Full diagrams: [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) (PNGs in [`docs/diagrams/`](diagrams/)).

![System overview](diagrams/1-system-overview.png)

**Processes.** The code supports two processes over the same packages:

- **web** serves every page and takes every action a person makes. With `RUNS_INLINE=1` it also runs the weekly workflow itself, after the response has gone out (Next.js `after()`).
- **worker** claims queued runs (`FOR UPDATE SKIP LOCKED`, so several can share the queue) and runs the schedules: the Monday 09:00 run, the 15-minute mailbox check, hourly digests, the 02:30 backup and demo clean-up.

The Google Cloud deployment runs **web only**, with `RUNS_INLINE=1`.

**Packages**

| Package | Responsibility | Depends on |
| --- | --- | --- |
| `packages/core` | Pure rules: money, dates, matching, flags, templates, the numbers check. No database or network code | nothing |
| `packages/db` | Drizzle schema, migrations, storage (local or S3-compatible), demo seed | core |
| `packages/engine` | The eight steps, invoices, email, tax pack, month-end, Ask your books, backups, mailbox | core, db |
| `packages/ai` | Gemini and OpenAI-compatible clients, prompts, document readers, writer, question planner, benchmark | engine (interfaces) |
| `apps/web` | Next.js pages, server actions, file routes | engine, ai, db |
| `apps/worker` | Queue, schedules, command line | engine, ai, db |

`engine` defines the `Readers`, `Writer` and `AskPlanner` interfaces; `ai` implements them with Gemini. With no model configured, `engine` uses built-in offline readers, so the product works without AI.

**HTTP routes.** Pages and forms use Server Actions. The JSON and file routes are:

| Route | Purpose |
| --- | --- |
| `/api/auth/[...all]` | better-auth: sign-in, sessions, two-factor |
| `/api/health` | health check with database round trip |
| `/api/w/[ws]/documents/[id]` | a stored document, members only, locked-down headers |
| `/api/w/[ws]/invoices/[id]/pdf` | an invoice PDF |
| `/api/w/[ws]/export`, `/full-export/[id]`, `/tax-pack/[id]` | journal CSV, full data export, tax pack zip |
| `/api/w/[ws]/import-template/[kind]` | CSV templates for imports |
| `/api/w/[ws]/samples/credit-advice` | a simulated credit advice for the demo |

---

## 4. How the main features work

### 4.1 The weekly run (`packages/engine/src/run.ts`, `steps/`)

![The weekly run](diagrams/3-weekly-run.png)

1. **Plan** counts what is waiting (new mail, pending documents, unreconciled money, open invoices and flags, approved emails, retainers due).
2. **Pull** brings in mail from the connected mailbox (read-only IMAP), uploads, SMS and wallet exports. The same file is never stored twice (content-addressed by SHA-256).
3. **Read** classifies and extracts each document and reads each email's intent. Every value must quote the source text; code checks the quote, the IBAN and the plausibility of amounts and dates. Anything read from a picture waits for a person.
4. **Reconcile** links transfers between own accounts, matches credits to invoices by reference and payer, then by payer and amount within a tolerance, and explains fees and FX.
5. **Flag** re-evaluates every rule: opens new problems, closes fixed ones.
6. **Draft** creates due retainer invoices and writes emails and tasks from templates, then runs the numbers check.
7. **Send** sends what a person approved or the policy allows.
8. **Follow up** closes claims and promises once money settles and lists what needs a person.

Each step is saved as a `run_step` row with its output. A failed step stops the run and marks the rest skipped. Running again on the same data changes nothing. A run still marked "running" after 15 minutes (cut off by a restart) is marked failed so it doesn't block later runs.

### 4.2 The numbers check (`packages/core/src/evidence.ts`)

Every amount, date and invoice number in an outgoing email must match a value in the email's evidence, taken from the records. It runs when the email is written and again on the exact text being sent. It catches the right figure in the wrong currency, "750k" for 750, amounts in words, Urdu digits, and links or email addresses the model added.

It can't catch a correct figure used in the wrong place, a deadline without a number, or a false statement with no figure. That's why a person approves by default.

### 4.3 Gemini rewording and explanations (`packages/engine/src/rewrite.ts`, `packages/ai/src/write.ts`)

![Gemini writes, code checks](diagrams/4-gemini-writes-code-checks.png)

Before Gemini sees an email, code replaces every amount, date, name and bank detail with a placeholder. Gemini rewords; code puts the values back and runs the numbers check. Nothing changes until a person presses "Use this version", and they still approve the send. A refused version is shown in red and kept in the audit log. Explanations of problems (English or Urdu) use the same writer and check; an Urdu answer in Roman letters is retried, then refused. Limit: 100 writing calls per workspace per day.

### 4.4 Reading photos (`packages/ai/src/readers.ts`)

Gemini copies the text out of the picture (`transcribe`); that text goes through the same classify, extract and quote checks as any document; the result waits for a person to confirm. After 40 seconds the photo model gives way to the text model. If the model fails, built-in rules try the transcript; with no transcript, a person types it in.

### 4.5 Approval policy (`packages/core/src/policy.ts`)

*Supervised* (default): a person approves every email. *Autopilot*: routine emails go out, sensitive ones wait 30 minutes so anyone can cancel, and some always need a person.

---

## 5. Google technologies

| Google technology | How Aerion uses it | Evidence |
| --- | --- | --- |
| **Gemini** (Vertex AI) | Classifying and extracting documents, copying text from photos, reading email intent, rewording emails, explaining problems in English and Urdu, planning Ask your books questions | AI usage page; each run's page; `model_call` table |
| **Cloud Run** | Hosts the app and the weekly workflow | Live URL |
| **Cloud SQL for PostgreSQL** | All records, sessions, run history, audit log | Health check reports `"db":"ok"` |
| **Cloud Storage** | Documents, photos, invoice PDFs in a private bucket | Uploaded documents open in the app |
| **Secret Manager** | Database URL and password, sign-in secret, encryption key, storage key | No secrets in the repo or image |
| **Cloud Build, Artifact Registry** | Building and storing the image | `cloudbuild.yaml` |
| **Google AI Studio** | Testing the document-reading prompt, including a planted instruction it had to ignore; the API key is the fallback when Vertex AI isn't set up | `docs/google-tools/aistudio-*.jpeg` |
| **Google Stitch** | Exploring the home screen design | `docs/google-tools/stitch-home-screen.jpeg` |

**Measured on the live deployment:** one weekly run on the demo made 25 Gemini calls (8 classify, 8 extract, 9 email intent), all successful, in 11 seconds, for about $0.027. On the free AI Studio key the same run took about 2 minutes because of its 15-requests-a-minute limit.

---

## 6. Data model

![Data model](diagrams/6-data-model.png)

44 tables in PostgreSQL (`packages/db/src/schema.ts`), migrations in `packages/db/drizzle/`.

| Group | Tables |
| --- | --- |
| Sign-in | `user`, `session`, `account`, `verification`, `two_factor` |
| Workspace and team | `workspace`, `member`, `invitation`, `consent`, `notification`, `notification_pref` |
| Clients and invoices | `client`, `client_alias`, `contract`, `invoice`, `invoice_line`, `credit_note`, `invoice_reminder` |
| Money | `receiving_account`, `transaction`, `transfer_link`, `match`, `fx_reference_rate`, `opening_balance` |
| Paperwork and problems | `document`, `compliance_item`, `flag`, `rule`, `client_claim`, `promise_to_pay`, `dispute`, `change_request` |
| Communication | `message`, `draft_action`, `task`, `mailbox_connection`, `demo_inbox_item` |
| Runs and AI | `run`, `run_step`, `model_call` |
| Records and jobs | `audit_event` (append-only), `import_job`, `export_job`, `close_period` |

Every business table carries `workspace_id`. Money columns are exact numerics.

---

## 7. Security

- **Workspace isolation:** every query is scoped to the signed-in member's workspace; a document only counts if its IBAN or legal name matches the business.
- **Roles and sign-in:** owner, finance, accountant, viewer; invitations that work once for 7 days; two-factor sign-in, which a workspace can require by role (also enforced on file routes); failed sign-ins rate-limited.
- **Secrets:** Secret Manager in production; mailbox app passwords and backups sealed with AES-256-GCM; mailbox opened read-only.
- **Files:** served only to members; unsafe types download as plain files; SVG and text get a no-script, sandboxed content policy.
- **Model input:** document text is fenced, and prompts treat instructions inside documents as content. Code checks every value regardless (tested in AI Studio with a planted instruction).
- **Money:** no connection can send a payment. Suspicious bank-detail changes are flagged.
- **Audit:** every action by a person or by Aerion is logged; each Gemini call is stored with model, tokens, cost and time.

---

## 8. Reliability and testing

- **Tests:** 281 Vitest tests in 35 files. `core` rules are tested on their own; `engine` tests seed both demo workspaces and run whole Mondays against a real PostgreSQL, checking the expected matches, flags and drafts. Backups are tested by backing up, restoring into a new database and comparing every row.
- **CI:** every push and pull request runs type checks in all 8 packages, migrations, the full test suite and the production build, then builds the Docker images, starts the stack and checks a demo user can sign in.
- **Works without AI:** offline readers handle the documents they recognise; photos wait for a person.
- **Repeatable:** the same file is never counted twice; a run on unchanged data changes nothing.
- **Failure handling:** each step's error is saved and shown on the run page; Gemini rate limits are waited out; slow photo reads hand over to the text model.
- **Deploys:** a new version goes live as a separate Cloud Run revision with no traffic, is checked on its own URL, then receives traffic.

---

## 9. Setup instructions

You need **Node.js 22+** and **pnpm 10**. Docker isn't needed: PostgreSQL comes embedded.

> Node 25 and newer no longer include corepack: install pnpm with `npm install -g pnpm@10.34.9`, or put `npx pnpm@10.34.9` in front of each command.

```bash
git clone https://github.com/OB1-Studios/Aerion.git
cd Aerion
pnpm install
cp .env.example .env
#   set BETTER_AUTH_SECRET (openssl rand -hex 32) and DEMO_PASSWORD
#   optional: GEMINI_API_KEY from https://aistudio.google.com/apikey

pnpm dev:db          # own terminal: PostgreSQL on port 54329, data in ./.pgdata
pnpm db:migrate      # create the tables
pnpm seed            # load the demo workspaces
pnpm local           # production build on http://localhost:3000, runs in the same process
```

Sign in with **Try the demo**, or as `sana@ravicodeworks.example` with your `DEMO_PASSWORD`. Then press **Run now**, open an email and approve it, and press **Next Monday →** to watch problems close.

| Command | What it does |
| --- | --- |
| `pnpm dev` / `pnpm dev:all` | Hot reload: web only, or web and worker |
| `pnpm test` | All tests (start `pnpm dev:db` first) |
| `pnpm typecheck` | Type checks in every package |
| `pnpm db:generate` | Make a migration after changing the schema |
| `pnpm bench` | Score the document readers against known answers |
| `pnpm backup` / `pnpm backup:list` / `pnpm backup:restore <name> <url>` | Database backups |
| `pnpm --filter @ebo/worker cli run <workspace>` | Run one workspace from the terminal |

---

## 10. Deployment on Google Cloud

Project `gdp-event-uyb54g`, region `asia-south1`.

| Resource | Name and size |
| --- | --- |
| Cloud Run service | `aerion`: 1 vCPU, 1 GiB, 1 instance, CPU always on, service account `aerion-web@…` with `cloudsql.client`, `aiplatform.user`, `secretmanager.secretAccessor` |
| Cloud SQL | `aerion-db`: PostgreSQL 17, `db-g1-small`, 10 GB SSD, database and user `ebo` |
| Cloud Storage | `gdp-event-uyb54g-aerion-docs`: private, uniform access, HMAC key for the S3 API |
| Secret Manager | `aerion-db-url`, `aerion-db-password`, `aerion-auth-secret`, `aerion-encryption-key`, `aerion-s3-secret`, `aerion-demo-password` |
| Artifact Registry | `aerion` (Docker), image `web` |

**Deploy a new version**

```bash
# 1. Build the web image on Cloud Build (cloudbuild.yaml picks the web stage of the Dockerfile)
gcloud builds submit --region=asia-south1 --config cloudbuild.yaml \
  --substitutions _IMAGE=asia-south1-docker.pkg.dev/gdp-event-uyb54g/aerion/web,_TARGET=web .

# 2. Deploy it as a revision with no traffic, and check it on its tagged URL
gcloud run deploy aerion --region=asia-south1 --image=<image>:<build id> --no-traffic --tag=next

# 3. Send it the traffic
gcloud run services update-traffic aerion --region=asia-south1 --to-latest
```

**First deployment** also needs: the APIs enabled (Run, SQL Admin, SQL Component, Cloud Build, Artifact Registry, Secret Manager, Vertex AI, Storage), the resources above, and `gcloud run deploy` with `--add-cloudsql-instances`, `--port=3000`, `--no-cpu-throttling --min-instances=1 --max-instances=1`, the secrets, and the settings in section 11. The README's Deploy section has the full list.

**Database tasks** run from a laptop through the [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy) on port 5433; the script reads secrets from Secret Manager and never prints them:

```powershell
cloud-sql-proxy --address 127.0.0.1 --port 5433 gdp-event-uyb54g:asia-south1:aerion-db   # own terminal
powershell -File scripts\cloud-db.ps1 migrate                 # apply migrations
powershell -File scripts\cloud-db.ps1 reset-demo              # reload the demo workspaces
powershell -File scripts\cloud-db.ps1 restore latest          # restore a backup into an empty database
```

**Elsewhere:** the app also runs with `docker compose up -d --build` anywhere Docker runs; migrations run first and `web` and `worker` start only if they succeed.

---

## 11. Configuration

All settings are environment variables; `.env.example` explains each one.

| Variable | Needed | What it does |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection. On Cloud Run: `postgres://ebo:…@localhost/ebo?host=/cloudsql/<instance>` |
| `BETTER_AUTH_SECRET` | Yes | Signs sessions |
| `BETTER_AUTH_URL` | Yes | The app's public address |
| `APP_ENCRYPTION_KEY` | In production | Seals mailbox passwords and backups. Keep a copy: without it, backups can't be opened |
| `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION` | For Vertex AI | Gemini through the machine's or service account's Google credentials |
| `GEMINI_API_KEY` | Alternative | Gemini with an AI Studio key |
| `GEMINI_MODEL`, `GEMINI_IMAGE_MODEL` | Optional | Override the text and photo models |
| `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET_DOCUMENTS`, `S3_BUCKET_BACKUPS` | Optional | S3-compatible storage (`https://storage.googleapis.com` for Cloud Storage). Empty means a local folder |
| `RUNS_INLINE` | Optional | `1` makes the web process run queued runs itself |
| `DB_POOL_MAX` | Optional | Connections per process (5 on Cloud Run) |
| `DEMO_PASSWORD` | For the demo | Password for the shared demo accounts |

---

## 12. Limits and next steps

**Limits**

- No live connection to banks or wallets; their documents arrive by email or upload.
- Tax and banking rules show as *unverified* until someone checks the source. Aerion doesn't replace a tax adviser.
- iPhone HEIC photos aren't supported yet (JPEG, PNG, WebP only). Photos take 14 to 46 seconds to read.
- The Google Cloud deployment has no worker: no Monday schedule, mailbox checks, digests or nightly backups there. It runs one instance because the sign-in rate limiter keeps its counts in memory. Deploys are run by hand.

**Next steps**

- A worker on Cloud Run plus Cloud Scheduler for the schedules and backups; deploys from GitHub Actions.
- Cloud Vision as a second, independent photo reader, so clean photos could be booked without a person.
- HEIC support, Google sign-in and a Gmail connection.
- Verified tax rules, more banks and payment routes, and pilots with software houses.

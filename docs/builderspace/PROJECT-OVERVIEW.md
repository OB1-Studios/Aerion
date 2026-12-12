# Aerion: the whole project in plain words

## In one paragraph

Aerion runs the finance back office for Pakistani software houses and IT freelancers. When a client abroad pays, Aerion makes sure the money arrived, matches it to the right invoice, and checks that the paperwork is in place for it to count as export income. It reads bank advices, certificates and client emails, spots problems, and drafts the emails and bank letters that fix them. A person approves before anything goes out. **Aerion never moves money.** The name comes from the Aerarium, the public treasury of ancient Rome.

---

## 1. The problem

Pakistani IT exporters are paid from abroad by SWIFT wire, Payoneer or Wise. PayPal and Stripe don't pay out to Pakistan.

Every payment comes with paperwork, and that paperwork decides how the income is taxed:

- **Purpose code** on the transfer. A wrong code means the payment may not count as software export income.
- **ePRC** (electronic Proceeds Realization Certificate): the bank's proof that the money was export income.
- **Withholding certificates** for tax deducted.
- **PSEB registration** (Pakistan Software Export Board), which affects the tax rate.
- **Banking-channel share**: how much of the income came through formal banking channels.

Today someone does this by hand every week. They search bank emails, wallet exports and client threads, compare amounts against invoices, chase clients who paid short, and ask the bank for missing certificates. Mistakes cost money: a short payment nobody noticed, a missing ePRC at tax time, or a fake "our bank details changed" email.

General accounting software (QuickBooks, Xero and similar) records invoices, but it doesn't know about ePRCs, purpose codes or the PSEB rules.

## 2. What Aerion does

### The weekly run

Every Monday at 09:00 Pakistan time, when new mail arrives, or when someone presses **Run now**, Aerion goes through eight steps:

| Step | What happens | Who does it |
| --- | --- | --- |
| 1. Plan | Looks at what is waiting: new mail, open invoices, open problems | Code |
| 2. Pull | Brings in bank advices, certificates, SMS alerts, wallet exports, client replies | Code |
| 3. Read | Turns each document and email into fields. Every value must quote the text it came from | Gemini reads, code checks |
| 4. Reconcile | Links transfers between your own accounts, matches payments to invoices, explains fees and exchange rates | Code |
| 5. Flag | Re-checks every rule; opens new problems and closes fixed ones | Code |
| 6. Draft | Writes retainer invoices, reminder emails, bank letters and tasks | Code (templates), Gemini can reword |
| 7. Send | Sends what a person approved, or what the policy allows | Code, after a person |
| 8. Follow up | Closes promises and claims once the money arrives; lists what needs a person | Code |

Every step is saved, so the run's page shows what happened and why.

### One payment, start to finish

1. A client pays. The bank emails a credit advice, or you take a photo of it.
2. Aerion copies out the text and pulls out the fields. Anything read from a photo waits for a person to confirm.
3. Code checks the account is yours, the amount and date make sense, and every value appears in the text.
4. The payment is matched to its invoice. If USD 750 is missing, Aerion opens a problem.
5. It drafts an email to the client about the shortfall. You approve, edit, ask Gemini to reword it, or reject it.
6. The numbers are checked again on the final text, and the email goes out.
7. When the rest of the money arrives, the problem closes on its own, and the payment goes into the tax-year file with its proof.

### Problems it spots

Short payments, duplicate payments, wrong purpose codes, missing or wrong ePRCs, overdue invoices, suspicious bank-detail changes, broken promises to pay, unconfirmed "we've paid" claims, a high exchange-rate spread, a low banking-channel share, PSEB renewal due, and the tax saving a freelancer would get from PSEB registration.

### Other features

| Area | What it does |
| --- | --- |
| Invoices and clients | Invoices with a PDF and exact payment instructions; monthly retainers drafted automatically; credit notes, write-offs and voids |
| Payment route advice | Suggests how a client should pay, and says why (for example, "the last wire lost USD 25.00 to fees") |
| Documents | PDFs, photos, scans, CSVs, text and pasted bank SMS |
| Emails | Reminders, payment breakdowns, bank letters; Gemini rewording (warmer, firmer, shorter, or your own instruction) |
| Explain a problem | Any problem explained simply, in English or Urdu |
| Ask your books | Questions in plain words ("What does Al Noor owe?"), answered from the records |
| Tax-year file | Every export payment with its proof; one zip for the accountant |
| Month-end close | A checklist per month, bank statement checks, a PDF report |
| Foreign currency account (ESFCA) | Tracks the balance, conversions and how much was kept |
| Team | Owner, finance, accountant and viewer roles; invitations; two-factor sign-in; audit log |
| Import | Clients, open invoices and earlier income from CSV; every row checked, all or nothing |
| Mailbox | Connect any IMAP/SMTP mailbox with an app password, stored encrypted |

## 3. Why you can trust it

The main idea: **AI reads and rewords. Code makes the decisions and checks every figure.**

- **The numbers check.** Every amount, date and invoice number in an email must match the records, once when it's written and again just before it's sent. It also catches the right figure in the wrong currency (EUR 750 instead of USD 750), "750k" for 750, amounts written in words, and Urdu digits.
- **Gemini rewords blind.** Before Gemini rewords an email, every amount, name and bank detail is replaced with a placeholder. Code puts the real values back afterwards, then checks them. Gemini never gets the chance to change a number.
- **Photos wait for a person.** Anything Gemini read from a picture isn't booked until someone confirms it.
- **It works without AI.** If Gemini isn't set up or is down, built-in rules read the documents they recognise, and photos wait for a person.
- **Two approval modes.** *Supervised* (default): a person approves every email. *Autopilot*: routine emails go out, sensitive ones wait 30 minutes so anyone can cancel, and some always need a person.
- **Everything is on the record.** Every action by a person or by Aerion goes in the audit log. Every Gemini call is stored with its model, tokens, cost and time.
- **Workspaces are separate.** Every record belongs to one business, and a document only counts if its IBAN or legal name matches that business.
- **It never moves money.** There's no bank connection that could send a payment.

**What the check can't catch:** a correct figure used in the wrong place (the invoice total called "the balance"), a deadline without a number ("by Friday"), or a false statement with no figure in it. That's why a person approves.

## 4. How it's built

### The parts

```
apps/
  web/          Next.js app: every page, form and API route
  worker/       run queue, schedules, backups, command line
packages/
  core/         pure rules: money, dates, matching, flags, templates, the numbers check
  engine/       the eight steps, plus invoices, email, tax pack, month-end, Ask your books
  ai/           Gemini client, prompts, document readers, rewording, reading benchmark
  db/           database schema, migrations, file storage, demo data
```

`core` has no database or network code, so its rules can be tested on their own. About 32,500 lines of TypeScript in total.

### Technology

| Layer | Technology |
| --- | --- |
| Language | TypeScript on Node.js |
| Web app | Next.js 16 (server-rendered pages, server actions), React 19, Tailwind CSS 4 |
| Database | PostgreSQL with Drizzle ORM |
| Job queue | pg-boss (inside PostgreSQL, so there's no separate queue to run) |
| Sign-in | better-auth: email and password, two-factor codes, anonymous demo sessions |
| Money | decimal.js: exact decimals, never floating point |
| AI | Google Gemini (`gemini-3.5-flash-lite` for text, `gemini-3.8-flash` for photos) |
| PDF | pdf-lib (making), unpdf (reading) |
| Email | ImapFlow, mailparser, Nodemailer |
| Security | AES-256-GCM for mailbox passwords and backups |
| Testing | Vitest: 281 tests, including whole weekly runs on a real database |
| CI | GitHub Actions: type checks, tests, build, Docker images, a demo sign-in |

### Where Gemini is used

| Feature | What Gemini does | What code does |
| --- | --- | --- |
| Reading documents | Classifies each document and pulls out the fields | Checks every value is quoted from the text, and the account is yours |
| Reading photos and scans | Copies out the text | Runs the same checks; a person confirms before booking |
| Reading client emails | Works out what the email means (a payment claim, a promise, a question) | Decides what to do about it |
| Rewording emails | Changes the wording, with values hidden | Puts the values back and checks every figure |
| Explaining a problem | Writes a plain explanation, in English or Urdu | Checks the figures; hides the explanation if one is wrong |
| Ask your books | Works out which question was asked | Runs the query and computes the answer from the records |

### On Google Cloud

The live demo is at **https://aerion-706385395971.asia-south1.run.app** (region `asia-south1`, Mumbai).

| Google Cloud service | What it does |
| --- | --- |
| Cloud Run | Serves the app and runs the weekly workflow |
| Cloud SQL for PostgreSQL | All records, sign-in sessions and run history |
| Cloud Storage | Documents, photos and invoice PDFs, in a private bucket |
| Vertex AI | Every Gemini call, through the app's own service account, so there's no API key to leak |
| Secret Manager | Database password, sign-in secret, encryption key, storage key |
| Cloud Build, Artifact Registry | Build the app's image and keep it |

**Measured on the live app:** one demo run made 25 Gemini calls, all successful, in 11 seconds, for about $0.027. It matched 7 payments, linked 2 transfers, flagged 9 problems, drafted 6 emails and created 3 tasks. On the free Gemini key the same run took about 2 minutes, because of its 15-requests-a-minute limit. The deployment costs about $0.11 an hour while it runs.

## 5. The demo data

The demo is fictional: one software house (Ravi Code Works) and one freelancer (Ayesha Builds), with clients, invoices, payments and documents.

| Account | Role |
| --- | --- |
| `sana@ravicodeworks.example` | Owner of the software house |
| `hamza@ravicodeworks.example` | Finance at the software house |
| `ayesha@ayeshabuilds.example` | Freelancer |
| `qureshi@qureshi-associates.example` | Outside accountant for both |

The password is `DEMO_PASSWORD` from the team's `.env`. **Try the demo** on the sign-in page gives anyone a private copy without signing up. **Next Monday →** moves the demo clock forward a week, so you can watch problems close on their own.

## 6. Limits, stated honestly

- No live connection to banks or wallets. Their documents arrive by email or upload.
- Tax and banking rules show as *unverified* until someone checks the source. Aerion doesn't replace a tax adviser.
- iPhone HEIC photos aren't supported yet; use JPEG, PNG or WebP.
- Photos are slow to read: usually 14 to 46 seconds on the photo model.
- On Google Cloud there's no separate worker yet, so the Monday schedule, the mailbox check, email digests and the nightly backup don't run there. A run starts when someone presses **Run now**.
- The live deployment runs one instance. It can scale out once runs move to a separate worker and the sign-in rate limiter moves out of memory.

## 7. What comes next

- A worker on Cloud Run plus Cloud Scheduler, so the Monday run, mailbox checks and backups run on Google Cloud.
- Cloud Vision as a second, independent reader for photos, so clean photos could be booked without a person.
- HEIC photo support.
- More payment routes and banks, and verified tax rules.
- Google sign-in and Gmail connection.

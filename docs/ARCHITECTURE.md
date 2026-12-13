# Aerion architecture

How Aerion is put together, as deployed on Google Cloud for the BuilderSpace Challenge 2026. The diagrams below render on GitHub; PNG copies are in [`docs/diagrams/`](diagrams/).

Live: https://aerion-706385395971.asia-south1.run.app · Project `gdp-event-uyb54g` · Region `asia-south1` (Mumbai)

---

## 1. System overview on Google Cloud

![System overview](diagrams/1-system-overview.png)

```mermaid
flowchart LR
  user["People<br/>owners, finance,<br/>accountants, demo visitors"]

  subgraph gcp["Google Cloud · project gdp-event-uyb54g · asia-south1"]
    direction LR
    run["<b>Cloud Run</b> · service aerion<br/>Next.js web app<br/>+ the weekly workflow (RUNS_INLINE)<br/>1 vCPU · 1 GiB · CPU always on"]
    sql[("<b>Cloud SQL</b><br/>PostgreSQL 17 · aerion-db<br/>records, sessions,<br/>run history, audit log")]
    gcs[("<b>Cloud Storage</b><br/>private bucket<br/>documents, photos,<br/>invoice PDFs")]
    vertex["<b>Vertex AI</b><br/>Gemini 3.5 Flash-Lite (text)<br/>Gemini 3.8 Flash (photos)"]
    secrets["<b>Secret Manager</b><br/>DB URL, auth secret,<br/>encryption key, storage key"]
    build["<b>Cloud Build</b> → <b>Artifact Registry</b><br/>image built from the Dockerfile"]
  end

  mail["Business mailbox<br/>IMAP in · SMTP out<br/>(optional)"]
  gh["GitHub<br/>source + CI"]

  user -- HTTPS --> run
  run -- "Cloud SQL socket" --> sql
  run -- "S3-compatible API (HMAC key)" --> gcs
  run -- "service account, no API key" --> vertex
  secrets -. "mounted as env at start" .-> run
  build -. "image" .-> run
  run -- "IMAP / SMTP" --> mail
  gh -. "gcloud builds submit" .-> build
```

| Part | Google Cloud service | Why this choice |
| --- | --- | --- |
| Web app and workflow | Cloud Run | Runs the existing container with no servers to manage. One instance with the CPU always on, so a run keeps going after the page has answered |
| Records | Cloud SQL for PostgreSQL 17 | Relational data with exact decimal amounts and transactions: imports are all or nothing, backups restore every row exactly |
| Files | Cloud Storage | Private bucket, reached through the S3-compatible API the app already supports |
| AI | Gemini on Vertex AI | Reads photos, scans and Urdu; billed to the project; the app's service account has permission, so there's no key to leak |
| Secrets | Secret Manager | Nothing secret in the image or the repository |
| Build | Cloud Build, Artifact Registry | Builds the image from the repo's `Dockerfile` on Google's machines |

---

## 2. Code structure

![Code structure](diagrams/2-code-structure.png)

```mermaid
flowchart LR
  subgraph apps["apps/"]
    web["<b>web</b><br/>Next.js 16 · React 19<br/>pages, server actions, file routes"]
    worker["<b>worker</b><br/>pg-boss queue and schedules,<br/>backups, command line"]
  end
  subgraph packages["packages/"]
    engine["<b>engine</b><br/>the eight steps, invoices, email,<br/>tax pack, month-end, Ask your books"]
    ai["<b>ai</b><br/>Gemini client, prompts,<br/>readers, writer, benchmark"]
    core["<b>core</b><br/>pure rules: money, dates, matching,<br/>flags, templates, the numbers check"]
    db["<b>db</b><br/>Drizzle schema (44 tables),<br/>migrations, storage, demo data"]
  end
  web --> engine
  web --> ai
  worker --> engine
  worker --> ai
  ai --> engine
  engine --> core
  engine --> db
  db --> core
```

`core` has no database or network code, so every rule can be tested on its own. `ai` implements the reader and writer interfaces that `engine` defines; when no model is set up, `engine` uses its built-in rules instead.

---

## 3. The weekly run

Every Monday at 09:00 Pakistan time, when new mail arrives, or when someone presses **Run now**. Each step is saved as a `run_step` row; if one fails, the rest are marked skipped.

![The weekly run](diagrams/3-weekly-run.png)

```mermaid
flowchart LR
  plan["1 · Plan<br/>what is waiting"] --> pull["2 · Pull<br/>mail, uploads,<br/>SMS, exports"]
  pull --> read["3 · Read<br/>Gemini classifies<br/>and extracts;<br/>code checks quotes"]
  read --> rec["4 · Reconcile<br/>match payments<br/>to invoices,<br/>explain fees and FX"]
  rec --> flag["5 · Flag<br/>re-check every rule,<br/>open and close<br/>problems"]
  flag --> draft["6 · Draft<br/>retainer invoices,<br/>emails, tasks;<br/>numbers check"]
  draft --> send["7 · Send<br/>what a person<br/>approved or the<br/>policy allows"]
  send --> follow["8 · Follow up<br/>close claims and<br/>promises; list what<br/>needs a person"]
  classDef model fill:#e8f0fe,stroke:#4285f4,color:#1a1a1a
  classDef person fill:#fdf3e1,stroke:#c9a15f,color:#1a1a1a
  class read model
  class send person
```

Measured on the live deployment: one run on the demo office made 25 Gemini calls (8 classify, 8 extract, 9 email intent), all successful, in 11 seconds, for about $0.027. It matched 7 payments, linked 2 transfers, opened 9 problems, drafted 6 emails and created 3 tasks.

---

## 4. Gemini writes, code checks

The safeguard that lets a finance team trust model output.

![Gemini writes, code checks](diagrams/4-gemini-writes-code-checks.png)

```mermaid
sequenceDiagram
  autonumber
  actor P as Person
  participant E as Engine (code)
  participant G as Gemini (Vertex AI)
  participant R as Records (Cloud SQL)
  P->>E: "Reword it: firmer"
  E->>R: load the draft and its evidence
  E->>E: swap every amount, date, name and<br/>bank detail for a placeholder
  E->>G: placeholder text + instruction
  G-->>E: reworded text, still with placeholders
  E->>E: put the real values back
  E->>R: numbers check: every figure must trace to a record
  alt every figure traces
    E-->>P: shown in green, "Use this version"
    P->>E: approve
    E->>E: numbers check again on the exact text
    E->>P: sent
  else a figure isn't in the records
    E-->>P: held, shown in red, kept in the audit log
  end
```

The same check applies to text a person types, and to Gemini's plain-language explanations of problems (English or Urdu). It also catches the right figure in the wrong currency, "750k" for 750, amounts in words and Urdu digits.

---

## 5. One payment, from photo to tax file

![One payment](diagrams/5-one-payment.png)

```mermaid
flowchart LR
  photo["Photo or email of a<br/>bank credit advice"] --> transcribe["Gemini copies out the text<br/>(photos and scans)"]
  transcribe --> extract["Gemini classifies and extracts fields,<br/>quoting the text for each"]
  extract --> check{"Code checks:<br/>quotes present? our IBAN?<br/>amount and date sensible?"}
  check -- "from a picture,<br/>or a check failed" --> review["A person confirms<br/>or corrects"]
  check -- "text document,<br/>all checks pass" --> book["Booked as a transaction"]
  review --> book
  book --> match{"Matched to an invoice?"}
  match -- "short by USD 750" --> problem["Problem opened,<br/>email drafted for approval"]
  match -- "paid in full" --> file["Tax-year file,<br/>with its ePRC"]
  problem -- "the rest arrives" --> file
```

---

## 6. Data model (main tables)

![Data model](diagrams/6-data-model.png)

```mermaid
erDiagram
  workspace ||--o{ member : has
  workspace ||--o{ client : has
  workspace ||--o{ receiving_account : has
  client ||--o{ invoice : billed
  invoice ||--o{ invoice_line : contains
  workspace ||--o{ document : stores
  document ||--o{ transaction : "becomes"
  transaction ||--o{ match : "pays via"
  invoice ||--o{ match : "paid by"
  transaction ||--o{ compliance_item : "needs (ePRC, certificates)"
  workspace ||--o{ flag : "problems"
  flag ||--o{ draft_action : "fixed by"
  workspace ||--o{ run : "weekly runs"
  run ||--o{ run_step : "eight steps"
  run ||--o{ model_call : "Gemini calls"
  workspace ||--o{ audit_event : "append-only log"
```

44 tables in total, every business record scoped to one workspace. Amounts are exact numerics. `audit_event` is append-only. `model_call` records each Gemini call's purpose, model, tokens, cost, time and outcome, which feeds the run page and the AI usage page.

---

## 7. Security boundaries

- **Sign-in:** better-auth sessions in Cloud SQL; optional two-factor sign-in, which a workspace can require by role.
- **Workspaces:** every query is scoped to the signed-in member's workspace; a document only counts if its IBAN or legal name matches the business.
- **Roles:** owner, finance, accountant, viewer. Only some roles can approve, export or reopen a closed month.
- **Files:** served only to members, as downloads unless they're a safe type, with a locked-down content policy.
- **Secrets:** deployment secrets in Secret Manager; mailbox passwords and backups sealed with AES-256-GCM.
- **Model input:** document text is fenced and the prompts say instructions inside documents are content, not commands. Code checks every value regardless.
- **Money:** there is no connection that can send a payment.

---

## 8. Deployment flow

![Deployment flow](diagrams/7-deployment-flow.png)

```mermaid
flowchart LR
  dev["Developer laptop"] -- "git push" --> gh["GitHub"]
  gh -- "CI: typecheck, 281 tests,<br/>build, Docker images" --> ok["Checks pass"]
  dev -- "gcloud builds submit" --> cb["Cloud Build"]
  cb --> ar["Artifact Registry<br/>web image"]
  ar -- "gcloud run deploy<br/>(new revision, no traffic)" --> rev["Tagged test revision"]
  rev -- "checked, then traffic switched" --> live["Live revision"]
  dev -- "Cloud SQL Auth Proxy<br/>scripts/cloud-db.ps1" --> sqlm["Migrations,<br/>demo data, restore"]
```

## Known limits of this deployment

- No separate worker service yet: the Monday schedule, mailbox checks, digests and nightly backups don't run on Google Cloud. Next step: a worker on Cloud Run plus Cloud Scheduler.
- One Cloud Run instance: the sign-in rate limiter keeps its counts in memory. Scaling out needs it in the database first.
- Deploys are run by hand from a laptop.

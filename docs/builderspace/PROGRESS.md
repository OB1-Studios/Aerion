# BuilderSpace progress and handover

For whoever (person or agent) picks this up next. Event: 2026-12-12. Branch: `builderspace`; push after every checkpoint.

This repository is **public**. The research reports in `docs/builderspace/research/` are kept out of git on purpose and exist only on the team's machine. Never commit `.env`, keys, or that folder.

## Rules

- Create or bill nothing on Google Cloud or Firebase beyond the budget (see Checkpoint 7); the owner confirmed the credits on 2026-12-12.
- Train nothing on Kaggle without the owner's approval.
- Send only SIMULATED documents to the Gemini free tier.
- Code decides; the model only reads. Anything read from a picture waits for a person.

## Plan

| # | Work | Status |
| --- | --- | --- |
| 1 | Gemini reads photos, screenshots and scanned PDFs | done, checked on the real Gemini |
| 2 | Simpler screens: six sidebar sections, tabs, a More page; no Vultr in the app | done |
| 3 | "Gemini writes, code checks": a wrong number is blocked live | done, checked on the real Gemini |

Not tonight: Google sign-in and Gmail, live agent feed, Firestore, Kaggle training.

## Change log

### Checkpoint 1: pictures are read by Gemini (2026-12-11)

How a photo flows now: Gemini copies its text out (`transcribe`) -> that text goes through the existing classify, extract and quote checks -> the document waits for a person with its fields filled in -> they confirm -> it is booked and matched.

- `packages/ai/src/gemini.ts` (new): Gemini through `@google/genai` 3.9, `generateContent`. Retries 429 and 5xx. Key or Vertex AI.
- `packages/ai/src/index.ts`: `aiFromEnv()` is the one place that picks the model. `GEMINI_API_KEY` wins; the old `VULTR_INFERENCE_*` settings still work for any OpenAI-compatible server (a self-hosted Gemma, say), text only.
- `packages/ai/src/readers.ts`, `prompts.ts`: the picture path. If the model fails, the built-in rules try the transcript; with no transcript, a person types it in.
- `packages/engine/src/steps/read.ts`: nothing read from a picture is booked until a person confirms, because the transcript is itself a model's reading. An uploaded picture nobody could read now goes to a person; before, it was silently marked "skipped".
- Web: the document page shows the copied-out text; sign-up, settings and documents name Gemini. `CONSENT_VERSION` is bumped because the AI processor changed.
- Tests: `packages/ai/test/pictures.test.ts`, and a photo case in `packages/engine/test/engine.test.ts`.

### Checkpoint 2: ready to demo (2026-12-11)

- The confirm form shows what was read first and folds the empty fields away. After confirming, the page credits Gemini and the person.
- Demo photo of a SIMULATED advice, paying the oldest open invoice (run the workflow once first):
  `pnpm -s --filter @ebo/worker cli sample-advice ravi-code-works | python3 scripts/demo-photo.py advice.jpg`
- Fixed: sample advices and generated statements could be dated on a Sunday.
- Checked in a real browser (Firefox): upload, read, confirm, booked as USD 2,900.00. 264 tests pass.

### Checkpoint 3: simpler screens, nothing removed (2026-12-11)

Owner's rule: **hide, don't remove**. Everyday things stay up front; every other option stays reachable within 2-3 clicks.

- `apps/web/src/lib/tools.ts` lists every tool once. The sidebar (Home, Money, Documents, Tax file, Ask your books, More), the tabs across the top and the More page all come from it: add a tool there and it shows up everywhere.
- Home: one-tap "Add a photo or document"; four numbers (owed, banked this tax year, proof of export income, needs you); Action Center; insights, with the PSEB saving estimate for freelancers. Charts, recent activity and two older numbers fold under "Charts and recent activity".
- Uploading one file opens its own page, where the reading appears.
- Vultr is gone from the app's screens. The settings card with live Vultr status went with it, since that deployment no longer exists. `packages/vultr`, `infra/` and the README still mention it: clean up with the Google deploy.
- Fixed: overdue reminders told clients the number of business days ("8 days past its due date") when 12 had passed. Emails now give plain days; the reminder schedule still counts business days.
- Checked by crawling both demo workspaces: every page is within 3 clicks and nothing is broken.

### Checkpoint 4: Gemini writes, code checks (2026-12-11)

- **Reword an email** (any waiting email -> "Reword it with Gemini"): Warmer, Firmer, Shorter, or say what to change. The model gets the text with every amount, date, name and bank detail replaced by a placeholder; code fills them in and checks every figure. Nothing changes until a person presses "Use this version", and they still approve the send. A refused version shows in red and goes in the audit history.
- **Explain a problem** (any flag -> "Explain it simply", or in Urdu): same writer, same check. If it fails, the explanation isn't shown.
- The numbers check (`packages/core/src/evidence.ts`) had holes, now closed: it accepted the right figure in the wrong currency (EUR 750 for USD 750), "750k" for 750, amounts in words, and Urdu digits. It also refuses links and email addresses the model adds.
- Code: `packages/engine/src/rewrite.ts`, `packages/ai/src/write.ts`, `drafts/[id]/rewrite.tsx`, `flags/[id]/explain.tsx`, `components/numbers.tsx`. Limit: 100 writing calls per workspace per day.
- The check can't catch a right figure used in the wrong place (the invoice total called "the balance"), a deadline without a number ("by Friday"), or a wrong claim with no figure in it. That's why a person still approves.

**On stage:** Home -> the "USD 750.00 short" email -> Review -> type "Say they still owe us USD 900.00" -> Reword -> blocked in red. Then Warmer -> green -> Use this version.

### Checkpoint 5: tried on the real Gemini (2026-12-11)

The key is in `.env`. Both default models exist on it. In a browser, on simulated data: photo -> every field right -> confirmed -> booked and matched; a wrong amount blocked; Urdu and English explanations.

- **The free key allows 15 requests a minute per model**, and "Run now" on the office demo makes about 25. Aerion now waits as long as Google asks (a full run takes about 2 minutes; without a key, seconds). It used to give up and use the built-in rules.
- **Photos are slow on `gemini-3.8-flash`: 14 to 46 seconds usually, once 128.** After 40 seconds the everyday model takes over. `gemini-3.5-flash-lite` takes 2 to 10 and read clean photos perfectly, but misread digits on one of three bad ones (two with less thinking) while claiming it could read everything. Hence 3.8 is the default. For a live demo with a clean photo, `GEMINI_IMAGE_MODEL=gemini-3.5-flash-lite` in `.env` is faster.
- `gemini-3.5-flash`, `3.6-flash` and `3.7-flash` were no faster.
- Asked for Urdu, Gemini tended to use Roman letters; the prompt is stronger now, and a Roman answer is retried, then refused.

### Checkpoint 6: README rewritten (2026-12-11)

- At the owner's request the README names no cloud or AI vendor and no hackathon: what Aerion does, the flow, the tech stack, how to run and deploy it. Screenshots are from the new screens; pick ones that show no model name when retaking them.
- The old vendor drawings (`assets/deploy.svg`, `assets/benchmark.svg`) are deleted; they're in git history.
- Fixed: `docker-compose.yml` didn't pass the Gemini settings to the containers, so AI would have been off in a Docker deployment. Not tried: Docker isn't installed on this machine.

### Checkpoint 7: live on Google Cloud (2026-12-12)

The owner confirmed the credits. Project `gdp-event-uyb54g`, region `asia-south1`. Live at https://aerion-706385395971.asia-south1.run.app. Each day's credit comes as a **new billing account** (same name, "GDP Event Credit: BuilderSpace 2026"); when the old one closes, the project's billing is cut and Cloud SQL is suspended. Fix: `gcloud billing projects link gdp-event-uyb54g --billing-account=<new id>`, then wait about 10 minutes for the database to resume (`gcloud sql instances describe aerion-db --format="value(state)"` shows `RUNNABLE`). Nothing is lost. Re-create the budget on the new account. On 2026-12-12 the account is `01869C-3810D9-E377E5`.

- **Cloud Run** `aerion`: the `web` image with `RUNS_INLINE=1`, 1 vCPU, 1 GiB, one instance, CPU always on (Next's `after()` needs it to finish a run). Service account `aerion-web@…`.
- **Cloud SQL** `aerion-db`: Postgres 17, `db-g1-small`, 10 GB, no backups. Migrated, demo loaded with `reset-demo`.
- **Cloud Storage** `gdp-event-uyb54g-aerion-docs` (private) through the S3 API with an HMAC key; **Secret Manager** holds `aerion-db-url`, `aerion-db-password`, `aerion-auth-secret`, `aerion-encryption-key`, `aerion-s3-secret`, `aerion-demo-password` (the last matches `DEMO_PASSWORD` in this machine's `.env`).
- **Gemini on Vertex AI**, no key: lifts the free key's 15-a-minute limit. Checked with a real call from a laptop; not yet checked from Cloud Run (press Run now, then look for Gemini calls on the run's page).
- **Budget** "Aerion hackathon": emails at $2.50, $4.50 and $5. Running cost about $0.11 an hour.
- New: `cloudbuild.yaml` (builds the `web` stage), `.gcloudignore`, `scripts/cloud-db.ps1` (migrate, reset-demo, restore through the Cloud SQL Auth Proxy on port 5433).
- The README now names Google Cloud and Gemini, at the owner's request: the judges score evidence of Google technology. This reverses the rule in Checkpoint 6.
- Also fixed: a run cut off by a restart stayed "running" for good and stopped new mail starting runs (`packages/engine/src/abandoned.ts`); `pnpm db:migrate` did nothing on Windows; the local test database allowed too few connections for `pnpm test`.
- Not on Google Cloud: no worker, so no Monday schedule, mailbox check, digests or nightly backup. Deploys are run by hand from a laptop.

**Moving the teammate's data:** `pnpm backup` on his laptop; copy the file into `.backups/db/` here and his `.storage/ws` to `gs://gdp-event-uyb54g-aerion-docs/`; delete and recreate the `ebo` database (the restore refuses one with data); start the proxy; set `$env:BACKUP_KEY` to his `APP_ENCRYPTION_KEY` (or `BETTER_AUTH_SECRET` if that's empty); `powershell -File scripts\cloud-db.ps1 restore latest`.

## Stage checklist

1. `pnpm dev:db`, then `pnpm local` (http://localhost:3000).
2. **At least 5 minutes before:** Reset, then Run now, and wait for it to finish. Don't press either on stage.
3. Make the demo photo after that run, so it pays an open invoice (command under Checkpoint 2). Upload it once in rehearsal, then Reset and Run now again: the same file is refused as a duplicate.
4. If Gemini is down: the numbers check works without it (Edit -> change 750.00 to 900.00 -> Save and check).

## Next step

Rehearse on the live URL. Check that a run there shows Gemini calls. Record the demo video. Move the teammate's data if it has more than the demo.

## Not verified yet

- The free key's daily limit (see https://ai.dev/rate-limit). Prices in `catalog.ts` come from Google's docs.

## Known gaps

- iPhone HEIC photos are refused at upload (PNG, JPEG and WebP only).
- Cloud Vision as a second, independent reader (which could let pictures through without a person) needs the Google Cloud credits.
- Older behaviour, left alone: an ePRC with a failed quote check goes to a person but is also applied.

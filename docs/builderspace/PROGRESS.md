# BuilderSpace progress and handover

For whoever (person or agent) picks this up next. Event: 2026-12-12. Branch: `builderspace`; push after every checkpoint.

This repository is **public**. The research reports in `docs/builderspace/research/` are kept out of git on purpose and exist only on the team's machine. Never commit `.env`, keys, or that folder.

## Rules

- Create or bill nothing on Google Cloud or Firebase until the owner confirms the credits are claimed.
- Train nothing on Kaggle without the owner's approval.
- Send only SIMULATED documents to the Gemini free tier.
- Code decides; the model only reads. Anything read from a picture waits for a person.

## Plan

| # | Work | Status |
| --- | --- | --- |
| 1 | Gemini reads photos, screenshots and scanned PDFs | built and tested against a stand-in Gemini; needs a real key to try |
| 2 | Simpler screens: six sidebar sections, tabs, a More page; no Vultr in the app | done |
| 3 | "Gemini writes, code checks": a wrong number is blocked live | built and tested against a stand-in Gemini; needs a real key to try |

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

## Next step

1. The owner puts a key in `.env` as `GEMINI_API_KEY=` (https://aistudio.google.com/apikey).
2. `pnpm --filter @ebo/ai models`, then `pnpm --filter @ebo/ai try <photo.jpg>`.
3. The SDK calls the `v1` API by default. If Google rejects a setting, try `GOOGLE_GENAI_API_VERSION=v1beta`.
4. Rehearse the stage steps above on the real model. If it declines to write the wrong figure (it may, being well behaved), type it by hand instead: Edit -> change 750.00 to 900.00 -> Save and check. That is held the same way, and needs no Gemini.

## Not verified yet

- **No real Gemini call has been made**: there is no key yet. Model names (`gemini-3.5-flash-lite`, `gemini-3.8-flash`) and prices come from Google's docs; check with `pnpm --filter @ebo/ai models` and change them with `GEMINI_MODEL` / `GEMINI_IMAGE_MODEL`.

## Known gaps

- iPhone HEIC photos are refused at upload (PNG, JPEG and WebP only).
- Cloud Vision as a second, independent reader (which could let pictures through without a person) needs the Google Cloud credits.
- Older behaviour, left alone: an ePRC with a failed quote check goes to a person but is also applied.

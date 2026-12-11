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
| 1 | Gemini reads photos, screenshots and scanned PDFs | in progress |
| 2 | Cut-down freelancer view: four menu items, no Vultr or Agent Rush branding | not started |
| 3 | "Gemini writes, code checks": a wrong number is blocked live | not started |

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

## Not verified yet

- **No real Gemini call has been made**: there is no key yet. Model names (`gemini-3.5-flash-lite`, `gemini-3.8-flash`) and prices come from Google's docs; check with `pnpm --filter @ebo/ai models` and change them with `GEMINI_MODEL` / `GEMINI_IMAGE_MODEL`.

## Known gaps

- iPhone HEIC photos are refused at upload (PNG, JPEG and WebP only).
- Cloud Vision as a second, independent reader (which could let pictures through without a person) needs the Google Cloud credits.
- Older behaviour, left alone: an ePRC with a failed quote check goes to a person but is also applied.

# Project Change Desk

A submission for the FUTÉ Full-Stack AI Developer Practical Assessment.

Design uploads a revised project brief. AI lists what changed, with quotes from both versions. A reviewer approves or rejects each change. Marketing and Sales then see the approved change and an alert, and a 3D model of the project updates to match. Two client organisations, Alpha and Beta, run on one codebase.

![A reviewer comparing the approved and proposed designs of Cedar Heights, with quotes from both versions beside the 3D model](docs/screenshots/review.png)

## Status

| | |
| --- | --- |
| Repository | <https://github.com/deepanshu-sharma425/fute-assignment> |
| Cloud URL | **Not deployed yet.** To be added here after the first Vercel deployment |
| Test account password | Shared privately, never in this repository |
| Hours spent | _to be completed by the candidate_ |

**Not finished, or not yet shown to work:**

- **OpenAI's own API has not been called live.** No OpenAI key was available. The OpenAI integration is written and tested against a stand-in server. Live comparisons run through Groq (`openai/gpt-oss-120b`), with the same OpenAI SDK, prompt and output schema. Setting `AI_PROVIDER=openai` and a key switches over.
- **Cloud hosting is still to be demonstrated.** The Neon Postgres database exists with the first migration and all accounts. The second migration is applied as part of deployment.

## Requirements

Section numbers follow the assessment brief.

| Brief | Requirement | Where it is | Proven by |
| --- | --- | --- | --- |
| 03 | React or Next.js, Node.js, PostgreSQL | Next.js 16 on Node, Postgres | [package.json](package.json) |
| 03 | OpenAI API, cloud hosting | [lib/ai/hosted.ts](lib/ai/hosted.ts), [Deployment](#deployment) | **Still to be demonstrated.** See [Status](#status) |
| 03 | Keys never in browser code or the repository | Read on the server only, in [lib/ai/hosted.ts](lib/ai/hosted.ts) | `.env*` files are ignored by git, except the blank example |
| 04 | Two organisations with separate projects, seeded accounts, working login | [config/organisations/](config/organisations/), [lib/auth.ts](lib/auth.ts) | [access.test.ts](tests/access.test.ts) |
| 04 | Own organisation only, permissions enforced on the server | [lib/db.ts](lib/db.ts), [lib/permissions.ts](lib/permissions.ts) | [access.test.ts](tests/access.test.ts) |
| 05 | TXT and text PDF upload. Original, version, uploader and time stored, never overwritten | [lib/files.ts](lib/files.ts), [projects.ts](lib/services/projects.ts) | [workflow.test.ts](tests/workflow.test.ts), [parsing.test.ts](tests/parsing.test.ts), [access.test.ts](tests/access.test.ts) |
| 05 | Structured AI summary: old and new value, evidence from both, department, action | [lib/ai/types.ts](lib/ai/types.ts), [comparisons.ts](lib/services/comparisons.ts) | [openai.test.ts](tests/openai.test.ts) |
| 05 | Uncertain or inferred impacts labelled | [lib/ai/verify.ts](lib/ai/verify.ts) | [parsing.test.ts](tests/parsing.test.ts) |
| 05 | Pending review, approve or reject with a comment, decision history | [changes.ts](lib/services/changes.ts), **Review** page | [workflow.test.ts](tests/workflow.test.ts) |
| 05 | Only approved changes become current and appear in the feed | `decideChange` in [changes.ts](lib/services/changes.ts) | [workflow.test.ts](tests/workflow.test.ts) |
| 05 | In-app alerts for affected departments after approval | [alerts.ts](lib/services/alerts.ts), **Alerts** page | [workflow.test.ts](tests/workflow.test.ts) |
| 06 | Invalid files, missing data and AI timeouts handled, with retry | [lib/files.ts](lib/files.ts), [comparisons.ts](lib/services/comparisons.ts) | [workflow.test.ts](tests/workflow.test.ts), [openai.test.ts](tests/openai.test.ts) |
| 06 | Configuration for name, branding and approval settings. Beta added without copying code | [config/organisations/](config/organisations/), [lib/onboard.ts](lib/onboard.ts) | See [Adding organisations](#adding-organisations) |
| 06 | A test for access control, and one for workflow or AI parsing | [tests/](tests/) | `npm test`: 68 tests |
| 07 | Setup, environment variables, architecture, schema, tests, limitations, AI use, cost, deployment | This file, [db/migrations/](db/migrations/) | |

## Run it locally

You need Node 22.18 or later. No database server is required: by default the app uses PGlite, which is Postgres compiled to run inside Node.

```bash
npm install
npm run setup    # writes .env.local, applies the schema, creates both organisations
npm run dev      # http://localhost:3000
```

Then set `AI_PROVIDER` and the matching key in `.env.local`. With `AI_PROVIDER=offline` the app uses simple rules instead of AI, and says so on screen. After pulling a newer version, stop the dev server and run `npm run setup` again to apply any new migration. It keeps existing data.

| Account | Role |
| --- | --- |
| `designer@alpha.example` | Uploads briefs, runs comparisons |
| `reviewer@alpha.example` | Approves or rejects, starts new designs |
| `marketing@alpha.example` | Sees approved changes and Marketing alerts |
| `reviewer@beta.example` | Reviewer in the other organisation |
| `sales@alpha.example`, `designer@beta.example` | Extra accounts, to show Sales alerts and Beta uploads |

The password is `SEED_PASSWORD` in `.env.local`. It is random for each installation. On the sign-in page, clicking an email fills it in. The Alpha and Beta switch there is only for show: the account decides which organisation opens.

### Try the workflow

1. As the Alpha designer, upload `samples/alpha-project-a-v1.txt`, then `alpha-project-a-v2.txt`, and click **Run AI comparison**. Three changes are waiting: facade, clubhouse area and sales gallery opening.
2. As the Alpha reviewer, open **Review** and approve one. Rejecting needs a comment.
3. As Alpha marketing, see the change under **Approved changes** and the message under **Alerts**. Undecided changes are not visible.
4. As the Beta reviewer, open the Alpha project's address, or `/api/projects/<its id>`. Both answer "not found".
5. As Alpha marketing, `POST` to `/api/changes/<change id>/decision`. It answers 403.

Beta already has its version 1 loaded.

### Sample briefs

| Files in [samples/](samples/) | Source |
| --- | --- |
| `alpha-project-a-v1`, `alpha-project-a-v2`, `beta-project-b-v1` | The assessment's test data, word for word |
| `alpha-project-a-v3`, `beta-project-b-v2`, `alpha-design-2-v1`, `alpha-design-2-v2` | Extra. Invented for this project to show larger changes and a second design. Not needed for any requirement |

No real client data is used.

### Commands and tests

| Command | What it does |
| --- | --- |
| `npm test` | All tests, on in-memory Postgres |
| `TEST_DATABASE_URL=postgres://… npm test` | The same tests on a real server, using throwaway databases |
| `npm run typecheck`, `npm run build` | Type check and production build |
| `npm run db:reset` | Clears the local database. Refuses to run on a real server |
| `npm run onboard -- config/organisations/beta.json` | Adds or updates an organisation |
| `npm run passwords` | Gives the existing accounts the current `SEED_PASSWORD` and signs them out |
| `npm run models` | Rebuilds the sample 3D files in [models/](models/) |

The tests cover organisation isolation, roles, sign-in, the full approval workflow, reading and checking AI answers, AI failures, designs and the 3D model. [CI](.github/workflows/ci.yml) is set up to run them on in-memory Postgres and on a real Postgres server for every push.

### Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | `pglite://.data/pg` or a Postgres URL |
| `AI_PROVIDER` | `openai`, `groq` or `offline` |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Used when the provider is `openai` |
| `GROQ_API_KEY`, `GROQ_MODEL` | Used when the provider is `groq` |
| `AI_TIMEOUT_MS` | How long to wait for the AI. Default 25000 |
| `AI_INPUT_PRICE`, `AI_OUTPUT_PRICE` | USD per million tokens, for the cost log |
| `SEED_PASSWORD` | Password for accounts created by onboarding. Not needed by the running app |

## Architecture

```mermaid
flowchart LR
  B[Browser<br>React + three.js] -->|session cookie| N[Next.js on Node<br>pages and /api routes]
  N --> S[lib/services<br>role check, workflow]
  S -->|one transaction per action,<br>app.org_id set| P[(Postgres<br>row-level security)]
  S -->|key stays on the server| A[AI provider<br>strict JSON schema]
  A -->|untrusted answer| V[lib/ai/verify.ts<br>checks every quote]
  V --> P
```

Pages and API routes call the same functions in `lib/services`, so a permission check cannot exist in one and be missing from the other.

| Path | Contents |
| --- | --- |
| [lib/permissions.ts](lib/permissions.ts) | Every role rule |
| [lib/db.ts](lib/db.ts) | Database access and organisation scoping |
| [lib/services/](lib/services/) | Projects and versions, comparisons, changes and decisions, alerts |
| [lib/ai/](lib/ai/) | Providers, output schema, verification |
| [lib/model/](lib/model/) | 3D model built from the brief's values |
| [db/migrations/](db/migrations/) | Schema |
| [config/organisations/](config/organisations/) | One file per client organisation |

### Database

```mermaid
erDiagram
  organisations ||--o{ users : has
  organisations ||--o{ projects : has
  projects ||--o{ projects : "further designs"
  projects ||--o{ document_versions : "keeps every"
  projects ||--o{ project_facts : "current approved values"
  document_versions ||--o| comparisons : "compared in"
  comparisons ||--o{ changes : finds
  comparisons ||--o{ ai_calls : "logs cost"
  changes ||--o{ change_impacts : affects
  changes ||--o| decisions : "decided by"
  change_impacts ||--o| alerts : "sent on approval"
```

The schema is in [db/migrations/](db/migrations/): `001_init.sql` creates everything, and `002_designs.sql` lets a project hold several designs. SQLite is not used. Local and cloud databases both run Postgres with the same migrations.

### How organisations are kept apart

1. The organisation comes from the session row, never from the request.
2. Every query filters on `org_id`.
3. Each request's transaction runs as a restricted role with row-level security, so a query that forgets its filter still returns nothing from another organisation.
4. Composite foreign keys stop a row in one organisation from pointing at another's.

Another organisation's record returns 404, the same as one that does not exist, so ids cannot be probed.

### How approval is protected

One function, `decideChange`, records decisions. A database trigger refuses to mark a change approved unless a reviewer's decision row exists and the evidence was verified. The application role cannot edit or delete stored versions or decisions.

### When the AI is wrong or slow

- **Invented change:** each quote must appear in the stored document and contain the claimed value. If not, the change is shown as unverified and cannot be approved.
- **Missed change:** a plain field comparison runs alongside the AI and warns the reviewer about anything left out.
- **Inferred impact:** labelled as stated, inferred or uncertain. "Stated" is downgraded if the quote does not name the department.
- **Timeout or outage:** the upload is saved before the AI is called. The comparison is marked failed with a reason and can be run again.
- **Instructions hidden in a brief:** the AI has no tools and can only fill in the schema. A person still approves the result.

### Which versions are compared

Version 1 is the baseline. Each later version is compared with the most recent fully approved one, so a rejected change comes up again if the next revision still contains it. When a newer version has been compared, undecided changes from older ones are marked as replaced and stay in the history.

## Adding organisations

Copy a file in `config/organisations/`, change the name, colour, departments, approval setting, AI limit, projects and users, then run `npm run onboard -- <file>`. Beta was added this way and differs from Alpha in colour, departments and comment policy, with no code changes. For 100 organisations the same function would sit behind an admin screen. Each organisation is a set of rows, not a deployment.

## AI use and cost

One comparison of the two Alpha samples used about 740 input and 1,000 to 1,400 output tokens and took 2 to 3 seconds on Groq.

| Provider and model | Price per million tokens (in / out) | One comparison |
| --- | --- | --- |
| Groq `openai/gpt-oss-120b` | $0.33 / $0.71 | about $0.001, measured |
| OpenAI `gpt-4.1-mini` | $0.40 / $1.60 | about $0.002, estimated from the same token counts |

Prices were read from each provider's site in December 2026. Spending is limited by a daily comparison limit per organisation, a 40,000-character limit per brief, a cap on output tokens and no automatic retries.

## Deployment

The app targets Vercel, with Neon Postgres in the same US East (Ohio) region. The same first step applies new migrations later.

```bash
# 1. Database: put DATABASE_URL and SEED_PASSWORD in .env.cloud (ignored by git)
node --env-file=.env.cloud scripts/migrate.ts
node --env-file=.env.cloud scripts/onboard.ts config/organisations/alpha.json config/organisations/beta.json

# 2. App
npx vercel login && npx vercel link
for k in DATABASE_URL AI_PROVIDER GROQ_API_KEY GROQ_MODEL AI_TIMEOUT_MS AI_INPUT_PRICE AI_OUTPUT_PRICE; do
  node --env-file=.env.cloud -e "process.stdout.write(process.env.$k)" | npx vercel env add $k production
done
npx vercel deploy --prod
```

**If something fails:** `/api/health` checks the app and its database. Look there first, then at the `[comparison] failed` log lines, then at the `ai_calls` table, which records the outcome, time, tokens and cost of every attempt.

## Known limitations

- OpenAI's own API and cloud hosting have not been demonstrated yet. See [Status](#status).
- Scanned PDFs are refused, because there is no text recognition.
- The cross-check for missed changes and the 3D model only understand `Label: value` briefs. The AI also reads ordinary prose.
- Warnings about missed changes do not create a change to approve. The designer uploads a corrected brief or runs the comparison again.
- The first brief of a design becomes its baseline without a review step, because there is nothing to compare it with.
- Accounts are created by onboarding. There is no password reset, single sign-on or admin screen.
- Alerts appear when a page loads. There is no live push.
- Local PGlite allows one process at a time, so stop the dev server before running database commands.

**Before an enterprise release:** single sign-on with multi-factor login, a background queue for comparisons, virus scanning and object storage for files, monitoring and alerting, tested backups, a data retention policy, and an evaluation set to measure AI accuracy when the model or prompt changes.

## Beyond the brief

None of this is needed for the requirements above.

### 3D models

The project page builds a model from the approved values. On the review page a divider slides between the approved design and the proposed one, or they can be shown side by side. Designers and reviewers can also open any stored version to see its own model.

| From the brief | Not from the brief |
| --- | --- |
| Facade material, clubhouse area, apartment widths from the BHK mix | Site layout, sales gallery size, planting |
| If stated: `Residential storeys`, `Swimming pool` (length in metres), `Clubhouse roof` (timber, planted or solar) | Storeys, pool and roof when the brief leaves them out |

The clubhouse is drawn to scale. Its floors always add up to the stated area: one floor up to 450 sqm, two up to 1,700, three up to 3,200, then four. The building gets longer as the area grows, the site grows to hold it, and the camera pulls back to fit.

To help a reviewer study a change closely, the review page adds:

- **Differences**, on by default: everything that stays the same turns grey. Each part that changes keeps its colour and gets a frame at its proposed size, with a black or white frame at the approved size and the new length and height beside it.
- **The two designs, measured**: a table of both designs with the change in each figure. Our own code calculates it ([lib/model/measure.ts](lib/model/measure.ts)), not the AI. Every row says whether the figure comes from the brief or only from the model, and defaults are marked with a star.

These are illustrations, not design documents. **Download** saves a GLB file, and ready-made ones for the Project A and B samples are in [models/](models/).

### Several designs of one project

Each design has its own baseline, versions, approvals, alerts and 3D model, and starting one leaves the others as they are. A reviewer chooses towers or a courtyard and clicks **Start design 2**. A designer then uploads its first brief. Only reviewers can start one, so a designer cannot get round an approval by uploading a new baseline. A new design has to receive its first brief before the next can be started.

### Interface

The colours, typefaces and ruled layout follow [futeservices.com](https://futeservices.com/), without the FUTÉ logo. Each organisation's accent colour comes from its config file. Light and dark mode follow the device until someone uses the switch. Animations use CSS and React only, and are turned off for people whose device asks for reduced motion.

**Print report** on the review page gives a clean paper version. The AI service is not named on screen, but it is stored with every run in `ai_calls`, and runs made with offline rules are always marked as not AI.

## Disclosure

This project was built with Claude Code (Claude Opus 5.5), which wrote most of the code, tests and documentation under the candidate's direction.

Third-party packages: Next.js, React, three.js, OpenAI SDK, node-postgres, PGlite, Zod, unpdf, TypeScript and Vitest. No other third-party code was copied in.

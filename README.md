# A-Image

> Work in progress: the name and features are still settling.

**Type what you want to see, get an image.** Free users' images are shared in a public gallery for everyone to enjoy. Pro users keep their images private, or share the ones they choose. Every image that reaches the gallery has passed three safety checks, and anyone can report one for review.

This repository is the production platform behind it: a web app, an API, a background worker and the rules that keep the gallery safe, built to run on AWS with Kubernetes.

## What works today

- **Web app** (Next.js), designed in Figma first: big, clear 3D buttons, a create screen that shows every step and outcome, the gallery, your images, your account and the moderators' review queue. It works on phones too.
- **Requesting images** with a daily quota per plan (10 a day free, 200 on Pro) and friendly errors when something's wrong.
- **Background generation**: the API answers instantly and a worker makes the image. Workers retry failures with backoff and safely handle the same job twice.
- **Public gallery** for free images, **private by default** for Pro, with shareable signed links for private images.
- **Trust and safety**: prompt policy, image moderation, three-reports-and-it's-hidden, an admin review queue, account suspension.
- **Your data**: download everything stored about you, or delete your account and every file (POPIA and GDPR).
- **Payments** hooked up through a payment interface (a fake checkout today; Stripe next).
- **Operations**: OpenAPI docs, Prometheus metrics, health and readiness checks, structured logs and graceful shutdown for Kubernetes.
- **62 automated tests**, run in CI against both PGlite and a real Postgres server, plus **19 browser tests** on desktop and phone that include WCAG 2.1 AA accessibility checks.

Image generation uses **Stability AI** and every image is checked by **Amazon Bedrock (Nova Lite)** before it's published; files live in **S3** and jobs go through **SQS**, all in eu-north-1. Locally, each of these has a stand-in, so `npm run dev` needs no accounts at all. See the [roadmap](#roadmap).

## Try it locally

You need **Node.js 22**. No Docker or database install is needed: it runs Postgres inside Node (PGlite) and saves data in `.data/`.

```bash
npm install
npm run dev
```

Then, in a second terminal, start the web app and open **http://localhost:3000**:

```bash
npm run dev:web
```

Sign in with any email: locally there are no passwords. Interactive API docs, where you can try every endpoint, are at **http://localhost:4000/docs**.

Or call the API from PowerShell:

```powershell
$t = (Invoke-RestMethod -Method Post http://localhost:4000/v1/dev/login -ContentType application/json -Body '{"email":"you@example.com"}').token
$h = @{ Authorization = "Bearer $t" }
Invoke-RestMethod -Method Post http://localhost:4000/v1/generations -Headers $h -ContentType application/json -Body '{"prompt":"A lighthouse on a cliff at sunset","aspect":"16:9"}'
Invoke-RestMethod http://localhost:4000/v1/gallery
```

Signing in as `admin@a-image.local` makes you an admin, so you can try the review queue. Put `FLAG-ME` in a prompt to see an image held for review.

### Real images on your own machine

Out of the box, images are coloured placeholders with your prompt written on them, so nothing costs money. To get real images, you only need a [Stability AI](https://platform.stability.ai/) key. No AWS sign-in is needed for this.

1. Copy `.env.example` to `.env` (the `.env` file is never committed).
2. In `.env`, set `GENERATOR=stability`, remove the `#` in front of `STABILITY_API_KEY` and put your key after the `=`.
3. Stop `npm run dev` and start it again.

The start-up line shows `"generator":"stability-core"` when it's on. Each image uses Stability credits. Images are still saved on your machine and checked by the local stand-in.

### Like production: separate API and worker on Postgres

```bash
docker compose up -d
```

Then set `DATABASE_URL=postgres://aimage:aimage@localhost:5432/aimage` and run `npm run build`, `npm run start:api` and `npm run start:worker` in separate terminals.

### On AWS: real images, real storage, real moderation

Each outside service can be switched on independently, in your `.env` file or in the terminal (see `.env.example`). With all four on, a prompt goes through SQS, Stability AI, S3 and Bedrock exactly as it will in production:

```bash
AWS_PROFILE=a-image AWS_REGION=eu-north-1 \
STORAGE=s3 S3_BUCKET=<your bucket> \
QUEUE=sqs SQS_QUEUE_URL=<your queue URL> \
GENERATOR=stability STABILITY_API_KEY=<your key> \
MODERATOR=bedrock \
npm run dev
```

The first live run made a 2016 × 1152 image in about 11 seconds, from request to approved and in the gallery. The AWS resources it uses, and how they're secured, are listed in [docs/aws-dev.md](docs/aws-dev.md).

## How it works

```mermaid
flowchart TD
    user["👤 Browser"] -->|HTTPS| api["API"]
    api --> db[("Postgres")]
    api -->|job| queue[["Queue"]]
    queue --> worker["Worker"]
    worker -->|generate| model["Image model"]
    worker -->|save| storage[("Image storage")]
    worker -->|check| moderation["Image moderation"]
    worker --> db
```

The [architecture guide](docs/architecture.md) covers the full design: the request lifecycle, the three safety checks, the moderation states, the code layout and the AWS deployment plan.

## Project layout

| Folder | What's in it |
| --- | --- |
| `packages/core` | Types, business rules, prompt policy, and the interfaces for outside services |
| `packages/db` | Postgres schema, migrations, queries and the local job queue (Drizzle ORM) |
| `packages/adapters` | Stability AI, S3, SQS and Bedrock, plus local stand-ins for each (and for Stripe) |
| `packages/app` | Use cases shared by the API and worker, plus the worker loop |
| `apps/api` | The HTTP API (Fastify, Zod, OpenAPI, JWT sign-in, Prometheus) |
| `apps/worker` | The worker service, with its own metrics endpoint |
| `apps/web` | The web app (Next.js): pages, a same-site proxy that keeps the sign-in token out of the browser, and browser tests |
| `docs` | Architecture and design decisions |

## Testing

```bash
npm test
```

To also run against a real Postgres server (each test file gets its own throwaway database):

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm test
```

Browser tests drive the real web app and API with Playwright, on a desktop screen and a phone, and check each screen with axe for WCAG 2.1 AA problems. They start both servers if they aren't already running:

```bash
npm run build
npm run test:e2e -w @a-image/web
```

## Roadmap

1. ✅ Core platform: API, worker, database, safety rules and tests
2. ✅ Real image generation with **Stability AI**, **S3** storage, **SQS** queue and **Bedrock Nova Lite** moderation, running live on AWS in eu-north-1
3. **Stripe** checkout and subscriptions, and **Cognito** sign-in
4. ✅ Web app (Next.js), designed in Figma first: create, gallery, my images, account, admin review
5. **Terraform**, **EKS**, **Argo CD** and Docker images, deployed to AWS
6. **Grafana** dashboards, service-level objectives, alerts and load testing

## Tech

TypeScript · Node.js 22 · Next.js · React · Fastify · Zod · Drizzle ORM · PostgreSQL · PGlite · Prometheus · Playwright · axe · GitHub Actions · AWS S3, SQS, Bedrock · Stability AI · (next) Cognito, EKS, Terraform, Argo CD, Grafana, Stripe

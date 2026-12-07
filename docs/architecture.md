# Architecture

A-Image turns a text prompt into an image. Free users' images are shared in a public gallery; Pro users' images are private unless they choose to share them. Everything that reaches the gallery has passed three safety checks.

## How the pieces fit

```mermaid
flowchart TD
    user["👤 User's browser"] -->|sign in| auth["Amazon Cognito"]
    user -->|"HTTPS + token"| api["API service<br/>Fastify · TypeScript"]
    api --> db[("Postgres<br/>users · generations · images · reports")]
    api -->|enqueue job| queue[["Job queue<br/>SQS"]]
    queue --> worker["Worker service"]
    worker -->|generate| bedrock["Amazon Bedrock<br/>image model"]
    worker -->|store| storage[("S3 image storage")]
    worker -->|check image| rekognition["Amazon Rekognition<br/>moderation"]
    worker --> db
    api -->|checkout and webhooks| stripe["Stripe"]
    storage -->|signed links| user
    prom["Prometheus"] -.->|scrapes /metrics| api
    prom -.->|scrapes /metrics| worker
    prom -.-> grafana["Grafana dashboards and alerts"]
```

The API never waits for an image to be made. It saves the request, puts a job on the queue and answers straight away with `202 Accepted`. Workers pick jobs off the queue, which lets them scale on their own and survive restarts: a job a worker didn't finish goes back on the queue.

## From prompt to gallery

```mermaid
sequenceDiagram
    actor U as User
    participant A as API
    participant Q as Queue
    participant W as Worker
    participant B as Bedrock
    participant S as Storage
    participant R as Rekognition
    U->>A: POST /v1/generations
    A->>A: check quota, plan and prompt policy
    A->>Q: enqueue job
    A-->>U: 202 Accepted (queued)
    Q->>W: job
    W->>B: generate image
    W->>S: save image
    W->>R: check image
    alt image passes
        W->>W: approved: public images join the gallery
    else image flagged
        W->>W: held for a moderator
    end
    U->>A: GET /v1/generations/:id
    A-->>U: succeeded, with the image link
```

## The three safety checks

Because free images are public by default, nothing reaches the gallery without passing all three:

1. **Prompt policy** (instant, in the API): refuses sexual content, anything involving minors, graphic violence and self-harm. Blocked prompts are recorded for abuse review but don't count towards the user's quota.
2. **Model guardrails** (Bedrock): the image model's own safety filters on the prompt.
3. **Image moderation** (Rekognition, in the worker): every generated image is checked before it's published. Anything flagged waits for a person.

People can report gallery images. Three reports from different people hide an image until a moderator reviews it.

```mermaid
stateDiagram-v2
    [*] --> pending: image created
    pending --> approved: passes image check
    pending --> flagged: fails image check
    approved --> flagged: three user reports
    flagged --> approved: moderator approves
    flagged --> removed: moderator removes
    approved --> removed: moderator removes
    removed --> [*]
```

An image appears in the public gallery only when it is **public**, **approved** and its owner's account is **active**. That rule lives in one function (`isPubliclyListed` in `packages/core`) and the gallery query mirrors it.

## Code layout

```mermaid
flowchart TD
    api["apps/api<br/>HTTP routes, sign-in, OpenAPI, metrics"] --> app
    worker["apps/worker<br/>queue loop, metrics, graceful shutdown"] --> app
    app["packages/app<br/>use cases: request, process, report, review, delete"] --> core
    app --> db
    db["packages/db<br/>Postgres schema, migrations, queries, local queue"] --> core
    adapters["packages/adapters<br/>local stand-ins now, AWS and Stripe next"] --> core
    core["packages/core<br/>types, rules, prompt policy, interfaces"]
```

The business rules in `packages/core` don't know about HTTP, databases or AWS. Each outside service sits behind an interface, with a local version for development and tests:

| Interface | Local (now) | Production |
| --- | --- | --- |
| `ImageGenerator` | Placeholder SVG | Amazon Bedrock |
| `ObjectStorage` | Folder on disk | Amazon S3 (+ CloudFront) |
| `JobQueue` | Postgres table (`FOR UPDATE SKIP LOCKED`) | Amazon SQS |
| `ContentModerator` | Prompt policy + test marker | Bedrock Guardrails + Rekognition |
| `Payments` | Fake checkout | Stripe |
| Sign-in | Development tokens | Amazon Cognito (JWKS) |

## Planned AWS deployment

```mermaid
flowchart TD
    dns["Route 53 + ACM certificate"] --> alb["Application Load Balancer"]
    alb --> eks
    subgraph eks["Amazon EKS"]
        apipods["API pods<br/>autoscaled on CPU"]
        workerpods["Worker pods<br/>scaled on queue length by KEDA"]
        mon["Prometheus + Grafana"]
    end
    apipods --> rds[("RDS Postgres")]
    workerpods --> rds
    apipods --> sqs[["SQS + dead-letter queue"]]
    sqs --> workerpods
    workerpods --> bedrock["Bedrock"]
    workerpods --> rek["Rekognition"]
    workerpods --> s3[("S3")]
    s3 --> cf["CloudFront"]
    tf["Terraform"] -.->|creates| eks
    tf -.->|creates| rds
    argo["Argo CD"] -.->|deploys from Git| eks
```

- **Infrastructure** is Terraform. Everything can be created and destroyed on demand, so it costs nothing when it isn't running.
- **Deploys** are GitOps: GitHub Actions builds and scans images, and Argo CD syncs the cluster to what's in Git.
- **Secrets**: GitHub Actions reaches AWS through OIDC (no stored keys); pods reach AWS services through IAM roles for service accounts.
- **Scaling**: workers scale to zero when the queue is empty and up when it fills.

## Decisions

- **Postgres for everything relational, SQS for jobs.** The local queue uses the same claim / acknowledge / retry semantics as SQS, so the worker code is identical in both.
- **Idempotent jobs.** A job can be delivered twice; the worker skips finished generations and resumes ones that stored an image before crashing.
- **Signed links for private images.** Browsers can't send tokens with `<img>`, so private images get links that expire after an hour (S3 pre-signed URLs in production).
- **Short cache on public images** (5 minutes), so a moderator's takedown takes effect quickly.
- **Delete files before data** when an account is deleted, so nothing personal is left behind if a step fails (POPIA / GDPR).

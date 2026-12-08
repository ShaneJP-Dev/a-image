# Web app requirements

The A-Image web app is the screen people actually use. It talks only to the existing API (`/v1/...`), so every action below maps to an endpoint that already exists and is tested.

## Who it's for

- **Visitors** browse the public gallery without signing in.
- **Free users** make up to 10 images a day. Their images are public.
- **Pro users** make up to 200 a day. Their images are private until they share them.
- **Moderators** review flagged and reported images.

## Design principles

1. **One big obvious action per screen.** The main button is the largest thing on the page and says exactly what happens ("Make my image", not "Submit").
2. **Big, pressable 3D buttons.** Buttons have depth: a solid "edge" underneath that disappears when pressed, so every press feels physical. Buttons are 56px tall, and the main action on a screen is 68px, both comfortably above the 48px touch minimum.
3. **Plain words.** No jargon: "Square / Wide / Tall", not "aspect ratio 1:1".
4. **Icon plus label.** Never an icon on its own for an important action.
5. **Always show where you stand.** Quota left today, what happens to your image (public or private), and what's happening while it's being made.
6. **Friendly failure.** Every error says what happened and what to do next, and whether it counted towards the limit.
7. **Accessible.** WCAG 2.1 AA contrast, visible focus rings, everything reachable by keyboard, touch targets of at least 48px, and motion that respects "reduce motion".
8. **Mobile first.** Bottom navigation on phones and a top bar on desktop.

## Look and feel

Dark, bold and playful: a near-black background, one electric accent colour for the main action, rounded chunky shapes, and large confident type. The look is A-Image's own.

## Screens

| # | Screen | Who | Main action | API |
| --- | --- | --- | --- | --- |
| 1 | **Welcome** (signed out) | Visitors | Start creating, free | `GET /v1/gallery` for the background |
| 2 | **Sign in** | Visitors | Continue with email (Cognito later) | `POST /v1/dev/login` for now |
| 3 | **Create** | Signed in | Make my image | `POST /v1/generations`, `GET /v1/generations/:id`, `GET /v1/me` |
| 4 | **Gallery** | Everyone | Open an image | `GET /v1/gallery` (cursor paging) |
| 5 | **Image** | Everyone | Download, or Use this prompt | `GET /v1/images/:id`, `POST /v1/images/:id/reports` |
| 6 | **My images** | Signed in | Open, share or delete | `GET /v1/me/images`, `PATCH` / `DELETE /v1/images/:id` |
| 7 | **Account** | Signed in | Upgrade to Pro | `GET /v1/me`, `POST /v1/billing/checkout`, `GET /v1/me/export`, `DELETE /v1/me` |
| 8 | **Review queue** | Moderators | Approve or remove | `GET /v1/admin/review`, `POST /v1/admin/images/:id/decision`, `POST /v1/admin/users/:id/ban` |

## States each screen must handle

**Create** (the core of the product):

| State | What the user sees |
| --- | --- |
| Ready | Prompt box, shape picker (Square / Wide / Tall), "public" or "private" note, quota meter, big Make my image button |
| Making | Button becomes a progress state; a shimmering frame in the chosen shape; "Usually about 10 seconds" |
| Done | The image, with Download, Make another and Share (Pro) or "It's in the gallery" (free) |
| Held for review | "We're double-checking this one. It'll appear once a moderator approves it." |
| Prompt not allowed | Which rule it broke in plain words; "This didn't count towards your limit" |
| Couldn't make it | "Something went wrong. It didn't count towards your limit." Try again |
| Limit reached | "You've made 10 images today. More at midnight UTC, or go Pro for 200 a day." Upgrade button |

**Everywhere:** loading skeletons, empty states with a clear next step (for example, "No images yet: Make your first"), and offline or error messages with a retry button.

## Design

The screens are designed in Figma: [A-Image web app](https://www.figma.com/design/UlRuZGWfUFE6WHr1ogonKg). The file has three pages:

- **Foundations & Components**: colour, spacing and type tokens, the 3D button set (Primary, Secondary, Danger and Pro, in L and XL), shape chips, status badges, the prompt box, the quota meter, image cards and navigation.
- **Screens — Desktop** (1440 wide): Welcome, Sign in, Create (Ready, Making, Done and the four other outcomes), Gallery, Image (visitor, report, owner, delete), My images (filled and empty), Account and the Review queue.
- **Screens — Mobile** (390 wide): Create (Ready, Making, Done), Gallery and Image.

Decisions made while designing:

- **Phone navigation** has three items: Gallery, a big Create button in the middle, and My images. Your account and images left today sit in the header.
- **Sharing a Pro image** means sharing it to the public gallery. The owner can also copy a private link, which works for one hour (the API's signed links expire after an hour).
- **Deleting** is a quiet labelled link, never a big button, and always asks first ("Delete this image?", with "Keep it" as the safe choice).
- **Owners never see removed images**, so My images shows only Public, Private and In review.
- **The review queue** shows why each image is there: what the image check flagged, and how many reports it has with their reasons.

## Out of scope for this version

Payments go to the fake checkout until Stripe lands (roadmap step 3). Sign-in uses development tokens until Cognito (roadmap step 3). The screens are designed so neither change affects the layout.

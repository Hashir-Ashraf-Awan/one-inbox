# One Inbox

A review workspace for Etihad Town. Staff can paste WhatsApp messages, bank SMS or emails, or upload a voice note or receipt. One message can produce multiple department records. Reviewers see the source, extracted fields, register lookups and follow-up questions before confirming.

[Watch the demo walkthrough](demo/one-inbox.mp4)

## Run locally

```sh
docker compose up --build
```

Open [http://localhost:3000](http://localhost:3000). The demo opens a shared staff workspace with access to all six departments. To sign in manually, use `staff@oneinbox.local` and `demo-inbox-2026`. Try the seeded booking, the late-fee dispute with a street-light complaint, or **New message** and one of the sample attachments.

For development with your own PostgreSQL instance, copy `.env.example` to `.env`, set `DATABASE_URL`, and run:

```sh
npm ci
npm run dev
```

The NestJS API initializes the PostgreSQL tables at startup and seeds plot, owner, dealer and dues registers in demo mode. The browser calls it through Next.js on the same origin. The included `render.yaml` provisions the Docker web service and PostgreSQL on Render with a generated reviewer password.

## Deploy on Railway Free

Create an empty project on [Railway Free](https://docs.railway.com/pricing/free-plan) and give Railway's GitHub integration access to the private `one-inbox` repository. Use Railway's current CLI to apply the [project configuration](.railway/railway.ts).

```sh
npm ci --prefix .railway
railway login
railway link
railway config plan
railway config apply
```

Link the empty project you created and review the plan before applying. It adds the Docker app and a PostgreSQL service. Open the `one-inbox` service's **Variables** tab, add `GEMINI_API_KEY` for live processing, and find the generated `STAFF_PASSWORD` for `staff@oneinbox.local`. Under **Settings → Networking**, generate a public domain for port 3000. Check `/api/health` and sign in before sharing the URL.

## Intake and approval

- The NestJS agent calls read-only plot, owner, dealer and dues tools. It checks draft fields against PostgreSQL and validates the output with Zod. The agent receives inbound content as untrusted evidence. Its lookup inputs are restricted to identifiers present in the message, and it has no write or approval tool.
- Missing or conflicting information blocks approval. Reviewers can copy the follow-up question, paste the sender's reply to run intake again, or correct fields and recheck the draft. Follow-ups use the staff member's existing channel.
- Drafts stay in server memory until restart or for up to 24 hours. On approval, one PostgreSQL transaction stores the source text, reviewer, time and every department record. Approval retries return the existing result. Uploaded bytes remain in transit and in the reviewer's browser preview. PostgreSQL keeps the extracted source text and attachment name.
- Use demo mode only with sample messages. For a protected demo, set `PUBLIC_DEMO=false` and configure staff credentials. For a staff deployment, set `DEMO_MODE=false`, configure `STAFF_EMAIL` and `STAFF_PASSWORD`, and set `COOKIE_SECURE=true` when serving HTTPS. Non-demo reference registers can be loaded into the tables in `api/schema.sql`.

## Live AI

Set `GEMINI_API_KEY` in `.env` or in the host's secret settings, then restart. The app uses Gemini for record extraction with function calling and structured JSON, receipt OCR, and voice transcription. Set `GEMINI_MODEL` to override the default `gemini-3.1-flash-lite`. Demo mode without a key uses local English and Roman Urdu parsing and prepared transcriptions for the two bundled synthetic media files. [Gemini function calling](https://aistudio.google.com/docs/function-calling) · [Structured output](https://aistudio.google.com/docs/structured-output) · [Image inputs](https://aistudio.google.com/docs/image-understanding) · [Audio transcription](https://aistudio.google.com/docs/audio)

## MCP

The stdio server exposes the same four read-only tools. With Compose running, use the following configuration from this directory:

```json
{
  "mcpServers": {
    "one-inbox": {
      "command": "docker",
      "args": ["compose", "exec", "-T", "app", "node", "dist/api/mcp.js"]
    }
  }
}
```

With a local build, use `node --env-file-if-exists=.env dist/api/mcp.js` instead. Run it from the repository directory with `DATABASE_URL` pointing to the initialized register.

## Tests

```sh
npm test
npm run eval
npm run eval -- --live
```

The evaluator compares department routes, 73 specified field values, follow-up status and instruction flags across 22 cases. Use a **demo or test database** for both evaluation commands. The live run requires a provider key. In Compose, run the demo evaluation with `docker compose exec app node dist/tests/evaluate.js`. [Expected cases](tests/cases.ts)

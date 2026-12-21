# Suzanne Ravenall — Full Platform Rebuild

## Project Overview

Full coaching business platform for Dr. Suzanne Ravenall (suzanneravenall.com), built by Ai Dynamic Advisory. Covers public website, e-commerce, membership portal, community, scheduling, CRM, and accounting in a self-hosted monorepo.

- **Live Site**: https://suzanneravenall.com
- **Client**: Dr. Suzanne Ravenall
- **Agency**: Ai Dynamic Advisory

---

## Session Startup

Every session begins with context recovery:

1. Read `BUILD_STATUS.md` — know the current phase, current task, what is done
2. Read `KNOWN_ISSUES.md` — know what is broken or pending
3. Check `git status` and `git log --oneline -5` — know the branch and recent changes
4. Ask: "Which task are you working on?" if BUILD_STATUS.md does not make it obvious

Use `/restore-session` to automate this.

---

## Monorepo Structure

```
suzanne-ravenall/
├── apps/
│   ├── web/                    # Next.js 14 frontend (App Router)
│   ├── medusa/                 # Medusa.js v2 commerce backend
│   └── payload/                # Payload CMS
├── packages/
│   ├── ui/                     # Shared React components
│   ├── database/               # Supabase schema, migrations, RLS policies
│   └── config/                 # Shared TypeScript, Tailwind, ESLint configs
├── infra/
│   ├── docker-compose.yml      # All services
│   ├── nginx/                  # Reverse proxy config
│   └── scripts/                # Deployment, backup, migration scripts
├── .claude/
│   ├── agents/                 # Agent definition files
│   └── skills/                 # Skill definition files
├── .env.example
├── CLAUDE.md
└── settings.json
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 14 App Router + TypeScript + Tailwind CSS |
| CMS | Payload CMS (self-hosted) |
| Commerce | Medusa.js v2 |
| Database / Auth / Storage | Supabase (PostgreSQL, Auth, Storage) |
| Scheduling | Cal.com (self-hosted) |
| CRM | Vtiger (self-hosted, sales pipeline only) |
| Accounting | Sage Business Cloud SA API (OAuth 2.0, JSON REST API) |
| Payments | PayFast + PayPal via Medusa payment plugins |
| Email | Brevo (transactional API for the app; SMTP relay for the login server) |
| Marketing | Vibe Marketing (Ai Dynamic Advisory product with its own stack, called over a webhook) |
| Search | MeiliSearch (self-hosted) |
| Community | Discourse (self-hosted, SSO via Supabase Auth) |
| Video | Bunny Stream |
| Automation | In code: Medusa subscribers and scheduled jobs, web routes, outbox pattern per `docs/n8n-migration-plan.md` (n8n retired 6 Oct 2026) |
| PDF Generation | react-pdf |
| Analytics | GA4 + Microsoft Clarity |
| CDN / Security | Cloudflare |
| Monitoring | Sentry |
| Backups | Backblaze B2 + pg_dump (automated daily) |
| Hosting | Single VPS — Docker Compose + Nginx |
| CI/CD | GitHub Actions (push to main → auto deploy to VPS) |

**Key API docs:**
- Sage API: https://www.sage.com/en-za/sage-business-cloud/accounting/developer-api/
- Brevo: https://developers.brevo.com/reference/sendtransacemail
- Bunny Stream: https://docs.bunny.net/docs/stream-getting-started

---

## Deployment

**This project is NOT deployed to Vercel.** Everything runs on a single VPS using Docker Compose. Nginx is the reverse proxy. SSL via Certbot. All services communicate internally on the Docker network. Local dev environment mirrors production exactly via Docker Compose.

```bash
# Deploy to VPS
git push origin main
# GitHub Actions handles the rest — SSH to VPS, cd infra, docker compose -f docker-compose.yml pull, docker compose -f docker-compose.yml up -d --remove-orphans
```

---

## Environments

| Environment | Branch | Domain | Purpose |
|---|---|---|---|
| Development | feature/* | suzanneravenall.com (VPS) | Development — deployed to VPS for client review |
| Production | main | suzanneravenall.com | Live — DNS cutover after Suzanne approves |

### Branch workflow
```
feature/task-name
↓ Push to VPS (deploy manually or via CI)
↓ Suzanne reviews on the live VPS
↓ PR merged to main
↓ DNS cutover → site goes live
```

### VPS commands

Run from the `infra/` directory.

```bash
# Start / restart all services
docker compose -f docker-compose.yml up -d

# Pull new images after a deploy
docker compose -f docker-compose.yml pull && docker compose -f docker-compose.yml up -d --remove-orphans

# Check status
docker compose -f docker-compose.yml ps

# View logs
docker compose -f docker-compose.yml logs -f web
```

### GitHub Secrets required
Add these in GitHub → Settings → Secrets and variables → Actions:

**Production secrets:**
- `VPS_HOST`
- `VPS_USER`
- `SSH_PRIVATE_KEY`
- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_MEDUSA_URL`

**Shared secrets:**
- `RESEND_API_KEY` (for deployment notifications)

---

## MCP Connections

### Supabase MCP
Direct database schema changes, RLS policies, and storage management from Claude Code.
Docs: https://supabase.com/docs/guides/ai/mcp

### GitHub MCP
Repo, PR, and branch management.
Docs: https://github.com/github/github-mcp-server

### Cloudflare MCP
DNS, WAF rules, and cache management.
Docs: https://developers.cloudflare.com/agents/

---

## Route Map — apps/web

| Route | File | Purpose |
|-------|------|---------|
| `/` | `app/page.tsx` | Homepage |
| `/about` | `app/about/page.tsx` | About Dr. Ravenall |
| `/about/the-story` | `app/about/the-story/page.tsx` | The Story — Suzanne's journey |
| `/about/the-system` | `app/about/the-system/page.tsx` | The System — Pattern Intelligence™ ecosystem |
| `/about/the-science` | `app/about/the-science/page.tsx` | The Science — how pattern-level change works |
| `/testimonials` | `app/testimonials/page.tsx` | Client testimonials (video + written) |
| `/events` | `app/events/page.tsx` | Live programmes calendar, fed by `data/live-calendar.json` |
| `/programs/recorded-group-healing` | `app/programs/recorded-group-healing/page.tsx` | Recorded group healing sessions (series recorded live) |
| `/pattern-coach` | `app/pattern-coach/page.tsx` | Pattern Intelligence Coach™ — 24/7 AI coach (30-day trial → monthly) |
| `/services` | `app/services/page.tsx` | Services overview |
| `/shop` | `app/shop/page.tsx` | Product catalogue |
| `/shop/[slug]` | `app/shop/[slug]/page.tsx` | Individual product/program page |
| `/blog` | `app/blog/page.tsx` | Blog and resources |
| `/blog/[slug]` | `app/blog/[slug]/page.tsx` | Individual post |
| `/contact` | `app/contact/page.tsx` | Contact + Cal.com booking |
| `/portal` | `app/portal/page.tsx` | Member portal dashboard |
| `/portal/resources` | `app/portal/resources/page.tsx` | Member resource library |
| `/portal/videos` | `app/portal/videos/page.tsx` | Gated video content |
| `/portal/community` | `app/portal/community/page.tsx` | Discourse forum embed |
| `/programs/certification/[modality]` | `app/programs/certification/[modality]/page.tsx` | Career & Certification Pathway per modality (rapid-repatterning, energy-alignment-optimisation, akashic-navigation), from Suzanne's 12 Nov documents |
| `/intake/[token]` | `app/intake/[token]/page.tsx` | Client intake form after a private-session purchase (personal link, form from the CMS) |
| `/portal/novice` | `app/portal/novice/page.tsx` | Member uploads Novice documents and sends them to the team (access starts on approval) |
| `/staff/novice` and `/staff/novice/[id]` | `app/staff/novice/page.tsx`, `[id]/page.tsx` | Team reviews and approves Novice applications (Staff role, every view and decision logged) |
| `/staff/consent` | `app/staff/consent/page.tsx` | POPIA Consent Register (G10): every consent, marketing choice, opt-out and withdrawal, one spreadsheet download (logged), and the form to log and action withdrawals (Staff role) |
| `/staff/training` | `app/staff/training/page.tsx` | Staff training videos by section, from the CMS collections Training videos and Training video files (files on our own server, outside public/, served by Payload only to signed-in Staff or Admin; a Bunny ID still works as a fallback) |
| `/staff/submissions/[type]` and `/[type]/[id]` | `app/staff/submissions/[type]/page.tsx`, `[id]/page.tsx` | Read-only quiz and intake answers for staff (Payload login, Staff role only, every view logged), KI125 |

---

## Component Conventions

- Filename: `PascalCase.tsx` (e.g., `HeroSection.tsx`)
- Default export for page-level components
- Named export for shared utility components
- `"use client"` only when the component needs browser APIs or React state/effects
- Shared components live in `packages/ui/` — app-specific components in `apps/web/components/`

---

## Data Fetching

- Server Components for data that doesn't change per user
- `"use client"` + `useState`/`useEffect` for interactive/real-time data
- API routes at `app/api/[route]/route.ts` for backend logic
- Medusa storefront API for commerce data
- Supabase client for auth-gated member content

---

## Environment Variables

| Variable | Exposed to Browser | Purpose |
|----------|-------------------|---------|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | No | Supabase service role — server only |
| `NEXT_PUBLIC_MEDUSA_URL` | Yes | Medusa storefront URL |
| `MEDUSA_BACKEND_URL` | No | Medusa backend URL — server only |
| `NEXT_PUBLIC_MEDUSA_REGION_ID` / `NEXT_PUBLIC_MEDUSA_REGION_USD_ID` | Yes | Medusa ZAR and USD region ids |
| `MEDUSA_USD_REGION_ENABLED` | No | Master switch for USD pricing, default true; `false` = ZAR for everyone (DECISIONS.md D021) |
| `DATABASE_URL` | No | Direct PostgreSQL connection string |
| `NEXT_PUBLIC_SITE_URL` | Yes | Base URL |
| `BREVO_API_KEY` | No | Brevo transactional API key (xkeysib-), server only |
| `EMAIL_FROM_ADDRESS` | No | Sender for every transactional email, on the verified domain |
| `PAYFAST_MERCHANT_ID` | No | PayFast merchant ID |
| `PAYFAST_MERCHANT_KEY` | No | PayFast merchant key |
| `PAYFAST_PASSPHRASE` | No | PayFast passphrase |
| `PAYPAL_CLIENT_ID` | No | PayPal client ID |
| `PAYPAL_CLIENT_SECRET` | No | PayPal client secret |
| `SAGE_CLIENT_ID` | No | Sage API OAuth client ID |
| `SAGE_CLIENT_SECRET` | No | Sage API OAuth client secret |
| `BUNNY_STREAM_API_KEY` | No | Bunny Stream API key |
| `BUNNY_STREAM_LIBRARY_ID` | No | Bunny Stream library ID |
| `NEXT_PUBLIC_SENTRY_DSN` | Yes | Sentry DSN for client-side error tracking |
| `SENTRY_DSN_WEB` | No | Sentry DSN for server-side and edge error tracking |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Yes | Sentry environment tag (client) |
| `SENTRY_ENVIRONMENT` | No | Sentry environment tag (server) |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Yes | Google Analytics 4 measurement ID |
| `NEXT_PUBLIC_CLARITY_ID` | Yes | Microsoft Clarity measurement ID |
| `MEILISEARCH_HOST` | No | MeiliSearch host URL |
| `MEILISEARCH_ADMIN_KEY` | No | MeiliSearch admin API key |
| `N8N_WEBHOOK_SECRET` | No | Legacy name for the shared secret on the internal email and webhook routes; renamed to `INTERNAL_WEBHOOK_SECRET` at cutover (`docs/n8n-migration-plan.md` 4.4). Never add another `N8N_*` variable |
| `VTIGER_URL` | No | Vtiger CRM instance URL |
| `VTIGER_USERNAME` | No | Vtiger username |
| `VTIGER_ACCESS_KEY` | No | Vtiger access key |
| `VIBE_MARKETING_WEBHOOK_URL` | No | Vibe Marketing webhook base URL (Ai Dynamic Advisory) — optional, graceful degradation when unset |
| `ANTHROPIC_API_KEY` | No | Claude API — server only |

### Adding an environment variable
1. Add to `.env.local` with real value
2. Add placeholder to `.env.example`
3. Add to VPS environment (via `.env` file or Docker Compose `environment:` block)

---

## Git Workflow

- `feature/description` — new features
- `fix/description` — bug fixes
- `infra/description` — infrastructure and Docker changes
- `integration/description` — third-party service integrations
- Run `npm run build` in `apps/web` before merging to main

---

## Build Workflow

For every non-trivial change (new component, route, API route, Docker service, integration):

1. **Write** — Implement the code
2. **Review** — Spawn `code-reviewer` agent. Reports issues, does NOT fix them.
3. **QA (unit)** — Spawn `qa-unit` agent to generate and run Vitest tests. Reports results, does NOT fix them.
4. **QA (visual)** — Spawn `qa-visual` agent to screenshot and compare against reference. Reports differences, does NOT fix them.
5. **Fix** — Apply all fixes from review and QA reports
6. **Build check** — `npm run build` in `apps/web` — fix any errors
7. **Audit** — Spawn `code-auditor` for adversarial review on security-sensitive changes
8. **Ship** — Only after review passes, tests pass, audit passes, build succeeds, and visual QA passes

Spawn `code-reviewer` + `qa-unit` + `qa-visual` in parallel when they cover independent concerns.

For unfamiliar integrations, spawn `research` agent first.

---

## Available Agents

| Agent | Purpose |
|-------|---------|
| `code-reviewer` | TypeScript/React/Node.js code review (correctness, security, patterns) |
| `code-auditor` | Adversarial review — actively tries to break code (model: opus) |
| `qa-unit` | Vitest unit and integration tests |
| `qa-visual` | Screenshot and visual comparison |
| `research` | Docs, APIs, and patterns research |
| `devops-agent` | Docker, Nginx, VPS, CI/CD, SSL |
| `backend-agent` | Medusa modules, Supabase schema, API integrations |
| `integration-agent` | Sage API, Vtiger webhooks, PayFast, in-code automations |
| `migration-agent` | WooCommerce and Wild Apricot data migration |
| `security-agent` | Supabase RLS policies, API authentication, Cloudflare WAF rules |

---

## Available Skills

| Skill | Purpose |
|-------|---------|
| `add-component` | New React component |
| `add-route` | New Next.js App Router page |
| `add-api-route` | New API route handler |
| `design-from-reference` | Build page from screenshot or brief |
| `screenshot-compare` | Visual comparison against reference |
| `add-supabase-table` | New table with schema, migration, and RLS policies |
| `add-medusa-module` | New Medusa v2 custom module or plugin |
| `add-docker-service` | New service in Docker Compose |
| `add-rls-policy` | New Supabase Row Level Security policy |
| `add-webhook` | New webhook handler between services |
| `add-email-template` | New transactional email template (React Email, sent through Brevo) |
| `add-payment-provider` | New Medusa payment provider plugin |
| `audit` | 9-category parallel codebase health check |
| `visualise` | Interactive HTML codebase tree |
| `restore-session` | Context recovery from previous sessions |
| `security-check` | Vulnerability scan before staging deploys |

---

## Common Tasks

### Add a new page
Create `apps/web/app/[route]/page.tsx` and add it to the route map above.

### Add a new component
- Shared across apps: `packages/ui/src/ComponentName.tsx`
- Web-app only: `apps/web/components/ComponentName.tsx`

### Add a new Supabase table
Use the `add-supabase-table` skill — generates schema, migration SQL, and RLS policies.

### Add a new Medusa module
Use the `add-medusa-module` skill — scaffolds the module directory, service, and registration.

### Add a new Docker service
Use the `add-docker-service` skill — adds the service to `infra/docker-compose.yml` and Nginx config.

### Add an automation
Automations live in code, not in n8n (retired on this project 6 Oct 2026). Event-driven work is a Medusa subscriber that enqueues an outbox job in `apps/medusa/src/automations/`; scheduled work is a Medusa job in `apps/medusa/src/jobs/`; inbound events from outside land on a web route under `apps/web/app/api/webhooks/` and are processed in code. Design, flags and test rules per `docs/n8n-migration-plan.md`. Do not add workflow JSON under `infra/n8n/` or any `N8N_*` env var.

---

## Rules Directory — .claude/rules/

Rules are auto-loaded by Claude Code based on file context:

| Rule File | Scope | Purpose |
|-----------|-------|---------|
| `code-style.md` | All files | TypeScript/React code style conventions |
| `design-rules.md` | All files | UI/design constraints |
| `workflow.md` | All files | Build workflow and process |
| `technical-defaults.md` | All files | Framework and tooling defaults |
| `security.md` | `auth/**`, `api/**`, `middleware.ts`, `webhooks/**` | Security rules for auth and API files |
| `testing.md` | `*.test.ts`, `*.test.tsx`, `*.spec.ts` | Testing conventions |
| `database.md` | `packages/database/**`, `migrations/**` | Schema and migration rules |
| `no-bad-patterns.md` | All files | Compound learning — bad patterns caught in review |

---

## Compound Learning

When a bad pattern is caught during code review or audit, add it to `.claude/rules/no-bad-patterns.md`. This file grows over time and ensures the same mistake is never repeated across sessions.

Format:
```
- **Pattern:** description | **Why it's bad:** reason | **Do this instead:** correct approach
```

# DeepAgents Open Lovable — Complete Deployment & Production Guide

This is an **open-source Lovable.dev / Bolt.new–style** platform: a conversational AI that generates full Next.js apps from natural language. It is **not** a simple chatbot.

---

## How It Works (Pipeline)

```
User: "Build me a SaaS landing page"
         │
         ▼
┌─────────────────────────────────────────────────────────┐
│  LangGraph Server (Stateful Agent)                      │
│  1. PLANNING (TodoListMiddleware) → task checklist       │
│  2. SUB-AGENTS (Designer, Image Researcher)              │
│  3. CODE GENERATION → files in StateBackend (/app/*)    │
│  4. BUILD VERIFICATION (build_app) → npm install/build  │
│  5. FILES STREAMED TO FRONTEND VIA SSE                  │
└─────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────┐
│  React/Vite GUI: Chat | File Tree | Sandpack Preview    │
└─────────────────────────────────────────────────────────┘
```

**LLM:** AWS Bedrock (Claude). **State:** LangGraph state + optional Redis/Postgres for checkpoints. **Build check:** `build_app` runs Node.js inside the container → image must include Node.js 20.

---

## Deployment Architecture

```
    Browser ───────▶ Vercel (React/Vite static) ──VITE_API_URL──▶ AWS App Runner (LangGraph API)
                                                                              │
                                                                     Redis (Upstash) + Postgres (Neon)
```

**Rough cost:** ~$8–20/month (App Runner + free-tier Redis/Postgres).

---

## Prerequisites

- AWS account, CLI configured (`aws configure`)
- Docker Desktop installed and **running**
- Node.js 18+, Python 3.11+, Git

---

## Phase 1: External Services & deploy.env

1. **AWS Bedrock** — Console → Bedrock → Model access → request **Anthropic Claude** (e.g. Claude 3.5 Sonnet).
2. **Upstash Redis** — [console.upstash.com](https://console.upstash.com) → Create Database → copy **Redis URL** (`rediss://...`).
3. **Neon PostgreSQL** — [console.neon.tech](https://console.neon.tech) → New Project → copy **Connection string**.
4. **LangSmith** — [smith.langchain.com](https://smith.langchain.com) → API Keys → Create.
5. **deploy.env** in project root (do **not** commit):

```env
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...
LANGSMITH_API_KEY=lsv2_pt_...
TAVILY_API_KEY=tvly-...
REDIS_URI=rediss://default:...@....upstash.io:6379
POSTGRES_URI=postgresql://neondb_owner:...@ep-....neon.tech/neondb?sslmode=require
DATABASE_URI=postgresql://neondb_owner:...@ep-....neon.tech/neondb?sslmode=require
```

Use `.\scripts\setup-deploy-env.ps1` or `copy deploy.env.example deploy.env` then edit.

---

## Phase 2: Build Docker Image

From **project root**. Ensure Docker Desktop is running.

### Option A: Two-stage (recommended)

```powershell
cd agent
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install "langgraph-cli[inmem]"
chcp 65001; $env:PYTHONIOENCODING = "utf-8"
langgraph build -t deepagents-lovable-base:latest
cd ..
docker build -f Dockerfile.deploy -t deepagents-lovable:latest .
```

### Option B: Standalone (if langgraph build fails)

```powershell
docker build -f Dockerfile.standalone -t deepagents-lovable:latest .
```

### Verify

```powershell
docker run --rm deepagents-lovable:latest node --version
docker run --rm deepagents-lovable:latest npm --version
```

### Local test

```powershell
docker compose -f docker-compose.test.yml up -d
# Wait ~30s
curl http://localhost:8123/ok
curl http://localhost:8123/assistants
docker compose -f docker-compose.test.yml down
```

---

## Phase 3: Push to ECR

```powershell
.\scripts\ecr-push.ps1
```

Or set `$env:AWS_REGION` (e.g. `ap-south-1`), then run the ECR create-repository, get-login-password, tag, push commands from `DEPLOYMENT_STEPS.md`.

**Apple Silicon:** Build for amd64 before push:
```bash
docker buildx build --platform linux/amd64 -f Dockerfile.deploy -t deepagents-lovable:latest --load .
```

---

## Phase 4: App Runner

1. **App Runner → Create service**
2. **Source:** Container registry → ECR → `deepagents-lovable:latest`
3. **Config:** 1 vCPU, **3 GB** memory, port **8000**
4. **Environment variables:**

| Key | Value |
|-----|-------|
| `AWS_REGION` | e.g. `us-east-1` |
| `AWS_ACCESS_KEY_ID` | (or use IAM role for service) |
| `AWS_SECRET_ACCESS_KEY` | |
| `LANGSMITH_API_KEY` | Required |
| `REDIS_URI` | Upstash `rediss://...` |
| `POSTGRES_URI` | Neon connection string |
| `DATABASE_URI` | Same as POSTGRES_URI |
| `TAVILY_API_KEY` | Optional |

5. **Health check:** Path `/ok`, HTTP, interval 20s, timeout 10s
6. **Networking:** Public inbound and outbound
7. Note the service URL: `https://xxxx.<region>.awsapprunner.com`

Test: `curl https://xxxx.awsapprunner.com/ok` and `curl https://xxxx.awsapprunner.com/assistants`.

---

## Phase 5: Frontend (Vercel)

1. [vercel.com](https://vercel.com) → Add New → Project → import GitHub repo (or fork), branch `main`.
2. **Root Directory:** set to **`gui`**.
3. **Environment variable:** `VITE_API_URL` = App Runner URL (e.g. `https://a5saphwb8u.us-east-1.awsapprunner.com`, no trailing slash).
4. Deploy → note Vercel URL. See **VERCEL_DEPLOY.md** for full steps.

**CORS:** If the frontend cannot reach the backend, set in App Runner:  
`CORS_ALLOW_ORIGINS=https://your-app.vercel.app`

---

## Phase 6: Verification

- **Basic chat:** "Hello, can you help me build a website?"
- **Code gen:** "Create a simple Next.js landing page for an AI startup with hero and pricing, Tailwind and shadcn/ui"
- **Build:** Agent should call `build_app` and get `success: true` (requires Node.js in image).
- **Web search:** With Tavily set, ask to search and use latest shadcn components.

---

## Troubleshooting

| Problem | Cause | Fix |
|--------|--------|-----|
| App Runner won't start | Wrong port | Use **8000** |
| Health check fails | Missing env | Set `LANGSMITH_API_KEY`, `AWS_REGION`, Redis/Postgres |
| "npm not found" in build_app | Image has no Node | Use `Dockerfile.deploy` or `Dockerfile.standalone` |
| Frontend blank | Wrong API URL | Set `VITE_API_URL` correctly; redeploy frontend after change |
| CORS errors | Backend CORS | Set `CORS_ALLOW_ORIGINS` in App Runner |
| "No assistant found" | Graph ID | Graph is `frontend` in langgraph.json |
| Redis timeout | Wrong scheme | Upstash needs `rediss://` (TLS) |
| build_app timeout | Low memory | Use ≥3 GB in App Runner |

---

## Redeployment

```powershell
# Rebuild and push
cd agent; .\.venv\Scripts\Activate.ps1; langgraph build -t deepagents-lovable-base:latest; cd ..
docker build -f Dockerfile.deploy -t deepagents-lovable:latest .
.\scripts\ecr-push.ps1

# Trigger App Runner deploy (replace SERVICE_ARN)
aws apprunner start-deployment --service-arn <SERVICE_ARN> --region <AWS_REGION>
```

Frontend: push to GitHub; Vercel redeploys. If only backend URL changed, set new `VITE_API_URL` in Vercel and redeploy.

---

## Showcase / Demo

- **Hook:** "I'll type one sentence and generate a production-ready Next.js app."
- **Prompt example:** "Build a modern dashboard for AI model performance with charts, sidebar nav, dark mode, Tailwind and shadcn/ui"
- **Points:** Multi-agent (planning, designer, image researcher), StateBackend (no filesystem), `build_app` self-verification, App Runner + managed Redis/Postgres.

---

## Quick Reference

- **Agent entry:** `agent/src/agent.py` → graph ID `frontend`
- **Env template:** `deploy.env.example` → copy to `deploy.env`
- **Scripts:** `scripts/ecr-push.ps1`, `scripts/setup-deploy-env.ps1`
- **Short steps:** See `DEPLOYMENT_STEPS.md`

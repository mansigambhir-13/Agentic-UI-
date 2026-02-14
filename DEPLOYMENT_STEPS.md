

# DeepAgents Open Lovable — Step-by-Step Deployment

**Full guide:** See [DEPLOYMENT.md](DEPLOYMENT.md) for architecture, troubleshooting, and showcase notes.

Use this with `deploy.env.example` (copy to `deploy.env`) and the template keys. **Do not commit `deploy.env`.**

---

## Phase 1: External services and deploy.env

1. **AWS Bedrock** — In AWS Console → Bedrock → Model access (or Get started): request access to **Anthropic Claude** (e.g. Claude 3.5 Sonnet). No API key: use IAM credentials or an IAM role.
2. **Upstash Redis** — [console.upstash.com](https://console.upstash.com) → Create Database → copy **Redis URL** (`rediss://...`).
3. **Neon PostgreSQL** — [console.neon.tech](https://console.neon.tech) → New Project → copy **Connection string**.
4. **LangSmith** — [smith.langchain.com](https://smith.langchain.com) → Settings → API Keys → Create → copy key.
5. **Create `deploy.env`** (in project root):
   ```powershell
   copy deploy.env.example deploy.env
   ```
   Or run: `.\scripts\setup-deploy-env.ps1` (copies the template and opens it).  
   Edit `deploy.env` and replace placeholders with your real keys. The app uses **AWS Bedrock** for the LLM (no Anthropic API key): set `AWS_REGION` and, if not using IAM role, `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`. For **local** testing with `docker-compose.test.yml`, you need `AWS_REGION`, `LANGSMITH_API_KEY`, and AWS credentials; Redis/Postgres are overridden by the compose file. For **App Runner**, also set `REDIS_URI`, `POSTGRES_URI`, and `DATABASE_URI` (your Upstash/Neon URLs). App Runner can use an IAM role for Bedrock (no keys in env).

---

## Phase 2: Build Docker image

**Prerequisites:** Docker Desktop installed and **running** (otherwise `langgraph build` will fail with "failed to connect to the docker API").  
On Windows, if you see a Unicode error from the CLI, run `chcp 65001` and set `$env:PYTHONIOENCODING="utf-8"` before `langgraph build`.

All commands from **project root** unless stated.

### Step 2.1 — LangGraph base image

```powershell
cd agent
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install "langgraph-cli[inmem]"
# Optional: avoid Unicode warning on Windows
chcp 65001
$env:PYTHONIOENCODING = "utf-8"
langgraph build -t deepagents-lovable-base:latest
cd ..
```

If `langgraph build` fails (e.g. Docker not running), use **Dockerfile.standalone** (see below).

### Step 2.2 — Deploy image (with Node.js)

```powershell
docker build -f Dockerfile.deploy -t deepagents-lovable:latest .
```

### Step 2.3 — Verify

```powershell
docker run --rm deepagents-lovable:latest node --version
docker run --rm deepagents-lovable:latest npm --version
```

### Step 2.4 — Local test stack

Ensure `deploy.env` exists and has at least `AWS_REGION`, `LANGSMITH_API_KEY`, and AWS credentials (or IAM role). Then:

```powershell
docker compose -f docker-compose.test.yml up -d
# Wait ~30s, then:
curl http://localhost:8123/ok
curl http://localhost:8123/assistants
docker compose -f docker-compose.test.yml down
```

---

## Phase 3: Push to AWS ECR

From project root, either run the script or the commands below:

```powershell
.\scripts\ecr-push.ps1
```

Or manually (default region `ap-south-1`; set `$env:AWS_REGION` to override):

```powershell
$AWS_REGION = "ap-south-1"
$AWS_ACCOUNT_ID = (aws sts get-caller-identity --query Account --output text)
$ECR_URI = "$AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"

aws ecr create-repository --repository-name deepagents-lovable --region $AWS_REGION
aws ecr get-login-password --region $AWS_REGION | docker login --username AWS --password-stdin $ECR_URI
docker tag deepagents-lovable:latest ${ECR_URI}/deepagents-lovable:latest
docker push ${ECR_URI}/deepagents-lovable:latest
```

---

## Phase 4: App Runner

1. AWS Console → App Runner → Create service.
2. Source: **Container registry** → ECR → `deepagents-lovable:latest`.
3. Service: 1 vCPU, **3 GB** memory, port **8000**.
4. Add env vars from `deploy.env`: `AWS_REGION`, and optionally `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (or attach an IAM role to the service for Bedrock). Also: `LANGSMITH_API_KEY`, `REDIS_URI`, `POSTGRES_URI`, `DATABASE_URI`, `TAVILY_API_KEY` (optional).
5. Health check: path `/ok`, interval 20s, timeout 10s.
6. Note the App Runner URL: `https://xxxx.ap-south-1.awsapprunner.com`.

---

## Phase 5: Frontend (Amplify)

1. Fork repo → Connect Amplify to your fork, branch `main`.
2. Set env var: `VITE_API_URL` = your App Runner URL (no trailing slash).
3. Build: root = repo root; build commands in `gui`: `npm install`, `npm run build`; artifacts: `gui/dist`.

---

## Fallback: Standalone Docker image

If `langgraph build` is not used:

```powershell
docker build -f Dockerfile.standalone -t deepagents-lovable:latest .
```

Then run local test or push to ECR as above. The CMD in Dockerfile.standalone may need to match your `langgraph` CLI version.

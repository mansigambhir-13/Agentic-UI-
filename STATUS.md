# Deployment status — what’s done and what’s left

Quick view of current deployment progress.

---

## Done

| # | Item | Details |
|---|------|--------|
| 1 | **Repo & config** | Project cloned; Bedrock (not Anthropic API) used for LLM; `deploy.env` created with all secrets. |
| 2 | **Docker image** | Built `deepagents-lovable:latest` from `Dockerfile.standalone` (Python 3.11 + Node.js 20 + LangGraph). |
| 3 | **ECR** | Image pushed to **842387632939.dkr.ecr.us-east-1.amazonaws.com/deepagents-lovable:latest** (region **us-east-1**). |
| 4 | **IAM role** | **AppRunnerECRAccessRole-deepagents** created; trusts `build.apprunner.amazonaws.com`; **AmazonEC2ContainerRegistryReadOnly** attached. |
| 5 | **IAM policy (user)** | Inline policy **AppRunnerDeploy** on user **Mansi-Gambhir** (App Runner actions + PassRole for ECR role). |
| 6 | **App Runner service** | Service **deepagents-lovable** created from CLI with env vars from `deploy.env`. **Backend URL:** **https://a5saphwb8u.us-east-1.awsapprunner.com** (port 8000, 1 vCPU, 3 GB, health check `/ok`). |

**Scripts added/used**

- `scripts/ecr-push.ps1` — loads `deploy.env`, pushes image to ECR (default region **us-east-1**).
- `scripts/create-apprunner-service.ps1` — builds JSON from `deploy.env`, runs `aws apprunner create-service`.
- `scripts/redeploy.ps1` — rebuild base image, deploy image, ECR push; optional App Runner deploy.
- `scripts/setup-deploy-env.ps1` — copy `deploy.env.example` → `deploy.env` and open.

**Docs**

- `DEPLOYMENT.md` — full pipeline, troubleshooting, showcase.
- `DEPLOYMENT_STEPS.md` — short checklist.
- `PRODUCTION_RUNBOOK.md` — “do it now” steps and runbook.

---

## Backend verification (confirmed)

| Check | Result |
|-------|--------|
| App Runner status | **RUNNING** |
| **GET /ok** | **200** — `{"ok":true}` |
| **GET /assistants** | 405 Method Not Allowed (API may expect POST or different path; frontend SDK will use the correct endpoint). |

**Backend URL:** **https://a5saphwb8u.us-east-1.awsapprunner.com** — ready for the frontend.

---

## Frontend (Vercel) — live

| Item | Value |
|------|--------|
| **App URL** | **https://agentic-ui-ghii.vercel.app** |
| **New thread** | https://agentic-ui-ghii.vercel.app/new |

**CORS:** If the app can’t call the backend (blocked by CORS), in **App Runner** → **deepagents-lovable** → **Configuration** → add env **CORS_ALLOW_ORIGINS** = `https://agentic-ui-ghii.vercel.app` → save and **Deploy**.

---

## Summary

- **Backend:** Ready. **URL:** https://a5saphwb8u.us-east-1.awsapprunner.com  
- **Frontend:** **https://agentic-ui-ghii.vercel.app**

For full commands and troubleshooting, see **PRODUCTION_RUNBOOK.md**, **VERCEL_DEPLOY.md**, and **DEPLOYMENT.md**.

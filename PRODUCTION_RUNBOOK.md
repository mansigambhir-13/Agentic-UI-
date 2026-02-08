# Production deployment — runbook

## Done already

- **Docker image built:** `deepagents-lovable:latest` (from `Dockerfile.standalone`).
- **ECR push:** Image is in `842387632939.dkr.ecr.us-east-1.amazonaws.com/deepagents-lovable:latest`.
- **App Runner service:** Created via `.\scripts\create-apprunner-service.ps1`. Backend URL: **https://a5saphwb8u.us-east-1.awsapprunner.com** (deployment may take a few minutes to reach Running).

## 1. Push to ECR (already done — re-run when you have a new image)

From project root, with **Docker running** and **AWS CLI configured** (`aws configure`):

```powershell
# Optional: match your deploy.env region, e.g. us-east-1
$env:AWS_REGION = "us-east-1"
.\scripts\ecr-push.ps1
```

If you get "Could not connect to the endpoint URL", check network, proxy, or run `aws sts get-caller-identity`.

---

## 2. App Runner service (already created from terminal)

Service URL: **https://a5saphwb8u.us-east-1.awsapprunner.com**

To recreate or create again from terminal (from project root):

```powershell
.\scripts\create-apprunner-service.ps1
```

Or manually in **Console**:
1. **AWS Console** → **App Runner** → **Create service**.
2. **Source:** Container registry → **Amazon ECR** → **us-east-1** → **deepagents-lovable** → **latest**.
3. **ECR access:** Use existing role **AppRunnerECRAccessRole-deepagents**.
4. **Service name:** `deepagents-lovable` · **CPU:** 1 vCPU · **Memory:** 3 GB · **Port:** **8000**.
5. **Environment variables** — Add every variable from your `deploy.env`:

   | Key | Value (from deploy.env) |
   |-----|-------------------------|
   | AWS_REGION | us-east-1 |
   | AWS_ACCESS_KEY_ID | (your value) |
   | AWS_SECRET_ACCESS_KEY | (your value) |
   | LANGSMITH_API_KEY | (your value) |
   | REDIS_URI | (your Upstash rediss:// URL) |
   | POSTGRES_URI | (your Neon URL) |
   | DATABASE_URI | (same as POSTGRES_URI) |
   | TAVILY_API_KEY | (your value) |

   **Bedrock:** `ChatBedrock` needs AWS credentials. Use either the env vars above (Option A) or an Instance Role (Option B). See [§2a. Bedrock credentials & model access](#2a-bedrock-credentials--model-access) below.

8. **Health check:** Path **/ok**, Protocol **HTTP**, Interval **20**, Timeout **10**.
9. **Networking:** Public inbound, public outbound.
10. **Create & deploy** → wait for status **Running**.
11. Copy the **Service URL** (e.g. `https://xxxx.us-east-1.awsapprunner.com`).

**Quick test:**

```powershell
curl https://<YOUR_SERVICE_URL>/ok
curl https://<YOUR_SERVICE_URL>/assistants
```

### 2a. Bedrock credentials & model access

`ChatBedrock` in the agent needs AWS credentials and Bedrock model access. Do **one** of:

**Option A — Environment variables (quick):**  
In App Runner → **Configuration** → **Environment variables**, set:

| Key | Value |
|-----|--------|
| AWS_REGION | `us-east-1` |
| AWS_ACCESS_KEY_ID | Your IAM user access key |
| AWS_SECRET_ACCESS_KEY | Your IAM user secret key |

The IAM user (or role that issued the keys) must have `bedrock:InvokeModel` (and typically `bedrock:InvokeModelWithResponseStream`) on the model you use.

**Option B — Instance role (recommended for production):**

1. **IAM** → **Roles** → **Create role**.
2. **Trusted entity:** **AWS service** → **App Runner** (use **App Runner** as the service that will assume this role).
3. Attach a policy that allows Bedrock, e.g. custom policy:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": [
           "bedrock:InvokeModel",
           "bedrock:InvokeModelWithResponseStream"
         ],
         "Resource": "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-3-5-sonnet-20241022-v2:0"
       }
     ]
   }
   ```
4. Name the role (e.g. `AppRunnerBedrockRole`).
5. **App Runner** → your service **deepagents-lovable** → **Configuration** → **Edit** → **Security** (or **Service role**) → set **Instance role** to this role. Save and **Deploy**.

With Option B you do **not** need to put `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` in App Runner env vars.

**Enable the model in Bedrock:**  
**AWS Console** → **Bedrock** → **Model access** (in left menu) → **Manage model access** → enable **anthropic.claude-3-5-sonnet-20241022-v2:0** (or the model ID you set in `MODEL`). Without this, `InvokeModel` returns access denied.

---

## 3. Deploy frontend (Vercel)

1. Go to [vercel.com](https://vercel.com) → sign in with **GitHub**.
2. **Add New** → **Project** → import your **fork** of `deepagents-open-lovable` (or the repo).
3. **Root Directory:** set to **`gui`** (click Edit, enter `gui`).
4. **Environment variables** → Add:
   - **Key:** `VITE_API_URL`
   - **Value:** `https://a5saphwb8u.us-east-1.awsapprunner.com` (no trailing slash).
5. **Deploy** → wait for build to finish.
6. Open the Vercel app URL (e.g. `https://deep-agents-gui-xxxx.vercel.app`).

The repo includes **`gui/vercel.json`** (SPA rewrites for React Router). Vercel auto-detects Vite.

**If the frontend can’t call the backend:** In **App Runner** → service **deepagents-lovable** → **Configuration** → add env **CORS_ALLOW_ORIGINS** = `https://agentic-ui-ghii.vercel.app` → save and **Deploy**.

---

## 4. Redeploys later

**Backend (new image):**

```powershell
docker build -f Dockerfile.standalone -t deepagents-lovable:latest .
.\scripts\ecr-push.ps1
```

Then in **App Runner** → your service → **Deploy** → **Deploy**.

Or use one script:

```powershell
$env:APPRUNNER_SERVICE_ARN = "arn:aws:apprunner:us-east-1:ACCOUNT:service/deepagents-lovable/SERVICE_ID"
.\scripts\redeploy.ps1 -TriggerAppRunner
```

(Replace ACCOUNT and SERVICE_ID; get ARN from App Runner service details.)

**Frontend:** Push to GitHub (main); Vercel auto-redeploys. If you change the backend URL, update **VITE_API_URL** in Vercel project settings and redeploy.

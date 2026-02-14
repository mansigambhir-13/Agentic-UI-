# Deploy frontend with Vercel

The GUI is a Vite + React app in **`gui/`**. Deploy it to Vercel (Amplify is not used for now).

---

## 1. One-time setup

1. Go to **[vercel.com](https://vercel.com)** and sign in with **GitHub**.
2. Click **Add New** → **Project**.
3. Import your **GitHub repo** (this repo or your fork). Select the repo and branch **main**.

---

## 2. Project settings

**Check these right now** in **Vercel** → your project → **Settings** → **General**:

| Setting | Must be |
|---------|---------|
| **Root Directory** | **`gui`** — if this is wrong or empty, you get a blank page or 404; the JS bundles won’t be found. |
| **Framework Preset** | **Vite** |
| **Build Command** | **`npm run build`** |
| **Output Directory** | **`dist`** |

Your live app URL (example): **https://agentic-ui-ghii.vercel.app**. Use this for **VITE_API_URL** and **CORS_ALLOW_ORIGINS** (backend) if needed.

---

## 3. Environment variable

Add one variable (required for the app to talk to the backend):

| Name | Value |
|------|--------|
| **VITE_API_URL** | `https://a5saphwb8u.us-east-1.awsapprunner.com` |

- **No trailing slash.**
- This is baked in at build time; if you change the backend URL later, update this and redeploy.

---

## 4. Deploy

Click **Deploy**. Vercel will:

- Run `npm install` and `npm run build` in the `gui` folder.
- Use **`gui/vercel.json`** for SPA rewrites (all routes → `index.html` for React Router).

**Live app:** **https://agentic-ui-ghii.vercel.app** (e.g. [New thread](https://agentic-ui-ghii.vercel.app/new)).

---

## 5. CORS (if the frontend can’t call the backend)

If the browser blocks requests to the backend (CORS error):

1. Open **AWS Console** → **App Runner** → service **deepagents-lovable**.
2. **Configuration** → **Edit** → **Environment variables**.
3. Add:
   - **Key:** `CORS_ALLOW_ORIGINS`
   - **Value:** `https://agentic-ui-ghii.vercel.app` (no path; this is the origin for CORS)
4. Save and trigger a **Deploy** on the App Runner service.

---

## Troubleshooting: Nothing works / Empty Filesystem

If you can open the app but the **Filesystem** stays **Empty** and **Preview** says "Select file" after you send a prompt (e.g. "build a ui for e commerce app"):

### 1. Set the backend URL and redeploy (most common cause)

The frontend calls the backend using **`VITE_API_URL`**. If this isn’t set in Vercel, the build uses `http://localhost:2024`, so the live app never talks to your App Runner backend and the agent never runs.

1. **Vercel Dashboard** → your project → **Settings** → **Environment Variables**.
2. Add (or edit):
   - **Name:** `VITE_API_URL`
   - **Value:** `https://a5saphwb8u.us-east-1.awsapprunner.com` (no trailing slash)
3. **Save**.
4. **Redeploy:** **Deployments** → **⋯** on latest deployment → **Redeploy** (or push a commit).  
   Env vars are baked in at build time, so a redeploy is required after changing `VITE_API_URL`.

### 2. Confirm the backend is up

- Open: **https://a5saphwb8u.us-east-1.awsapprunner.com/ok**  
- You should see `{"ok":true}`. If not, check App Runner service status in the AWS Console.

### 3. Check the browser

- Open **Developer Tools** (F12) → **Network** tab.
- Send a prompt in the app. You should see requests to `https://a5saphwb8u.us-east-1.awsapprunner.com/...`.
- If requests go to `http://localhost:2024`, **VITE_API_URL** wasn’t set or you didn’t redeploy after setting it.
- If you see **CORS** errors, add **CORS_ALLOW_ORIGINS** in App Runner (see [§5. CORS](#5-cors-if-the-frontend-cant-call-the-backend)) and redeploy the backend.

---

## Redeploys

- **Automatic:** Push to **main** → Vercel redeploys.
- **Manual:** Vercel dashboard → your project → **Deployments** → **Redeploy**.
- **Backend URL change:** Update **VITE_API_URL** in Vercel project settings, then redeploy.

---

## Optional: Vercel CLI

From the **project root**:

```bash
cd gui
npx vercel
```

When prompted, set **Root Directory** to `.` (you’re already in `gui`). Add **VITE_API_URL** when Vercel asks for env vars, or in the Vercel dashboard after the first deploy.

---

## Troubleshooting: 404 NOT_FOUND

If you see **404: NOT_FOUND** on your Vercel URL:

### 1. Set Root Directory to `gui` (most common cause)

Vercel must build the **`gui`** folder, not the repo root.

1. **Vercel Dashboard** → your project → **Settings** → **General**.
2. Under **Root Directory**, click **Edit**.
3. Enter **`gui`** (only that folder name).
4. **Save**.
5. Go to **Deployments** → open the **⋯** on the latest deployment → **Redeploy** (or push a small commit to trigger a new build).

If Root Directory was empty or wrong, the build ran from the repo root where there is no Vite app, so the deploy had nothing to serve → 404.

### 2. Confirm the build succeeded

- **Deployments** → click the latest deployment → check the **Build** step.
- If the build failed, fix the error (e.g. missing `VITE_API_URL` or Node version). Then redeploy.

### 3. 404 only when you refresh or open a direct link (e.g. `/thread/123`)

- The app uses client-side routing; every path should serve `index.html`. That’s what **`gui/vercel.json`** rewrites do.
- After changing Root Directory to `gui`, **redeploy** so `gui/vercel.json` is used. Then refresh the page or open the link again.

# Deploy BoliBridge AI

## Run the judging build locally

Install Docker Engine with the Compose plugin or start Docker Desktop in Linux container mode. From the repository root run:

```sh
docker compose up --build
```

Open [BoliBridge](http://localhost:3000). nginx serves the Vite production build and proxies browser requests under `/api/` to FastAPI. Check [backend health](http://localhost:3000/api/health) or browse the [interactive API documentation](http://localhost:8000/docs). The frontend starts after the backend health check passes.

Choose **Try Demo** for a keyless session. Compose supplies the default database path and creates a named volume for saved records. Stop the stack with `docker compose down`. The named volume survives this command. Removing the volume deletes the SQLite database. Use the same browser profile and origin when checking saved records after a restart.

For live translation, copy `.env.example` to `.env` at the repository root and set `GEMINI_API_KEY`. Use `docker compose up -d` to apply changed settings. Browser speech recognition and installed system voices determine which audio features work on each device. Localhost supports microphone access. Use HTTPS when demonstrating on another device.

## Publish the source

Create a GitHub repository and push the application, including the dependency lockfile, Dockerfiles and tracked deployment settings. Review the staged files for credentials, database files and recordings before publishing. Connect the same repository to Render and Vercel.

## Set up Supabase for durable cloud records

1. Create a dedicated Supabase project. Store its database password in your secret manager.
2. Open the project's Data API integration and disable **Enable Data API**. BoliBridge accesses PostgreSQL through FastAPI and SQLAlchemy. This keeps the generated public HTTP table endpoints closed. [Supabase Data API settings](https://supabase.com/docs/guides/api/securing-your-api)
3. Open **Connect** and choose **Session pooler** for an IPv4 backend. Copy the connection string, including its exact host, port and username. Substitute the project's password, percent-encoding reserved characters.
4. Set `DATABASE_URL` on Render to the connection string with the `postgresql+psycopg://` scheme. Append `?sslmode=require` to request TLS, or append `&sslmode=require` if the string already has a query. For certificate verification, install the Supabase CA on the service and configure `sslmode=verify-full` and `sslrootcert`. The backend initializes tables on startup. [Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres)

A default Render filesystem is ephemeral. SQLite records stored there can disappear on a restart or deploy. Use Supabase for the shared demo, or mount a paid persistent disk and point `DATABASE_URL` to a SQLite file on that mount. [Render persistent disks](https://render.com/docs/disks)

## Deploy the Render API

The Blueprint pins Python 3.13.18, the version used for the local container verification. Use the same `PYTHON_VERSION` value for manual service setup. [Render Python runtime settings](https://render.com/docs/python-version)

1. From the Render dashboard create a Blueprint and choose the repository containing `render.yaml`. When prompted for `ALLOWED_ORIGINS`, enter your intended Vercel production origin, such as `https://your-project.vercel.app`. You can update this after Vercel assigns the final domain. The Blueprint generates a stable `SESSION_SECRET`.
2. For manual setup choose a Python web service with root directory `backend`, build command `pip install -r requirements.txt`, start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT` and health check `/api/health`. Generate a random `SESSION_SECRET` once and keep it across deploys. For example run `python -c "import secrets; print(secrets.token_urlsafe(48))"` locally and store the output in Render's secret settings. [Render FastAPI guide](https://render.com/docs/deploy-fastapi) · [Blueprint settings](https://render.com/docs/blueprint-spec)
3. Add `DATABASE_URL` for durable cloud storage. Set `GEMINI_API_KEY` only to enable live AI. Set `GEMINI_MODEL` to override the backend default when using a different structured-output-capable model provisioned for your account. Set `DEMO_MODE=true` to force sample processing even with a key. Configure `ALLOWED_ORIGINS` as comma-separated exact origins, including the scheme and no trailing slash.
4. Deploy one API instance with one Uvicorn worker. In-progress conversations live in the process until participants consent to storage. Redeploying the API ends unfinished conversations. Open `https://your-backend.onrender.com/api/health` and then `/api/config` to check readiness and the available mode.

## Deploy the Vercel frontend

1. Add a project in Vercel, import the GitHub repository and select `frontend` as the root directory.
2. Select the Vite framework preset, Node 24, build command `npm run build` and output directory `dist`. The included `vercel.json` serves React Router pages on direct visits and refreshes. [Vercel Vite guide](https://vercel.com/docs/frameworks/frontend/vite)
3. Add the public variable `VITE_API_URL=https://your-backend.onrender.com` for the selected deployment environment. Supply the HTTPS origin without `/api`. Vite embeds this value during the build. Keep service keys, session secrets and database URLs on Render.
4. Deploy, then copy the assigned Vercel origin into Render's `ALLOWED_ORIGINS` settings and apply the change. A preview deployment with a different hostname requires its own explicit origin. Rebuild Vercel after changing its API URL.

## Verify a deployment

Open the frontend in a normal browser window, start the sample conversation, and add the worker's question and employer's wage and hours. Answer the payment question, review the bilingual summary, confirm both roles and consent to storage. Save the agreement and refresh the records screen. Check the same URL in a fresh private window for an independent session. Test the microphone and both playback languages on the actual judging device.

If the frontend loads but actions fail, check the API health URL, the build-time `VITE_API_URL`, Render's exact CORS origin and whether the host is waking from sleep. For database connection failures verify the pooler username, password encoding, TLS settings and URL on the backend. Provider outages, rate limits and billing limits may interrupt live translation; the sample workflow remains available through **Try Demo**.

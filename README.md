# BoliBridge AI

BoliBridge helps workers and employers discuss wages, hours, and payment schedules across Hindi, Kannada, and English. The frontend displays the translated conversation and the employment details for review.

## Run with Docker

The backend includes server-side voices for English, Hindi, Kannada, Gujarati,
Tamil and Malayalam.
Model attribution and license files are in `backend/voices`. Speech playback
and the scripted demo work without provider keys. Free-form live translation
uses the configured Gemini or Groq provider. Microphone recognition depends
on the browser and device; typed input is available for every language.

Start Docker Desktop with Linux containers enabled, or use Docker Engine with Docker Compose. Open a terminal in the project root, alongside `docker-compose.yml`.

For live translation, put your provider keys in `backend/.env`. On a fresh checkout, create the file from the template with the following PowerShell command. It preserves an existing configuration.

```powershell
if (!(Test-Path backend/.env)) { Copy-Item .env.example backend/.env }
```

Set `AI_PROVIDER=auto`, `GEMINI_API_KEY`, and `GROQ_API_KEY` for Gemini-first translation with Groq fallback. Set `DEMO_MODE=true` to try the scripted demo without keys. Keep the environment file private.

### Build the images

```powershell
docker compose --env-file backend/.env build
```

This builds `bolibridge-frontend:local` with the production React app and Nginx, and `bolibridge-backend:local` with FastAPI and the bundled speech models. Repeat the build after editing the application code.

### Start and verify

```powershell
docker compose --env-file backend/.env up -d --no-build --wait
docker compose ps
```

Open [BoliBridge](http://localhost:3000). The [health endpoint](http://localhost:3000/api/health) should return `{"status":"ok"}`. Ports 3000 and 8000 must be available. If startup fails, inspect the logs with `docker compose logs --tail=100`.

### Stop and restart

```powershell
docker compose stop
docker compose --env-file backend/.env up -d --no-build --wait
```

By default, Compose stores SQLite data in the named volume `bolibridge-data`. Stopping or recreating containers preserves that volume. Running `docker compose down -v` deletes it.

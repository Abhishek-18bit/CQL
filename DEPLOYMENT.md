# Deployment Guide

This project is easiest to deploy as a container because the web app is a single Python process with no external dependencies.

## Local Docker Run

```bash
docker build -t csv-query-compiler .
docker run --rm -p 8000:8000 -e HOST=0.0.0.0 -e PORT=8000 csv-query-compiler
```

Open `http://127.0.0.1:8000`.

## Render

1. Create a new Web Service.
2. Connect this repository.
3. Choose the Docker environment.
4. Use the default `Dockerfile`.
5. Deploy.

## Fly.io

1. Install the Fly CLI.
2. Run `fly launch` in the project root.
3. Keep the Dockerfile-based deployment.
4. Ensure the app listens on `0.0.0.0` and the provided `PORT`.

## Railway

1. Create a new project from GitHub.
2. Select Docker deployment.
3. Deploy from the repository root.

## Vercel

1. Push the repository to GitHub.
2. Import the repo in Vercel.
3. Keep the default framework selection, since the app uses static files plus Python functions.
4. Vercel will serve the root `index.html`, which redirects to `web/index.html`.
5. The query API is exposed through `api/run.py` and `api/health.py`.
6. Deploy.

## Notes

- The app writes created tables under `data/tables/` inside the container.
- Uploaded CSV files are handled in-memory or in temporary storage.
- For persistent table storage across redeploys, attach a volume to `data/tables`.
- On Vercel, the app is best treated as stateless: uploaded CSV queries work well, but long-lived table persistence is not a good fit for serverless storage.

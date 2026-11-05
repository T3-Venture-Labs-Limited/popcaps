# Build the web app
FROM node:22-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN mkdir -p ../src/popcaps && npm run build

# Runtime: Python, ffmpeg (with libass, the caption renderer), and the EGL/GLES
# libraries MediaPipe's face detector loads.
FROM python:3.12-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libegl1 libgles2 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
# yt-dlp needs a JavaScript runtime for YouTube links
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno
WORKDIR /app
COPY pyproject.toml uv.lock README.md LICENSE ./
COPY src/ src/
COPY --from=web /app/src/popcaps/web src/popcaps/web
RUN uv sync --frozen --no-dev
# Videos, captions, fonts and the speech model all live in /data.
ENV PATH="/app/.venv/bin:$PATH" \
    POPCAPS_HOME=/data
VOLUME /data
EXPOSE 8000
CMD ["popcaps", "serve", "--host", "0.0.0.0", "--port", "8000"]

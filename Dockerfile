FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY package*.json ./
RUN npm ci
COPY index.html tsconfig.json ./
COPY frontend/ ./frontend/
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./backend/
COPY --from=web /web/dist ./dist
ENV STUDIO_MODE=cloud PYTHONDONTWRITEBYTECODE=1
USER 65534:65534
CMD ["sh", "-c", "exec uvicorn backend.server:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips \"${STUDIO_PROXY_IPS:?trusted_proxy_required}\" --no-access-log"]

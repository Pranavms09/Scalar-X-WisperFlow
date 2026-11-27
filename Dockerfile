# Runs the same Cloudflare Worker locally with wrangler dev (workerd + local D1), so `docker compose up` needs no Cloudflare account.
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci && npm cache clean --force
COPY . .
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV CI=true WRANGLER_SEND_METRICS=false CLOUDFLARE_INCLUDE_PROCESS_ENV=true
EXPOSE 3000
CMD ["sh", "-c", "npx wrangler d1 migrations apply DB --local --persist-to /app/data && npx wrangler dev --ip 0.0.0.0 --port 3000 --persist-to /app/data"]

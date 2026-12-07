# Papery: one small image with the web app and the server. Runtime packages: pdf-lib and its fontkit, for the PDFs.
FROM node:26-alpine

ENV NODE_ENV=production PAPERY_DATA=/data PORT=8080
WORKDIR /app
COPY package.json package-lock.json LICENSE THIRD_PARTY_NOTICES.md ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server ./server
COPY web ./web

# `papery user add <name>` etc. inside the container.
RUN printf '#!/bin/sh\nexec node /app/server/cli.js "$@"\n' > /usr/local/bin/papery && chmod +x /usr/local/bin/papery \
 && mkdir -p /data && chown node:node /data

# Runs as the unprivileged "node" user (1000:1000) unless docker-compose.yml sets PUID/PGID.
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null || exit 1
CMD ["node", "server/main.js"]

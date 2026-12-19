# syntax=docker/dockerfile:1

# --- Stage 1: Build Vite frontend ---
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .

ARG VITE_CDN_BASE_URL=https://d34lyp5oc5saaw.cloudfront.net
ENV VITE_CDN_BASE_URL=${VITE_CDN_BASE_URL}

RUN npm run build

# --- Stage 2: Production runtime ---
FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY server.ts ./
COPY server ./server
COPY src ./src
COPY public ./public
COPY static-media ./static-media
COPY data/intro-narration-manifest.json ./data/intro-narration-manifest.json
COPY firebase-applet-config.json ./

RUN mkdir -p /app/.runtime-data && chown -R node:node /app/.runtime-data

USER node

EXPOSE 8080

CMD ["node", "server.ts"]

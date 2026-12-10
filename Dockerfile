# Build kedua portal lalu jalankan satu peran (warga/petugas) per container.
# Satu container = satu API + satu web, sehingga database warga dan database
# petugas benar-benar terpisah dan hanya bicara lewat /internal/sync.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app /app
EXPOSE 8080 8081
CMD ["node", "server/index.js", "warga"]

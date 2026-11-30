# AROVIA production image.
#
# The frontend is pre-built into /dist (npm run build), so this image needs no
# package installation and no network access at build time. It only copies the
# static build and the dependency-free Node server. Runtime dependencies: none.
FROM node:24-alpine

ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app

COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY dist ./dist

RUN addgroup -S app && adduser -S app -G app && chown -R app:app /app
USER app

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health > /dev/null || exit 1

CMD ["node", "server/index.js"]

# Single-container deployment. Keep /app/data and /app/uploads on a persistent volume.
FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    MATRIMONY_DATA_DIR=/app/data \
    MATRIMONY_UPLOAD_DIR=/app/uploads

COPY package.json server.js ./
COPY public ./public

RUN mkdir -p /app/data /app/uploads && chown -R node:node /app
USER node

VOLUME ["/app/data", "/app/uploads"]
EXPOSE 3000

CMD ["node", "server.js"]

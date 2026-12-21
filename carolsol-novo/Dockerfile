FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server ./server
COPY public ./public
COPY db ./db
COPY scripts ./scripts
RUN mkdir -p /data/uploads
ENV PORT=3000
EXPOSE 3000
CMD ["sh", "-c", "node scripts/migrate.js && node scripts/redefinicao-boot.js && node scripts/seed.js && node server/index.js"]

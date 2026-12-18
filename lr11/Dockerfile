FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY src ./src
COPY frontend ./frontend
COPY docs ./docs
USER node
CMD ["node", "src/server.js"]

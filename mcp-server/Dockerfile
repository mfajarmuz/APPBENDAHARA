FROM node:20-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY core.js index.js README.md ./

ENV MCP_TRANSPORT=http
ENV MCP_HOST=0.0.0.0
ENV MCP_PORT=3100

EXPOSE 3100

CMD ["node", "index.js", "--http"]

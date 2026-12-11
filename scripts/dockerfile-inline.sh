#!/bin/sh
# Gera o Dockerfile com o código embutido (o Easypanel não tem acesso ao repositório privado no GitHub).
# Uso: sh scripts/dockerfile-inline.sh > /tmp/Dockerfile.inline  e cole/publique como fonte "Dockerfile" do serviço.
set -e
cd "$(dirname "$0")/.."
B64=$(tar czf - package.json src | base64 -w0)
cat <<DOCKER
FROM node:22-alpine
ENV NODE_ENV=production TZ=America/Sao_Paulo
RUN apk add --no-cache tzdata
WORKDIR /app
RUN echo '$B64' | base64 -d | tar xzf - && chown -R node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "src/server.js"]
DOCKER

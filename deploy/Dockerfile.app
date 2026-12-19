FROM node:22-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
WORKDIR /app

RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV NODE_OPTIONS=--max-old-space-size=768
WORKDIR /app

RUN groupadd --system --gid 10001 zhijing && useradd --system --uid 10001 --gid zhijing --home-dir /app zhijing
COPY --from=build --chown=zhijing:zhijing /app/dist ./dist
COPY --from=build --chown=zhijing:zhijing /app/node_modules ./node_modules
COPY --from=build --chown=zhijing:zhijing /app/package.json ./package.json
COPY --from=build --chown=zhijing:zhijing /app/public ./public
COPY --from=build --chown=zhijing:zhijing /app/scripts/run-local.mjs ./scripts/run-local.mjs

USER zhijing
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "scripts/run-local.mjs", "start", "--host", "0.0.0.0", "--port", "3000"]

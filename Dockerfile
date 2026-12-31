# syntax=docker/dockerfile:1
FROM node:26-alpine AS build
WORKDIR /app
RUN npm install -g pnpm@11.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM nginxinc/nginx-unprivileged:1.29-alpine
# Where nginx sends /api. The default is forge's Service in the grey-mother chart.
ENV FORGE_API_URL=http://forge:3000
# Whose forge this is, written into the page's company meta tag; the UI does not show it today.
# nginx does not start without the variable.
ENV COMPANY_NAME=
# Not "auto": that starts a worker per CPU of the node, whatever the pod's limits are.
RUN sed -i 's/^worker_processes .*/worker_processes 2;/' /etc/nginx/nginx.conf
COPY docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY --chmod=755 docker/check-company.sh /docker-entrypoint.d/10-check-company.sh
COPY --from=build --chown=nginx:nginx /app/dist /usr/share/nginx/html
EXPOSE 8080

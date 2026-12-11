# Stage 1: Build Vite static bundle
FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
ARG VITE_API_URL=/api
ARG VITE_SOCKET_URL=
ARG VITE_PROMETHEUS_URL=http://localhost:9090
ARG VITE_GRAFANA_URL=http://localhost:3001
ENV VITE_API_URL=$VITE_API_URL \
    VITE_SOCKET_URL=$VITE_SOCKET_URL \
    VITE_PROMETHEUS_URL=$VITE_PROMETHEUS_URL \
    VITE_GRAFANA_URL=$VITE_GRAFANA_URL

RUN npm run build

# Stage 2: Serve with Nginx
FROM nginx:1.27-alpine AS runner
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:80/ || exit 1

CMD ["nginx", "-g", "daemon off;"]

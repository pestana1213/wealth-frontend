# Builds the web app and serves it with nginx on port 8080.
#
#   docker build -t wealth-frontend .
#   docker run --rm -p 3000:8080 \
#     -e CSP_CONNECT_SRC="https://wealth.example.com https://id.example.com" \
#     wealth-frontend
#
# CSP_CONNECT_SRC is required: the origins of your wealth-service and your
# identity provider. The container refuses to start without it.

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && rm -rf dist/.vite

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx/default.conf.template nginx/security-headers.conf.template /etc/nginx/templates/
COPY nginx/require-csp-connect-src.sh /docker-entrypoint.d/05-require-csp-connect-src.sh
RUN chmod 755 /docker-entrypoint.d/05-require-csp-connect-src.sh
EXPOSE 8080

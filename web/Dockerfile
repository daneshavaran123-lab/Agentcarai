# syntax=docker/dockerfile:1
# تصویر برنامه‌ی Next.js (حالت standalone)

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# برای سرورهای داخل ایران می‌توانید یک آینه‌ی npm بدهید:
#   docker compose build --build-arg NPM_REGISTRY=https://<آینه‌ی npm>
ARG NPM_REGISTRY=https://registry.npmjs.org/
# اگر شبکه‌تان گواهی SSL اختصاصی دارد (پروکسی سازمانی): --secret id=ca,src=<مسیر فایل گواهی>
RUN --mount=type=secret,id=ca,target=/tmp/extra-ca.crt,required=false \
    if [ -s /tmp/extra-ca.crt ]; then export NODE_EXTRA_CA_CERTS=/tmp/extra-ca.crt; fi; \
    npm config set registry "$NPM_REGISTRY" && npm ci --no-audit --no-fund

FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    TZ=Asia/Tehran
# ffmpeg برای تبدیل فایل‌های صوتی آزمون گفتار (mp3/ogg/m4a → wav)
RUN apk add --no-cache ffmpeg && addgroup -S app && adduser -S app -G app
COPY --from=build /app/public ./public
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
USER app
EXPOSE 3000
CMD ["node", "server.js"]

FROM node:24-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers CI=1
WORKDIR /opt/review
RUN npm install --omit=dev --no-audit --no-fund @playwright/cli@0.1.25 \
    && node node_modules/playwright/cli.js install --with-deps firefox
ENV PATH="/opt/review/node_modules/.bin:${PATH}"
WORKDIR /tmp
USER node

# Keep this version equal to the playwright version in package-lock.json
FROM mcr.microsoft.com/playwright:v1.66.1-noble
RUN apt-get update && apt-get install -y --no-install-recommends pulseaudio pulseaudio-utils xvfb procps && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && install -d -o pwuser -g pwuser /data
COPY server.js meet.js ./
COPY examples ./examples
USER pwuser
# The container is the isolation: Chromium's own sandbox needs rights that Docker does not give
ENV HOST=0.0.0.0 PORT=8271 DATA=/data RECORDINGS=/data/recordings BROWSER_SANDBOX=off
VOLUME /data
EXPOSE 8271
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:8271/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["sh", "-c", "node examples/recorder/server.js & exec node server.js"]

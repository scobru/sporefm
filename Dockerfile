# Spore's landing page (docs/) and browser radio listener (listen/), served at /spore/ and /listen/.
FROM node:22 AS spore
ARG SPORE_REF=main
RUN git clone --depth 1 --branch "$SPORE_REF" https://github.com/scobru/spore /spore
WORKDIR /spore
RUN npm ci --ignore-scripts && npm run build:listen

FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY . .
COPY --from=spore /spore/docs site/spore
COPY --from=spore /spore/dist-listen site/listen
RUN mkdir -p playlists && chown node:node playlists
ENV PORT=80 REFRESH_HOURS=6
# Playlists are rebuilt at startup and every REFRESH_HOURS; keep them across restarts.
VOLUME /app/playlists
EXPOSE 80
USER node
CMD ["node", "server.mjs"]

FROM node:22-alpine
WORKDIR /app
COPY . .
RUN mkdir -p playlists && chown node:node playlists
ENV PORT=80 REFRESH_HOURS=6
# Playlists are rebuilt at startup and every REFRESH_HOURS; keep them across restarts.
VOLUME /app/playlists
EXPOSE 80
USER node
CMD ["node", "server.mjs"]

# NOT USED BY THE CURRENT DEPLOYMENT. render.yaml publishes a static site, so
# nothing builds this today. It is kept because it is the whole web-service
# path: if the tournament ever needs the admin console to save on the live
# site, point render.yaml at this file and add a disk (see the README).
#
# Multi-stage build: compile the React bundle, compile the Rust server, then
# ship a small runtime image that serves both.

# --- stage 1: React bundle -------------------------------------------------
FROM node:22-slim AS frontend
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- stage 2: Rust server --------------------------------------------------
FROM rust:1-slim-bookworm AS backend
WORKDIR /build
# Compile dependencies on their own layer so a source-only change does not
# rebuild the whole dependency tree.
COPY backend/Cargo.toml backend/Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs \
    && cargo build --release \
    && rm -rf src
COPY backend/src ./src
# Cargo keys off mtime; the stub main.rs above is newer than the real sources.
RUN touch src/main.rs && cargo build --release

# --- stage 3: runtime ------------------------------------------------------
FROM debian:bookworm-slim
WORKDIR /app

COPY --from=backend /build/target/release/tok-backend /usr/local/bin/tok-backend
COPY --from=frontend /build/dist ./static
# Seed copies of the tournament data. On first boot these are copied into
# TOK_DATA_DIR (a persistent disk) if it is empty.
COPY backend/data ./seed

ENV TOK_STATIC_DIR=/app/static \
    TOK_SEED_DIR=/app/seed \
    TOK_DATA_DIR=/data \
    PORT=8080

EXPOSE 8080
CMD ["tok-backend"]

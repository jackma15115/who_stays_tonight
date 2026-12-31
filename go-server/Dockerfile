# syntax=docker/dockerfile:1

# The built frontend comes in as the named build context "web", so the image serves the game itself:
#   docker buildx build --build-context web=dist/web --build-arg VERSION=v1.2.3 go-server   (from the repo root)
# Without it this empty stage stands in and the server answers the API only (docker-compose.cluster.yml builds it so).
FROM scratch AS web

# The compiler runs on the build machine and cross-compiles for each target platform (no emulation).
FROM --platform=$BUILDPLATFORM golang:1.22-alpine AS builder
WORKDIR /src

RUN apk add --no-cache ca-certificates tzdata

COPY go.mod go.sum ./
RUN go mod download

COPY . .
ARG TARGETOS
ARG TARGETARCH
ARG VERSION=dev
RUN CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH} \
    go build -trimpath -ldflags="-s -w -X main.version=${VERSION}" -o /out/overtime-server ./cmd/overtime-server

FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata wget && \
    addgroup -S overtime && adduser -S overtime -G overtime && \
    mkdir -p /data && chown -R overtime:overtime /data

WORKDIR /app
COPY --from=builder /out/overtime-server /usr/local/bin/overtime-server
COPY --from=web / /app/web

USER overtime
# STATIC_DIR only matters for ALL_IN_ONE and GAME_MASTER; with an empty /app/web, "/" answers the health JSON as before.
ENV PORT=8787 \
    SERVER_MODE=ALL_IN_ONE \
    DB_PATH=/data/overtime.db \
    REGION=AS-SE \
    STATIC_DIR=/app/web

EXPOSE 8787
ENTRYPOINT ["/usr/local/bin/overtime-server"]

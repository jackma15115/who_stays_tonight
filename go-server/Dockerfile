# syntax=docker/dockerfile:1

FROM golang:1.22-alpine AS builder
WORKDIR /src

RUN apk add --no-cache ca-certificates tzdata

COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/overtime-server ./cmd/overtime-server

FROM alpine:3.20
RUN apk add --no-cache ca-certificates tzdata wget && \
    addgroup -S overtime && adduser -S overtime -G overtime && \
    mkdir -p /data && chown -R overtime:overtime /data

WORKDIR /app
COPY --from=builder /out/overtime-server /usr/local/bin/overtime-server

USER overtime
ENV PORT=8787 \
    SERVER_MODE=ALL_IN_ONE \
    DB_PATH=/data/overtime.db \
    REGION=AS-SE

EXPOSE 8787
ENTRYPOINT ["/usr/local/bin/overtime-server"]

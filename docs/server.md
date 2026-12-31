# 服务端：双后端与三种部署模式 / Server: Dual Backends & 3 Deployment Modes

「下班别走」/ Who Stays Tonight 有两套服务端，协议和登录令牌互通。本文讲两套后端、三种部署角色、集群拓扑，以及怎么在本地把它们跑起来。线上部署和自动发布见 [deploy.md](deploy.md)，接口细节见 [protocol.md](protocol.md)。

## 目录 / Contents

1. [双后端引擎 / Dual Backend Editions](#双后端引擎--dual-backend-editions)
2. [三种部署角色 / Three Deployment Modes](#三种部署角色--three-deployment-modes-server_mode----mode)
3. [集群拓扑图 / Cluster Topology](#集群拓扑图--cluster-topology)
4. [匹配与拉取令牌直连时序 / Sequence](#匹配与拉取令牌直连时序--liveness-probe-join-token-pull--settlement-sequence)
5. [启动指南 / Running All 3 Modes](#启动指南单机与分布式集群--running-all-3-modes)

## 双后端引擎 / Dual Backend Editions

- **Cloudflare Edge Edition (`worker/` + `shared/`)**:
  - **中文**：基于 Cloudflare Workers 无服务器边缘计算，`MatchmakerDO` / `GlobalMatchDO` 负责大区与全球跨服匹配，`RoomDO` 负责单房间权威状态机与 Alarm AI 计时，Cloudflare D1 (SQLite) 存储持久化用户资产与战绩。
  - **English**: Built on Cloudflare Workers with `MatchmakerDO` / `GlobalMatchDO` for regional-to-global matchmaking, `RoomDO` Durable Objects for authoritative room state & AI alarms, and Cloudflare D1 (SQLite) for persistence.
- **Golang Standalone & Cluster Edition (`go-server/`)**:
  - **中文**：基于 Go 高并发 Goroutine Actor 房间模型 + SQLite WAL 模式存储 + 原生 RFC-6455 WebSocket，编译为单文件二进制，适合容器化、裸金属多机房及私有云弹性部署，且可与 Cloudflare Worker 节点**跨语言混合组网**。
  - **English**: Built in Go with per-room Goroutine Actors, SQLite (WAL), and low-latency WebSockets. Compiles to a single self-contained binary and interoperates directly with Cloudflare Worker nodes in hybrid clusters.

## 三种部署角色 / Three Deployment Modes (`SERVER_MODE` / `--mode`)

| 模式 / Mode | 数据库依赖 / DB | 开放职责 / Responsibilities | 角色隔离与安全边界 / Role Isolation |
| :--- | :---: | :--- | :--- |
| **`ALL_IN_ONE`** | SQLite / D1 | 单进程同时承载账号鉴权、商城社交、排位排行榜、匹配队列（`/ws/match`）与实时牌桌（`/ws/room/:roomId`），适合本地开发与单机部署 | 同时启用全部 `/api/*` 与 `/ws/*` 路由 |
| **`GAME_MASTER`** | SQLite / D1 | **控制与数据中心**：处理登录注册、D1/SQLite 读写、排行榜、好友系统与匹配大厅（`/ws/match`, `/api/solo`, `/api/room`, `/api/room/join`）；定时/按需通过 `GET /internal/health` 探测存活 `GAME_UNIT`（自动跳过宕机节点），拉取单元签发的入房令牌 `ticket` 与直连 `wsUrl` 下发前端，并通过 `POST /internal/matches/settle` 接收完赛结算回调 | 拒绝直接承载房间连接（`GET /ws/room/:roomId` 返回 `421 Misdirected Request`） |
| **`GAME_UNIT`** | **无数据库 (Stateless / DB-Free)** | **纯实时牌桌计算节点**：零数据库依赖，仅暴露集群内部接口（`/internal/health`, `/internal/rooms/allocate`, `/internal/rooms/join-token`）与房间直连通道 `GET /ws/room/:roomId?v=2&ticket=<joinToken>`；仅凭 HMAC 一次性/绑定座位 `ticket` 鉴权入座，对局结束后自动回调 `GAME_MASTER` 完成金币与段位分落库 | 拒绝登录注册与匹配请求（`/api/register`, `/ws/match` 返回 `404`）；所有 `/internal/*` 强制校验 `X-Cluster-Secret`（未授权返回 `401/403`） |

## 集群拓扑图 / Cluster Topology

```mermaid
flowchart LR
  subgraph WebClient["3D Web Client (React 19 + Three.js + Web Audio)"]
    HUD["Bilingual Lobby, Modals & Table HUD"]
    GLB["OfficeScene & 3D Turntable (.glb Models)"]
  end

  subgraph ControlPlane["GAME_MASTER (Go or Cloudflare Worker)"]
    AuthAPI["Auth / Shop / Friends / Leaderboard (/api/*)"]
    Match["Matchmaker (/ws/match, /api/solo, /api/room)"]
    SettleRPC["Settlement Receiver (/internal/matches/settle)"]
    DB[("D1 / SQLite Database")]
  end

  subgraph DataPlane["Stateless GAME_UNIT Pool (Go and/or Worker Nodes)"]
    Unit1["GAME_UNIT #1 (Memory Rooms + AI Actors)"]
    Unit2["GAME_UNIT #2 (Memory Rooms + AI Actors)"]
  end

  HUD -->|"1. HTTPS Auth, Shop & Friends"| AuthAPI
  HUD <-->|"2. WSS Matchmaking (/ws/match)"| Match
  AuthAPI --> DB
  SettleRPC --> DB
  Match -->|"3. Probe (/internal/health) & Pull Ticket (/internal/rooms/allocate)"| Unit1
  Match -->|"Failover / Load Balance"| Unit2
  HUD <-->|"4. Direct WSS Gameplay (/ws/room/:id?v=2&ticket=...)"| Unit1
  Unit1 -->|"5. Post-Match Callback (/internal/matches/settle)"| SettleRPC
```

## 匹配与拉取令牌直连时序 / Liveness Probe, Join-Token Pull & Settlement Sequence

```mermaid
sequenceDiagram
  autonumber
  participant C as "3D Client (Browser)"
  participant M as "GAME_MASTER (Auth + DB + Match)"
  participant UDead as "GAME_UNIT #0 (Offline)"
  participant ULive as "GAME_UNIT #1 (Healthy)"

  C->>M: "WSS /ws/match (or POST /api/room, /api/solo)"
  M->>UDead: "GET /internal/health (X-Cluster-Secret)"
  UDead--xM: "Timeout / Connection Refused (Skipped)"
  M->>ULive: "GET /internal/health (X-Cluster-Secret)"
  ULive-->>M: "200 OK { activeRooms, publicUrl, wsBaseUrl }"
  M->>ULive: "POST /internal/rooms/allocate { roomId, slots, masterCallbackUrl }"
  ULive-->>M: "200 OK { unitUrl, wsBaseUrl, tickets: { userId: joinToken } }"
  M-->>C: "matched { roomId, wsUrl, unitUrl, ticket: joinToken }"
  Note over C,ULive: "Client connects directly to GAME_UNIT using ONLY ticket (no UserToken / no DB on Unit)"
  C->>ULive: "WSS /ws/room/:roomId?v=2&ticket=<joinToken>"
  ULive-->>C: "Authoritative 4P State + AI Turns + Chat/Emoji"
  Note over ULive,M: "Match reaches phase = ended"
  ULive->>M: "POST /internal/matches/settle (X-Cluster-Secret)"
  M-->>ULive: "200 OK { settlements (Coins & RP persisted in D1/SQLite) }"
  ULive-->>C: "match_result { winnerSeat, settlements }"
```

## 启动指南：单机与分布式集群 / Running All 3 Modes

只想在本地玩一局，看 [README 的「本地运行」](../README.md#本地运行)就够了。下面是三种模式和集群的完整启动方式。

首先构建前端静态资源（产出于 `dist/client/`，供 Go 服务端或本地 Worker 直接托管）：

```bash
node scripts/build_client.mjs
```

### 方式 A：Golang 后端 (`go-server/`) — 单节点与分布式集群

1. **编译 Go 服务端二进制 / Build Go Binary**：
   ```bash
   cd go-server
   go build -o overtime-server ./cmd/overtime-server
   cd ..
   ```

2. **模式 1：`ALL_IN_ONE`（单进程包揽鉴权 + SQLite + 匹配 + 牌桌）**：
   ```bash
   ./go-server/overtime-server \
     --mode ALL_IN_ONE \
     --port 8787 \
     --db ./overtime.sqlite \
     --public-url http://127.0.0.1:8787 \
     --secret dev-game-secret-change-me
   ```

3. **模式 2 + 3：`1 × GAME_MASTER` + `2 × GAME_UNIT` 分布式集群**：
   ```bash
   # 终端 1：启动无数据库牌桌节点 GAME_UNIT #1
   ./go-server/overtime-server \
     --mode GAME_UNIT \
     --port 8791 \
     --public-url http://127.0.0.1:8791 \
     --secret prod-shared-game-secret \
     --cluster-secret prod-internal-cluster-secret

   # 终端 2：启动无数据库牌桌节点 GAME_UNIT #2
   ./go-server/overtime-server \
     --mode GAME_UNIT \
     --port 8792 \
     --public-url http://127.0.0.1:8792 \
     --secret prod-shared-game-secret \
     --cluster-secret prod-internal-cluster-secret

   # 终端 3：启动中心控制与数据节点 GAME_MASTER
   ./go-server/overtime-server \
     --mode GAME_MASTER \
     --port 8790 \
     --db ./master.sqlite \
     --unit-urls http://127.0.0.1:8791,http://127.0.0.1:8792 \
     --public-url http://127.0.0.1:8790 \
     --secret prod-shared-game-secret \
     --cluster-secret prod-internal-cluster-secret
   ```

### 方式 B：Cloudflare Workers 后端 — 单节点与分布式集群

1. **本地 Wrangler 开发 (`ALL_IN_ONE`)**：
   ```bash
   npm install
   npm run db:migrate:local
   npm run dev:api   # http://127.0.0.1:8787
   npm run dev:web   # http://127.0.0.1:5173
   ```

2. **本地多实例 3 模式仿真 (`scripts/e2e_local_server.mjs`)**：
   ```bash
   # 启动 Worker GAME_UNIT 节点
   node scripts/e2e_local_server.mjs \
     --mode GAME_UNIT --port 8801 \
     --public-url http://127.0.0.1:8801 \
     --secret prod-shared-game-secret \
     --cluster-secret prod-internal-cluster-secret

   # 启动 Worker GAME_MASTER 节点（可混合指向 Worker 或 Go 的 GAME_UNIT URL！）
   node scripts/e2e_local_server.mjs \
     --mode GAME_MASTER --port 8800 --db ./worker_master.sqlite \
     --unit-urls http://127.0.0.1:8801,http://127.0.0.1:8791 \
     --public-url http://127.0.0.1:8800 \
     --secret prod-shared-game-secret \
     --cluster-secret prod-internal-cluster-secret
   ```

3. **Cloudflare Wrangler 多服务生产配置环境变量**：
   - 在 **Master Worker** 中设置：`SERVER_MODE="GAME_MASTER"`、`GAME_UNIT_URLS="https://unit-sin.example.com,https://unit-nrt.example.com"`、`GAME_SECRET`、`CLUSTER_SECRET` 及 D1 数据库绑定。
   - 在 **Unit Worker** 中设置：`SERVER_MODE="GAME_UNIT"`、`PUBLIC_URL="https://unit-sin.example.com"`、`GAME_SECRET`、`CLUSTER_SECRET`（无需绑定 D1 数据库）。

### 方式 C：Docker Compose 一键拉起分布式集群 (`1 Master + 2 Units`)

集群配置在 [`go-server/docker-compose.cluster.yml`](../go-server/docker-compose.cluster.yml)：一个 `GAME_MASTER`（端口 `8787`，数据卷 `master-data`），两个 `GAME_UNIT`（端口 `9101`、`9102`，分属 `AS-SE` 和 `AS-E` 赛区）。`GAME_SECRET`、`CLUSTER_SECRET` 从环境变量读，不设就用开发用的默认值。这个配置构建的镜像不带前端，只提供 API。

The cluster is defined in `go-server/docker-compose.cluster.yml`: one `GAME_MASTER` on port `8787` and two `GAME_UNIT`s on `9101` and `9102`. `GAME_SECRET` and `CLUSTER_SECRET` come from the environment (dev defaults otherwise). The image it builds has no frontend and serves the API only.

启动命令 / Launch with Docker Compose:

```bash
docker compose -f go-server/docker-compose.cluster.yml up --build
```

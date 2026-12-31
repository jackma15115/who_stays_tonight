# Overtime Liars · 凌晨甩锅局

> **3D Corporate *Liar's Bar* on the Web — Bluff Your Coworkers or Shoulder the Laptop for All-Night Overtime!**  
> **3D 社畜版《骗子酒馆》网页联机博弈 — 面不改色甩锅同事，输了就解锁手机排雷、扛起笔记本通宵加班！**

Built with **Three.js (50 Native `.glb` PBR 3D Models)** + **React 19** + **Procedural Web Audio SFX** on the frontend, paired with **Dual 100%-Wire-Compatible Backends** (**Cloudflare Workers + Durable Objects + D1** AND **Golang + SQLite + Goroutine Actors** in `go-server/`), supporting **3 Flexible Deployment Modes (`ALL_IN_ONE`, `GAME_MASTER`, `GAME_UNIT`)**.

## 目录 / Table of Contents

1. [核心亮点 / Key Highlights](#1-核心亮点--key-highlights)
2. [双后端引擎与三种分布式部署模式 / Dual Backends & 3 Deployment Modes](#2-双后端引擎与三种分布式部署模式--dual-backends--3-deployment-modes)
3. [分布式架构与时序图 / Distributed Architecture & Sequence Diagrams](#3-分布式架构与时序图--distributed-architecture--sequence-diagrams)
4. [四大博弈模式 / Four Game Modes](#4-四大博弈模式--four-game-modes)
5. [1/7 办公手机夺命排雷 / 1-in-7 Work Phone Roulette](#5-17-办公手机夺命排雷--1-in-7-work-phone-roulette)
6. [3D 资产、大厅转盘、音效与漫画引导 / 3D Assets, Turntable, Audio & Manga Intro](#6-3d-资产大厅转盘音效与漫画引导--3d-assets-turntable-audio--manga-intro)
7. [段位排位、好友开黑与局内聊天 / Ranked RP, Leaderboards, Friends & Chat](#7-段位排位好友开黑与局内聊天--ranked-rp-leaderboards-friends--chat)
8. [启动指南：单机与分布式集群 (Go / Workers / Docker Compose) / Running All 3 Modes](#8-启动指南单机与分布式集群-go--workers--docker-compose--running-all-3-modes)
9. [自动化质检与全链路 E2E 套件 / Automated QA & Multi-Topology E2E Suites](#9-自动化质检与全链路-e2e-套件--automated-qa--multi-topology-e2e-suites)
10. [Cloudflare 生产部署指南 / Cloudflare Production Deployment](#10-cloudflare-生产部署指南--cloudflare-production-deployment)
11. [自动发布：二进制、镜像与网页包 / Automatic Releases](#11-自动发布二进制镜像与网页包--automatic-releases)
12. [REST、内部集群 RPC 与 WebSocket 协议手册 / Protocol Reference](#12-rest内部集群-rpc-与-websocket-协议手册--protocol-reference)

## 1. 核心亮点 / Key Highlights

| 模块 / Feature | 中文说明 | English Summary |
| :--- | :--- | :--- |
| **双后端对等架构** | 同时提供 **Cloudflare Workers (DO + D1)** 与 **Golang (`go-server/`, SQLite + Goroutine Actors)** 两套 100% 协议与 HMAC 令牌互通的权威服务端 | Dual 100% wire- & HMAC-compatible backends: **Cloudflare Workers (DO + D1)** and **Golang (SQLite + Goroutine Actors)** |
| **三种分布式部署模式** | 支持 `ALL_IN_ONE`（单节点全栈）、`GAME_MASTER`（账号/数据/匹配控制面）与 `GAME_UNIT`（无数据库纯内存牌桌计算节点，支持跨语言混合组网） | Supports `ALL_IN_ONE`, `GAME_MASTER` (auth/DB/matchmaking control plane), and stateless DB-free `GAME_UNIT` nodes |
| **双语无感切换** | 完整 `中文 / English` 双语 UI、卡牌、漫画分镜与 7 大办公 App 消息库（138 项键值 100% 对齐） | 100% parity across 138 `zh` / `en` UI, card, comic, and 7-app message strings |
| **四大玩法模式** | `经典甩锅` · `老板空降(恶魔)` · `大乱斗(混乱)` · `甩锅摇骰`（支持 4 档 AI 难度 Lv.1–Lv.4） | `Classic Deck`, `Devil Boss`, `Office Chaos`, and `Liar's Dice` with 4 AI difficulty levels |
| **50 个原生 `.glb` 模型** | 8 名社畜角色（4 男 4 女，注册即送 1 男 1 女）+ 40 套带骨骼节点专属装扮 + 笔记本/手机道具 | 8 sculpted characters (4M/4F, 2 free starters) + 40 articulated outfits + laptop & phone props |
| **3D 展台与合成音效** | 3D 角色装扮旋转展台（Lobby & Shop Turntable）+ 零外部音频依赖的 Web Audio 程序化音效与会议室环境音 | Interactive 3D Turntable + zero-asset procedural Web Audio SFX & 1:30 AM conference room hum |
| **全球/地区排位与社交** | 6 大社畜段位、全球 Top 50 与地区段位榜、生涯档案、好友系统、一键开房拉人、局内实时文字/快捷表情嘴炮 | 6 corporate rank tiers, Global & Regional leaderboards, Career Dossier, Friends & Room Invites, live Text/Emoji chat |

## 2. 双后端引擎与三种分布式部署模式 / Dual Backends & 3 Deployment Modes

### 双后端引擎 / Dual Backend Editions
- **Cloudflare Edge Edition (`worker/` + `shared/`)**:
  - **中文**：基于 Cloudflare Workers 无服务器边缘计算，`MatchmakerDO` / `GlobalMatchDO` 负责大区与全球跨服匹配，`RoomDO` 负责单房间权威状态机与 Alarm AI 计时，Cloudflare D1 (SQLite) 存储持久化用户资产与战绩。
  - **English**: Built on Cloudflare Workers with `MatchmakerDO` / `GlobalMatchDO` for regional-to-global matchmaking, `RoomDO` Durable Objects for authoritative room state & AI alarms, and Cloudflare D1 (SQLite) for persistence.
- **Golang Standalone & Cluster Edition (`go-server/`)**:
  - **中文**：基于 Go 高并发 Goroutine Actor 房间模型 + SQLite WAL 模式存储 + 原生 RFC-6455 WebSocket，编译为单文件二进制，适合容器化、裸金属多机房及私有云弹性部署，且可与 Cloudflare Worker 节点**跨语言混合组网**。
  - **English**: Built in Go with per-room Goroutine Actors, SQLite (WAL), and low-latency WebSockets. Compiles to a single self-contained binary and interoperates directly with Cloudflare Worker nodes in hybrid clusters.

### 三种部署角色 / Three Deployment Modes (`SERVER_MODE` / `--mode`)

| 模式 / Mode | 数据库依赖 / DB | 开放职责 / Responsibilities | 角色隔离与安全边界 / Role Isolation |
| :--- | :---: | :--- | :--- |
| **`ALL_IN_ONE`** | SQLite / D1 | 单进程同时承载账号鉴权、商城社交、排位排行榜、匹配队列（`/ws/match`）与实时牌桌（`/ws/room/:roomId`），适合本地开发与单机部署 | 同时启用全部 `/api/*` 与 `/ws/*` 路由 |
| **`GAME_MASTER`** | SQLite / D1 | **控制与数据中心**：处理登录注册、D1/SQLite 读写、排行榜、好友系统与匹配大厅（`/ws/match`, `/api/solo`, `/api/room`, `/api/room/join`）；定时/按需通过 `GET /internal/health` 探测存活 `GAME_UNIT`（自动跳过宕机节点），拉取单元签发的入房令牌 `ticket` 与直连 `wsUrl` 下发前端，并通过 `POST /internal/matches/settle` 接收完赛结算回调 | 拒绝直接承载房间连接（`GET /ws/room/:roomId` 返回 `421 Misdirected Request`） |
| **`GAME_UNIT`** | **无数据库 (Stateless / DB-Free)** | **纯实时牌桌计算节点**：零数据库依赖，仅暴露集群内部接口（`/internal/health`, `/internal/rooms/allocate`, `/internal/rooms/join-token`）与房间直连通道 `GET /ws/room/:roomId?v=2&ticket=<joinToken>`；仅凭 HMAC 一次性/绑定座位 `ticket` 鉴权入座，对局结束后自动回调 `GAME_MASTER` 完成金币与段位分落库 | 拒绝登录注册与匹配请求（`/api/register`, `/ws/match` 返回 `404`）；所有 `/internal/*` 强制校验 `X-Cluster-Secret`（未授权返回 `401/403`） |

## 3. 分布式架构与时序图 / Distributed Architecture & Sequence Diagrams

### 集群拓扑图 / Cluster Topology

```mermaid
flowchart LR
  subgraph WebClient["3D Web Client (React 19 + Three.js + Web Audio)"]
    HUD["Bilingual Lobby, Modals & Table HUD"]
    GLB["OfficeScene & 3D Turntable (50 .glb Models)"]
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

### 匹配与拉取令牌直连时序 / Liveness Probe, Join-Token Pull & Settlement Sequence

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

## 4. 四大博弈模式 / Four Game Modes

### 1) `classic` — 经典甩锅 / Classic Deck
- **中文**：20 张牌（`6×需求文档 PRD`、`6×排期表 DDL`、`6×周报 REPORT`、`2×老板口头需求 JOKER` 万能真牌），4 人每人发 5 张。每轮指定一种「背锅主牌」，每次可扣出 `1–3` 张牌声称全部为主牌。下家可选择继续跟牌或拍桌高喊 **「抓他撒谎！(LIAR!)」**——撒谎者或错怪同事者必须解锁工作手机排雷！
- **English**: 20-card deck (`6 PRD`, `6 DDL`, `6 REPORT`, `2 JOKER` wildcards), 5 cards dealt per player. Each round names a Target Document; play `1–3` cards face-down claiming they match the target, or slam **CALL LIAR!** on the previous play. Whoever lied—or falsely accused an honest coworker—must unlock their work phone.

### 2) `devil` — 老板空降(恶魔) / Devil Boss
- **中文**：将 1 张万能牌替换为高危陷阱卡 **`DEVIL`（老板空降）**。`DEVIL` **必须单独打出**（不可与其他牌混出）。一旦下家对单张 `DEVIL` 喊出质疑，**除出牌者外的其余所有在座同事**全部进入 `punishQueue` 轮流查手机排雷！
- **English**: Replaces one `JOKER` with **`DEVIL` (Devil Boss)**, which **must be played solo**. If challenged, the Devil player is immune while **every other surviving coworker** at the table is queued into `punishQueue` to check their work phones in clockwise order.

### 3) `chaos` — 大乱斗(混乱) / Office Chaos
- **中文**：12 张快节奏牌组（`5×PRD`、`5×DDL`、`1×甩锅王 MASTER`、`1×全员内卷 CHAOS`），每人发 3 张，**每回合只能出 1 张牌**：
  - 抓到普通假牌：**质疑成功者可自由指定**任意一名在座同事查手机！
  - 质疑到 **`MASTER`（甩锅王）**：由**打出 `MASTER` 的玩家**反手点名一名同事查手机！
  - 质疑到 **`CHAOS`（全员内卷）**：**全场所有存活玩家**依次查手机排雷（若最后 2 名存活者在同一轮 `CHAOS` 队列中双双踩雷，则打出 `CHAOS` 的设局者按确定性规则绝杀胜出）！
- **English**: Fast 12-card deck (`5 PRD`, `5 DDL`, `1 MASTER`, `1 CHAOS`), 3 cards per player, **strictly 1 card per turn**:
  - Catching a normal bluff lets the **accuser pick** which coworker checks their phone.
  - Challenging **`MASTER` (Blame Master)** lets the **`MASTER` player pick** any surviving coworker as the scapegoat.
  - Challenging **`CHAOS` (All-Hands Chaos)** forces **every surviving player** to check their phone (with a deterministic tie-breaker crowning the `CHAOS` card player if the final 2 survivors both hit P0 bombs in the same queue).

### 4) `dice` — 甩锅摇骰 / Liar's Dice
- **中文**：每人 5 颗骰子，`1` 点为万能点数（除非当前直接喊 `1` 点）。轮流向上加注数量或点数（严格单调递增），或发起 **「开骰质疑 (LIAR!)」** 与 **「精准预言 (SPOT ON!)」**（点数与全场实际总数分毫不差时，其余全员受罚！）。每次受罚喝下 1 瓶过期功能饮料，**喝满 2 瓶直接扛电脑通宵加班**！
- **English**: 5 dice per player with **`1`s wild** (unless bidding on `1`s). Players monotonically raise `(quantity, face)`, call **LIAR!**, or call **SPOT ON!** (if `actualCount === bid.quantity`, *every other surviving coworker* drinks; otherwise the caller drinks). Drinking **2 expired energy drinks** eliminates the player into overtime.

## 5. 1/7 办公手机夺命排雷 / 1-in-7 Work Phone Roulette

在纸牌模式中，每位玩家开局的手机里在 **7 大办公软件**中随机埋有 **1 条致命 P0 紧急需求**（其余 6 个为茶水间咖啡、拼单奶茶、消防演习等无害摸鱼通知）：

- **7 Work Apps**: `Slack` · `Microsoft Teams` · `Google Chat` · `Lark (飞书)` · `Gmail` · `WhatsApp` · `WeChat (微信)`
- **递增压迫感 / Escalating Odds**: 已点开过的安全 App 在整局内保持已读绿勾状态，存活概率从 `6/7` -> `5/6` -> `4/5` ... 一路逼近 `0%`（最多第 7 次必爆，绝不死锁）。
- **通宵加班淘汰演出 / Overtime Laptop Elimination**: 一旦点中 P0 夺命红点（如生产库 CPU 100% 或老板 5 条 59 秒语音），角色头顶红色警报灯闪烁、电火花飞溅，当场合上手机、**扛起发光的笔记本电脑（`laptop.glb`）进入通宵加班状态**！

## 6. 3D 资产、大厅转盘、音效与漫画引导 / 3D Assets, Turntable, Audio & Manga Intro

- **50 Native `.glb` Binary Models (`client/public/models/`)**:
  - `models/chars/{m1..m4,f1..f4}_base.glb` — 8 名写实比例社畜头部与发型基底模型（`陆小卷 / Leo Crunch`、`林早八 / Mia Dawn`、`陈大饼 / Victor Vision`、`张秃然 / Kevin Root`、`顾摸鱼 / Owen Slack`、`苏甲甲 / Claire Client`、`周复盘 / Grace Retro`、`许实习 / Chloe Intern`）。
  - `models/outfits/{m1..m4,f1..f4}_{1..5}.glb` — 每名角色 5 套共 40 套专属职场装扮（T1 普通 -> T2 稀有 -> T3 史诗 -> T4 传说），均内置内嵌 PNG 贴图及 `HeadMount`、`LeftArm`、`RightArm` 骨骼挂点。
  - `models/props/laptop.glb` & `models/props/phone.glb` — 3D 发光办公笔记本与解锁排雷智能手机道具。
- **3D Avatar Turntable (`AvatarPreview3D.tsx` + `ShopModal.tsx`)**:
  - 大厅与角色装扮商店实时渲染 360° 3D 旋转展示台，支持触屏/鼠标拖拽环顾与惯性阻尼旋转。
- **Procedural Web Audio SFX (`client/src/audio/SoundEngine.ts`)**:
  - 纯 Web Audio API 实时合成会议室底噪、甩牌破风、拍桌质疑、摇骰碰撞、心跳倒计时与 P0 警报轰鸣。
- **4-Panel SVG Manga Intro (`client/src/components/ComicIntroModal.tsx`)**:
  - 内置双语矢量四格漫画与四大模式排雷速查手册。

## 7. 段位排位、好友开黑与局内聊天 / Ranked RP, Leaderboards, Friends & Chat

| 图标 | 职级代号 | 段位 ID | 最低段位分 (`minRp`) | 中文称号 | English Title |
| :---: | :---: | :--- | :---: | :--- | :--- |
| 🥉 | `P1` | `intern` | `0` | 实习背锅侠 | Intern Scapegoat |
| 🥈 | `P2` | `junior` | `1100` | 初级打工人 | Junior Grinder |
| 🥇 | `P3` | `senior` | `1300` | 资深摸鱼师 | Senior Slacker |
| 💎 | `M1` | `manager` | `1550` | 甩锅主管 | Blame Manager |
| 🔥 | `M2` | `director` | `1850` | 画饼总监 | Synergy Director |
| 👑 | `CTO` | `god` | `2200` | 准点下班之神 | Clock-Out God |

- **积分与摸鱼币结算**: 新用户初始 `1000 RP` + `300 摸鱼币`（默认赠送 `char_m1`、`char_f1` 及两套初始装扮）。多人联机胜场 `+32 RP / +200 币`（参与 `+40 币 / -20 RP`）；单机人机按 AI 难度奖励 `+5..+22 RP` 与 `+60..+180 币`。
- **全球总榜、地区榜与生涯档案 (`LeaderboardModal.tsx` & `CareerModal.tsx`)**: 支持查看全球 Top 50、各赛区排行榜及个人 6 级晋升路线图、胜率/排雷生还率 KPI 与近期对局记录。
- **好友与房间邀请 (`FriendsModal.tsx`)**: 按用户名搜索添加摸鱼搭子、审批好友申请、一键「开房并拉人」或拉入当前 6 位房间码私人房。
- **局内文字与快捷表情聊天 (`GameTableHUD.tsx`)**: 支持 120 字实时文字嘴炮与 8 款职场快捷表情（`😅 🤡 💀 🔥 👀 💻 ☕ 🙏`），角色头顶弹出实时浮动气泡。

## 8. 启动指南：单机与分布式集群 (Go / Workers / Docker Compose) / Running All 3 Modes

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

```yaml
# docker-compose.cluster.yml
services:
  game-unit-1:
    build:
      context: .
      dockerfile: go-server/Dockerfile
    command:
      - "--mode=GAME_UNIT"
      - "--port=8081"
      - "--public-url=http://127.0.0.1:8081"
      - "--secret=${GAME_SECRET:-change-me-game-secret}"
      - "--cluster-secret=${CLUSTER_SECRET:-change-me-cluster-secret}"
    ports:
      - "8081:8081"

  game-unit-2:
    build:
      context: .
      dockerfile: go-server/Dockerfile
    command:
      - "--mode=GAME_UNIT"
      - "--port=8082"
      - "--public-url=http://127.0.0.1:8082"
      - "--secret=${GAME_SECRET:-change-me-game-secret}"
      - "--cluster-secret=${CLUSTER_SECRET:-change-me-cluster-secret}"
    ports:
      - "8082:8082"

  game-master:
    build:
      context: .
      dockerfile: go-server/Dockerfile
    depends_on:
      - game-unit-1
      - game-unit-2
    command:
      - "--mode=GAME_MASTER"
      - "--port=8080"
      - "--db=/data/overtime.sqlite"
      - "--unit-urls=http://game-unit-1:8081,http://game-unit-2:8082"
      - "--public-url=http://127.0.0.1:8080"
      - "--secret=${GAME_SECRET:-change-me-game-secret}"
      - "--cluster-secret=${CLUSTER_SECRET:-change-me-cluster-secret}"
    volumes:
      - master_data:/data
    ports:
      - "8080:8080"

volumes:
  master_data:
```

启动命令 / Launch with Docker Compose:

```bash
docker compose -f docker-compose.cluster.yml up --build
```

## 9. 自动化质检与全链路 E2E 套件 / Automated QA & Multi-Topology E2E Suites

```bash
# 1) 校验 50 个 .glb 模型头/贴图/骨骼节点 + SQLite 迁移种子 + 中英 i18n 对齐
python3 scripts/verify_project.py

# 2) 400 场完整 4 人 AI 引擎压力对局 (classic / devil / chaos / dice 各 100 场)
node scripts/test_engine_stress.mjs

# 3) Worker 单节点全栈 REST + D1 + Durable Objects + 16 组 AI 难度 + 4P 联机结算 E2E
node scripts/test_backend_e2e.mjs

# 4) 分布式 3 模式 × 4 大拓扑全链路 E2E (Go ALL_IN_ONE / Go 集群 / Worker 集群 / Go<->Worker 跨语言混部 + 宕机故障转移)
node scripts/test_cluster_3modes_e2e.mjs

# 5) 真实无头 Chrome WebGL 3D 桌面端 (1440x900) + 移动端触屏竖屏/横屏 (390x844 & 844x390) 浏览器 E2E（Playwright 驱动本机已装的 Chrome，不需要另装驱动）
node scripts/test_browser_e2e.mjs

# 6) 一键执行发布前总门禁检查
./scripts/deploy_check.sh
```

## 10. Cloudflare 生产部署指南 / Cloudflare Production Deployment

线上：前端 Cloudflare Pages 项目 `office-cards`（https://office-cards.pages.dev），后端 Worker `office-cards-api` + D1 `office-cards-db`。全部用 wrangler 的标准命令，配置在 `wrangler.toml`（后端）和 `client/.env.live`（前端找后端的地址，只有部署时的 `vite build --mode live` 读它，本地构建和测试不受影响）。

1. **账号和令牌 / Credentials**：把 `.env.example` 复制成 `.env`，填 `CLOUDFLARE_ACCOUNT_ID` 和 `CLOUDFLARE_API_TOKEN`（令牌权限：Workers 脚本、D1、Pages 都要 Edit）。wrangler 会自动读 `.env`，它不进 git。

2. **第一次部署前 / Once**：
   ```bash
   npx wrangler d1 create office-cards-db        # 把输出的 database_id 填进 wrangler.toml 顶部的 [[d1_databases]]
   npx wrangler secret put GAME_SECRET           # 登录令牌的签名密钥，随机长串；之后别换，换了所有人都要重新登录
   npx wrangler pages project create office-cards --production-branch main
   ```

3. **每次部署 / Every deploy**：
   ```bash
   npm run deploy            # = db:migrate:remote → deploy:api（wrangler deploy）→ deploy:web（vite build --mode live 到 dist/live，再 wrangler pages deploy；本地的 dist/client 不受影响）
   ```

分布式模式（`--env master` / `--env unit`）的配置也在 `wrangler.toml`，另需 `wrangler secret put CLUSTER_SECRET`。

## 11. 自动发布：二进制、镜像与网页包 / Automatic Releases

每次推送到 `main`，只要改动不全是文档（`docs/` 和 `*.md`），GitHub Actions（`.github/workflows/release.yml`）就自动发布下一个补丁版本：先跑 `go test ./...` 和 `npm run typecheck`，再构建全部产物，全部成功后才推镜像、打 tag、建 Release（附自动生成的更新说明）。还没有任何 tag 时，第一个版本是 `v0.1.0`。

Every push to `main` that changes more than docs publishes the next patch version automatically: tests first, then every build; the image, the tag and the release (with generated notes) come only after all of them succeed. The first version is `v0.1.0`.

- **升 minor / major 版本**：GitHub 上 Actions → Release → Run workflow，勾上 `release`，`bump` 选 `minor` 或 `major`。不勾 `release` 就是演练：全部照样构建，产物留在这次运行的 Artifacts 里，不推镜像，也不打 tag。 / Minor and major bumps: Actions → Release → Run workflow with `release` ticked and `bump` chosen. Unticked it is a dry run: everything is built and kept as artifacts, nothing is published.
- **失败了就重跑 / Re-runs**：直接重跑失败的那次运行。提交上已经有版本 tag 时会沿用它，不会再升一个版本。 / Re-running a failed run reuses the tag already on the commit.

| 文件 / File | 中文说明 | English |
| :--- | :--- | :--- |
| `who-stays-tonight-server-<版本>-<os>-<arch>.tar.gz` / `.zip` | Go 服务端 `overtime-server`（Linux 和 macOS 的 amd64/arm64，Windows amd64），附运行说明 | Go server for linux/darwin amd64+arm64 and windows amd64, with a run note |
| `who-stays-tonight-web-<版本>.zip` | 网页前端部署包，`index.html` 在压缩包根目录；同源构建，调用当前域名下的 `/api` 和 `/ws` | Web bundle, `index.html` at the zip root; a same-origin build that calls `/api` and `/ws` on its own host |
| `SHA256SUMS.txt` | 以上文件的 SHA-256 校验和 | SHA-256 checksums of the files above |
| `ghcr.io/<owner>/<repo>`（全小写） | 多架构镜像（linux/amd64、linux/arm64），前端已打包在里面；标签 `X.Y.Z`、`X.Y`、`latest` | Multi-arch image (lowercase name) with the frontend inside; tags `X.Y.Z`, `X.Y`, `latest` |

运行镜像，游戏和 API 在同一个端口 / Run the image, game and API on one port:

```bash
docker run -d -p 8787:8787 -v wst-data:/data \
  -e GAME_SECRET=<自己的长随机串 / a long private value> \
  ghcr.io/<owner>/<repo>:latest
# 打开 / open http://localhost:8787
```

运行二进制加网页包 / Run the binary with the web bundle:

```bash
tar -xzf who-stays-tonight-server-v0.1.0-linux-amd64.tar.gz
unzip who-stays-tonight-web-v0.1.0.zip -d web
./overtime-server --static-dir ./web --db ./overtime.db --secret <自己的长随机串 / a long private value>
```

网页包也可以放在自己的 Web 服务器（nginx 等）上，只要把 `/api` 和 `/ws`（WebSocket）反向代理到 Go 服务端。`overtime-server -version` 显示版本。 / The web bundle can also sit behind your own web server that forwards `/api` and `/ws` (WebSocket) to the Go server. `overtime-server -version` prints the version.

> **生产环境必须把 `GAME_SECRET`（或 `--secret`）设成自己的私密长随机串。** 默认值 `overtime-liars-dev-secret` 只供开发，谁拿到它都能伪造登录令牌。 / **Set `GAME_SECRET` to a private value in production.** The default is a dev secret anyone can use to forge tokens.

> GHCR 镜像第一次推送后，package 默认是私有的。要让别人能拉取，到 GitHub 上这个 package 的 Package settings → Change visibility 改成 Public。 / The first push makes the GHCR package private; change its visibility in the package's settings on GitHub.

## 12. REST、内部集群 RPC 与 WebSocket 协议手册 / Protocol Reference

协议版本号 `PROTOCOL_VERSION = 2`。

### 公开与用户态 REST 接口 / Public & Authenticated REST Endpoints (`ALL_IN_ONE` & `GAME_MASTER`)

| Method | Path | Auth | 说明 / Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/api/health` | Public | 返回节点运行状态 `{ ok, runtime: 'golang' \| 'worker', serverMode }` |
| `POST` | `/api/register` (`/api/auth/register`) | Public | 注册账号（初始 `1000 RP`、`300 币`，赠送 `char_m1`, `char_f1`, `outfit_m1_1`, `outfit_f1_1`） |
| `POST` | `/api/login` (`/api/auth/login`) | Public | 用户名密码登录，返回 `{ token, user }` |
| `GET` | `/api/catalog` (`/api/shop`) | Public | 获取全部 8 名角色与 40 套服装目录 |
| `GET` | `/api/region` | Public | 返回客户端最近赛区代码与全部赛区列表 |
| `GET` | `/api/leaderboard?scope=global\|region&region=AS-SE` | Optional | 查询全球 Top 50 或地区排行榜及个人排名 |
| `GET` | `/api/me` (`/api/profile`) | Bearer | 获取当前用户资料、金币、段位分、穿戴与背包 |
| `POST` | `/api/lang` | Bearer | 更新语言偏好 `{ lang: 'zh' \| 'en' }` |
| `POST` | `/api/shop/buy` | Bearer | 购买角色或服装 `{ itemId }` |
| `POST` | `/api/shop/equip` (`/api/equip`) | Bearer | 穿戴已解锁角色与服装 `{ charId, outfitId }` |
| `GET` | `/api/matches?limit=15` | Bearer | 查询近期完赛战绩明细 |
| `POST` | `/api/solo` | Bearer | 分配 1v3 AI 房间 `{ gameMode, aiDifficulty }`，返回 `{ roomId, ticket, unitUrl?, wsUrl? }` |
| `POST` | `/api/room` | Bearer | 创建 6 位房间码私人房，向存活 `GAME_UNIT` 分配房间并返回房主 `{ roomId, code, ticket, unitUrl?, wsUrl? }` |
| `POST` | `/api/room/join` | Bearer | 按 6 位房间码定位所在 `GAME_UNIT` 并拉取访客入房 `{ roomId, code, ticket, unitUrl?, wsUrl? }` |
| `GET` | `/api/friends` | Bearer | 获取好友列表、待处理申请及活跃房间邀请 |
| `POST` | `/api/friends/request` · `/respond` · `/remove` | Bearer | 发送好友申请、同意/拒绝申请、删除好友 |
| `POST` | `/api/friends/invite` · `/invite/dismiss` | Bearer | 发送房间开黑邀请、忽略邀请 |

### 内部集群控制面 RPC / Internal Cluster Endpoints (`X-Cluster-Secret` Required)

| Method | Path | Hosted On | 说明 / Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/internal/health` | `GAME_UNIT` | 存活与负载探测，返回 `{ ok, runtime, mode: 'GAME_UNIT', publicUrl, wsBaseUrl, activeRooms, activePlayers }` |
| `POST` | `/internal/rooms/allocate` | `GAME_UNIT` | 由 `GAME_MASTER` 调用，在 `GAME_UNIT` 内存中初始化牌桌并批量签发各座位 HMAC `tickets` |
| `POST` | `/internal/rooms/join-token` | `GAME_UNIT` | 由 `GAME_MASTER` 在玩家输入 6 位房间码加入私人房时调用，校验空位并签发该玩家专属入房 `ticket` |
| `POST` | `/internal/matches/settle` | `GAME_MASTER` | 由 `GAME_UNIT` 在对局 `ended` 时异步回调，幂等写入 `match_logs` 并结算各人类玩家金币与 RP 段位分 |

### WebSocket 实时通道 / WebSocket Channels

1. **排位匹配通道 (`ALL_IN_ONE` & `GAME_MASTER`)** — `GET /ws/match?v=2&token=<UserToken>&gameMode=<classic|devil|chaos|dice>`
   - 客户端消息：`accept` · `decline` · `pick_ai` · `cancel`
   - 服务端推送：`queued` -> `status` / `can_ai` -> `found` / `ready` -> `matched { roomId, ticket, region, unitUrl?, wsUrl? }`
2. **权威牌桌通道 (`ALL_IN_ONE` & `GAME_UNIT`)** — `GET /ws/room/:roomId?v=2&ticket=<JoinToken>`
   - 在分布式模式下，前端直接使用 `matched` 或 `/api/room*` 返回的 `wsUrl` + `ticket` **直连 `GAME_UNIT`**（无需携带 `UserToken`）。
   - 客户端消息：`start_private` / `start_now` · `rematch` · `play_cards` · `call_liar` · `pick_target` · `check_phone` · `dice_bid` · `dice_call` · `chat` · `emoji` · `ping`
   - 服务端推送：`state`（按座位严格裁剪底牌/骰子防作弊） · `chat` · `emoji` · `match_result` · `pong` · `error`

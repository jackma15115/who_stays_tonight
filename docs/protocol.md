# REST、内部集群 RPC 与 WebSocket 协议手册 / Protocol Reference

> 部分内容可能已过时，以代码为准（消息类型以 `shared/protocol.ts` 为准）。 / Parts of this may be out of date; `shared/protocol.ts` is the reference for the messages.

「下班别走」/ Who Stays Tonight 的两套后端（见 [server.md](server.md)）说同一套协议。协议版本号 `PROTOCOL_VERSION = 2`。

## 目录 / Contents

1. [公开与用户态 REST 接口 / Public & Authenticated REST Endpoints](#公开与用户态-rest-接口--public--authenticated-rest-endpoints-all_in_one--game_master)
2. [内部集群控制面 RPC / Internal Cluster Endpoints](#内部集群控制面-rpc--internal-cluster-endpoints-x-cluster-secret-required)
3. [WebSocket 实时通道 / WebSocket Channels](#websocket-实时通道--websocket-channels)

## 公开与用户态 REST 接口 / Public & Authenticated REST Endpoints (`ALL_IN_ONE` & `GAME_MASTER`)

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

## 内部集群控制面 RPC / Internal Cluster Endpoints (`X-Cluster-Secret` Required)

| Method | Path | Hosted On | 说明 / Description |
| :---: | :--- | :---: | :--- |
| `GET` | `/internal/health` | `GAME_UNIT` | 存活与负载探测，返回 `{ ok, runtime, mode: 'GAME_UNIT', publicUrl, wsBaseUrl, activeRooms, activePlayers }` |
| `POST` | `/internal/rooms/allocate` | `GAME_UNIT` | 由 `GAME_MASTER` 调用，在 `GAME_UNIT` 内存中初始化牌桌并批量签发各座位 HMAC `tickets` |
| `POST` | `/internal/rooms/join-token` | `GAME_UNIT` | 由 `GAME_MASTER` 在玩家输入 6 位房间码加入私人房时调用，校验空位并签发该玩家专属入房 `ticket` |
| `POST` | `/internal/matches/settle` | `GAME_MASTER` | 由 `GAME_UNIT` 在对局 `ended` 时异步回调，幂等写入 `match_logs` 并结算各人类玩家金币与 RP 段位分 |

## WebSocket 实时通道 / WebSocket Channels

1. **排位匹配通道 (`ALL_IN_ONE` & `GAME_MASTER`)** — `GET /ws/match?v=2&token=<UserToken>&gameMode=<classic|devil|chaos|dice|items>`
   - 客户端消息：`accept` · `decline` · `pick_ai` · `cancel` · `ping`
   - 服务端推送：`queued` -> `status` / `can_ai` -> `found` / `ready` -> `matched { roomId, ticket, region, unitUrl?, wsUrl? }`（另有 `requeued` · `error`）
2. **权威牌桌通道 (`ALL_IN_ONE` & `GAME_UNIT`)** — `GET /ws/room/:roomId?v=2&ticket=<JoinToken>`
   - 在分布式模式下，前端直接使用 `matched` 或 `/api/room*` 返回的 `wsUrl` + `ticket` **直连 `GAME_UNIT`**（无需携带 `UserToken`）。
   - 客户端消息：`start_private` / `start_now` · `ready` · `rematch` · `play_cards` · `call_liar` · `pick_target` · `check_phone` · `phone_tap` · `dice_bid` · `dice_call` · `use_item` · `drop_item` · `take_break`（道具赛） · `pose` · `chat` · `emoji` · `ping`
   - 服务端推送：`state`（按座位严格裁剪底牌/骰子防作弊） · `pose` · `act` · `mutter` · `chat` · `emoji` · `match_result` · `pong` · `error`

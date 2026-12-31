# 功能一览 / Features

> 部分内容可能已过时，以代码为准。这里是旧版 README 的功能介绍，写于画面和角色重做之前；模型、角色名和界面文件名多半已经变了。规则以游戏里的员工手册为准。 / Parts of this may be out of date; the code is the reference. This is the feature tour of the old README, written before the scene and the characters were redone. The in-game handbook is the reference for the rules.

「下班别走」/ Who Stays Tonight 的玩法和功能。怎么玩的简短说明在 [README](../README.md#怎么玩)。

前端是 three.js + React 19，音效用 Web Audio 实时合成，Vite 构建（根目录 `client/`）；后端有 Cloudflare Workers 和 Go 两套，支持三种部署模式（`ALL_IN_ONE`、`GAME_MASTER`、`GAME_UNIT`），见 [server.md](server.md)。 / Frontend: three.js + React 19 with procedural Web Audio, built by Vite; two backends (Cloudflare Workers and Go) with three deployment modes.

## 目录 / Contents

1. [核心亮点 / Key Highlights](#核心亮点--key-highlights)
2. [五种玩法 / Five Game Modes](#五种玩法--five-game-modes)
3. [1/7 办公手机排雷 / 1-in-7 Work Phone Roulette](#17-办公手机排雷--1-in-7-work-phone-roulette)
4. [3D 资产、大厅转盘、音效与漫画引导 / 3D Assets, Turntable, Audio & Manga Intro](#3d-资产大厅转盘音效与漫画引导--3d-assets-turntable-audio--manga-intro)
5. [段位排位、好友开黑与局内聊天 / Ranked RP, Leaderboards, Friends & Chat](#段位排位好友开黑与局内聊天--ranked-rp-leaderboards-friends--chat)

## 核心亮点 / Key Highlights

| 模块 / Feature | 中文说明 | English Summary |
| :--- | :--- | :--- |
| **双后端对等架构** | 同时提供 **Cloudflare Workers (DO + D1)** 与 **Golang (`go-server/`, SQLite + Goroutine Actors)** 两套协议与 HMAC 令牌互通的权威服务端，见 [server.md](server.md) | Dual wire- & HMAC-compatible backends: **Cloudflare Workers (DO + D1)** and **Golang (SQLite + Goroutine Actors)** |
| **三种分布式部署模式** | 支持 `ALL_IN_ONE`（单节点全栈）、`GAME_MASTER`（账号/数据/匹配控制面）与 `GAME_UNIT`（无数据库纯内存牌桌计算节点，支持跨语言混合组网） | Supports `ALL_IN_ONE`, `GAME_MASTER` (auth/DB/matchmaking control plane), and stateless DB-free `GAME_UNIT` nodes |
| **双语切换** | 完整 `中文 / English` 双语 UI、卡牌、漫画分镜与 7 个办公 App 消息库 | `zh` / `en` UI, card, comic, and 7-app message strings |
| **五种玩法** | `经典牌局` · `单张急件` · `短局乱斗` · `吹牛骰子` · `道具赛`（AI 有 4 档水平：实习生、老员工、老油条、老狐狸） | `Classic Bluff`, `Trap Card`, `Quick Brawl`, `Bluff Dice` and `Office Perks`, with 4 AI levels (Intern, Old-Timer, Old Hand, Old Fox) |
| **50 个原生 `.glb` 模型** | 8 名社畜角色（4 男 4 女，注册即送 1 男 1 女）+ 40 套带骨骼节点专属装扮 + 笔记本/手机道具 | 8 sculpted characters (4M/4F, 2 free starters) + 40 articulated outfits + laptop & phone props |
| **3D 展台与合成音效** | 3D 角色装扮旋转展台（Lobby & Shop Turntable）+ 零外部音频依赖的 Web Audio 程序化音效与会议室环境音 | Interactive 3D Turntable + zero-asset procedural Web Audio SFX & 1:30 AM conference room hum |
| **全球/地区排位与社交** | 6 个段位、全球 Top 50 与地区段位榜、生涯档案、好友系统、一键开房拉人、局内实时文字/快捷表情 | 6 rank tiers, Global & Regional leaderboards, Career Dossier, Friends & Room Invites, live Text/Emoji chat |

## 五种玩法 / Five Game Modes

玩法名是游戏里的叫法，括号里是代码里的 ID；牌名后面是代码里的牌型 ID。 / Mode names are the game's own; the code's ids are given beside them.

### 1) `classic` — 经典牌局 / Classic Bluff
- **中文**：20 张牌（`6×合同 PRD`、`6×账单 DDL`、`6×档案 REPORT`、`2×百搭 JOKER`，百搭可以作为任何牌），4 人每人发 5 张。每轮亮出一种「本轮真牌」，每次可牌面朝下出 `1–3` 张，都要说是本轮真牌。下家可以接着出，也可以**质疑**——撒谎被抓的人，或者错怪了老实人的质疑者，要在工作手机上点开一条未读消息。
- **English**: 20-card deck (`6 Contract`, `6 Invoice`, `6 Dossier`, `2 Wild`), 5 cards dealt per player. Each round names a true card; play `1–3` cards face-down claiming they match it, or **call it** on the previous play. Whoever lied—or falsely accused an honest coworker—must open an unread message on their work phone.

### 2) `devil` — 单张急件 / Trap Card
- **中文**：将 1 张百搭替换为陷阱牌 **`DEVIL`（急件）**。急件**必须单独打出**（不可与其他牌混出）。急件被质疑翻开时，**除出牌者外的其余所有在座同事**（包括质疑的人）全部进入 `punishQueue`，轮流查手机！
- **English**: Replaces one Wild with the trap card **`DEVIL` (Trap)**, which **must be played solo**. If it is called and turned over, the player who played it is immune while **every other surviving coworker** is queued into `punishQueue` to check their work phones in clockwise order.

### 3) `chaos` — 短局乱斗 / Quick Brawl
- **中文**：12 张快节奏牌组（`5×合同 PRD`、`5×账单 DDL`、`1×点名 MASTER`、`1×连坐 CHAOS`），每人发 3 张，**每回合只能出 1 张牌**：
  - 抓到普通假牌：**质疑成功者可自由指定**任意一名在座同事查手机！
  - 质疑到 **`MASTER`（点名）**：由**打出点名的玩家**反手点名一名同事查手机！
  - 质疑到 **`CHAOS`（连坐）**：**全场所有存活玩家**依次查手机（若最后 2 名存活者在同一轮连坐队列中双双中招，则打出连坐的人按确定性规则胜出）！
- **English**: Fast 12-card deck (`5 Contract`, `5 Invoice`, `1 Pick`, `1 All-In`), 3 cards per player, **strictly 1 card per turn**:
  - Catching a normal bluff lets the **accuser pick** which coworker checks their phone.
  - Challenging **`MASTER` (Pick)** lets the **player who played it pick** any surviving coworker to pay.
  - Challenging **`CHAOS` (All-In)** forces **every surviving player** to check their phone (with a deterministic tie-breaker crowning the player of the card if the final 2 survivors both hit the overtime notice in the same queue).

### 4) `dice` — 吹牛骰子 / Bluff Dice
- **中文**：每人 5 颗骰子，`1` 点为万能点数（除非叫的就是 `1` 点）。轮流叫点，每次要叫得更大（颗数更多，或颗数一样、点数更大），或者**开盅**质疑，或者喊**正好**（全桌实际颗数正好等于叫的颗数时，其余所有人受罚，不然喊的人受罚）。每次受罚喝一罐功能饮料，**喝到第 2 罐的人出局，留下加班**。
- **English**: 5 dice per player with **`1`s wild** (unless bidding on `1`s). Players monotonically raise `(quantity, face)`, **call**, or say **spot on** (if `actualCount === bid.quantity`, *every other surviving coworker* drinks; otherwise the caller drinks). A **second can** eliminates the player into overtime.

### 5) `items` — 道具赛 / Office Perks
- **中文**：规则和经典牌局一样，只是多了道具。第 1、4、7……轮开始时每人拿到一个随机道具，每人最多拿 2 个，每轮最多用 1 个，每个道具能用的时机不一样。这个玩法不加也不扣积分。10 个道具和全部细则见 [redesign/item-mode-rules.md](redesign/item-mode-rules.md)。
- **English**: Classic Bluff with items. Everyone gets a random item as rounds 1, 4, 7, … begin; at most two in hand and one used per round, each at its own moment. This mode does not change ranking points. The ten items and every rule are in `docs/redesign/item-mode-rules.md`.

## 1/7 办公手机排雷 / 1-in-7 Work Phone Roulette

在纸牌模式中，每位玩家开局的手机里，**7 个办公软件**中随机藏有 **1 条加班通知**（其余 6 条是茶水间咖啡、拼单奶茶、消防演习这类普通消息）：

- **7 Work Apps**（游戏里的戏仿名 / the game's parody names）: `Snack` · `Tears` · `Goggle Chat` · `飞鼠 (Lurk)` · `Gmeh 邮箱` · `WhatsNap` · `危信 (WeCheat)`
- **递增压迫感 / Escalating Odds**: 已点开过的 App 在整局内保持已读状态，没中招的概率从 `6/7` -> `5/6` -> `4/5` ... 一路逼近 `0%`（最多第 7 次必中，不会卡死）。
- **加班淘汰演出 / Overtime Elimination**: 一旦点中加班通知，角色头顶红色警报灯闪烁、电火花飞溅，当场合上手机、**扛起发光的笔记本电脑（`laptop.glb`）进入通宵加班状态**！

## 3D 资产、大厅转盘、音效与漫画引导 / 3D Assets, Turntable, Audio & Manga Intro

- **50 Native `.glb` Binary Models (`client/public/models/`)**:
  - `models/chars/{m1..m4,f1..f4}_base.glb` — 8 名写实比例社畜头部与发型基底模型（`陆小卷 / Leo Crunch`、`林早八 / Mia Dawn`、`陈大饼 / Victor Vision`、`张秃然 / Kevin Root`、`顾摸鱼 / Owen Slack`、`苏甲甲 / Claire Client`、`周复盘 / Grace Retro`、`许实习 / Chloe Intern`）。
  - `models/outfits/{m1..m4,f1..f4}_{1..5}.glb` — 每名角色 5 套共 40 套专属职场装扮（T1 普通 -> T2 稀有 -> T3 史诗 -> T4 传说），均内置内嵌 PNG 贴图及 `HeadMount`、`LeftArm`、`RightArm` 骨骼挂点。
  - `models/props/laptop.glb` & `models/props/phone.glb` — 3D 发光办公笔记本与智能手机道具。
- **3D Avatar Turntable (`AvatarPreview3D.tsx` + `ShopModal.tsx`)**:
  - 大厅与角色装扮商店实时渲染 360° 3D 旋转展示台，支持触屏/鼠标拖拽环顾与惯性阻尼旋转。
- **Procedural Web Audio SFX (`client/src/audio/SoundEngine.ts`)**:
  - 纯 Web Audio API 实时合成会议室底噪、甩牌破风、拍桌质疑、摇骰碰撞、心跳倒计时与警报轰鸣。
- **4-Panel SVG Manga Intro (`client/src/components/ComicIntroModal.tsx`)**:
  - 内置双语矢量四格漫画与各模式速查手册。

第三方素材的来源和授权见 [redesign/asset-credits.md](redesign/asset-credits.md)。 / Third-party assets and their licences are listed in `docs/redesign/asset-credits.md`.

## 段位排位、好友开黑与局内聊天 / Ranked RP, Leaderboards, Friends & Chat

| 图标 | 职级代号 | 段位 ID | 最低段位分 (`minRp`) | 中文称号 | English Title |
| :---: | :---: | :--- | :---: | :--- | :--- |
| 🥉 | `P1` | `intern` | `0` | 青铜实习生 | Bronze Intern |
| 🥈 | `P2` | `junior` | `1100` | 白银专员 | Silver Associate |
| 🥇 | `P3` | `senior` | `1300` | 黄金主管 | Gold Supervisor |
| 💎 | `M1` | `manager` | `1550` | 铂金经理 | Platinum Manager |
| 🔥 | `M2` | `director` | `1850` | 钻石总监 | Diamond Director |
| 👑 | `CTO` | `god` | `2200` | 下班之神 | Clock-Out God |

- **积分与加班费结算**: 新用户初始 `1000` 积分（RP）+ `300` 加班费（默认赠送 `char_m1`、`char_f1` 及两套初始装扮）。多人联机胜场 `+32 RP / +200`（参与 `+40 / -20 RP`）；单机人机按 AI 难度奖励 `+5..+22 RP` 与 `+60..+180`。道具赛不计积分。
- **全球总榜、地区榜与生涯档案 (`LeaderboardModal.tsx` & `CareerModal.tsx`)**: 支持查看全球 Top 50、各赛区排行榜及个人 6 级晋升路线图、胜率/排雷生还率 KPI 与近期对局记录。
- **好友与房间邀请 (`FriendsModal.tsx`)**: 按用户名搜索添加好友、审批好友申请、一键「开房并拉人」或拉入当前 6 位房间码私人房。
- **局内文字与快捷表情聊天 (`GameTableHUD.tsx`)**: 支持 120 字实时文字聊天与 8 款职场快捷表情（`😅 🤡 💀 🔥 👀 💻 ☕ 🙏`），角色头顶弹出实时浮动气泡。

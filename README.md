# 下班别走 · Who Stays Tonight

半夜的办公室里，四个人围着一张玻璃桌，只有一个人能下班。谁能走，打一局牌来定：出牌时可以撒谎，被人抓到就要在手机上点开一条未读消息，点到加班通知的人留下加班。

A 4-player bluffing card game in the browser: four coworkers at a glass table at midnight, and only one of them gets to go home.

![对局截图](docs/images/screenshot.webp)

## 在线玩

打开 https://office-cards.pages.dev 就能玩，电脑和手机的浏览器都可以。

## 怎么玩

每人发 5 张牌。每轮会亮出一种牌作为本轮真牌，比如合同。轮到你时，牌面朝下出 1 到 3 张，出的牌都要说是本轮真牌。可以出假牌，别人是否质疑就看你表演。百搭可以作为任何牌。

下家如果不信，可以质疑，刚出的牌就会翻开。只要有一张是假牌，出牌的人就受罚。如果全是真牌，受罚的就是质疑的人。

受罚的人要点开一条未读消息。7 条未读消息里有 1 条加班通知，点到它的人出局。点过的消息会变成已读，下次更容易点到加班通知。最后留在桌上的那个人赢，可以下班。

一共有五种玩法：

- 经典牌局：上面说的基本规则。
- 单张急件：牌里混进了一张急件。急件被翻开时，除了出急件的人，其他人都要受罚。
- 短局乱斗：每人只有 3 张牌，每次出 1 张。质疑时翻出假牌，由质疑的人指定谁受罚。
- 吹牛骰子：不用牌，改用骰子。大家轮流叫全桌某个点数一共有几颗，每次要叫得更大。输两次就出局。
- 道具赛：规则和经典牌局一样，只是多了道具，每个道具能用的时机不一样。这个玩法不计积分。

可以和真人匹配，人不够时由 AI 补位；也可以只和 AI 打，或者开个房间叫好友来。AI 有四档水平：实习生、老员工、老油条、老狐狸。

每种玩法的完整规则和按键，都在游戏里的员工手册里。

## 本地运行

需要 Node.js 20.18 以上。后端用 Go 服务端的话，还需要 Go 1.22 以上。

```bash
npm install

# 后端二选一，都开在 8787 端口
cd go-server && go run ./cmd/overtime-server       # Go 服务端
npm run db:migrate:local && npm run dev:api        # 或者 Cloudflare Worker（本地 wrangler）

# 另开一个终端，启动前端
npm run dev:web
```

然后在浏览器打开 http://localhost:5173 。前端开发服务器会把 `/api` 和 `/ws` 转发到 8787 端口的后端。

## 自己部署

每次推送到 main，只要改动不全是文档，GitHub Actions 就会自动打 tag 并发布一个 Release。里面有各平台的 Go 服务端二进制、网页部署包（zip），以及一个已经装好游戏的 GHCR 镜像。

用镜像，一条命令就能跑起来：

```bash
docker run -d -p 8787:8787 -v wst-data:/data -e GAME_SECRET=换成你自己的长随机串 ghcr.io/jackma15115/who_stays_tonight:latest
```

然后打开 http://localhost:8787 。正式部署一定要把 `GAME_SECRET` 设成自己的私密长随机串，默认值只供开发，谁拿到它都能伪造登录。

二进制加网页包的用法、Cloudflare 部署和版本规则，见 [docs/deploy.md](docs/deploy.md)。

## 文档

- [docs/features.md](docs/features.md)：玩法和功能的详细介绍（旧版说明，部分已过时）
- [docs/server.md](docs/server.md)：两套后端、三种部署模式、集群拓扑和启动方式
- [docs/deploy.md](docs/deploy.md)：Cloudflare 线上部署、自动发布、用镜像或二进制自己部署
- [docs/testing.md](docs/testing.md)：检查脚本和端到端测试
- [docs/protocol.md](docs/protocol.md)：REST、集群内部接口和 WebSocket 协议
- [docs/redesign/item-mode-rules.md](docs/redesign/item-mode-rules.md)：道具赛的 10 个道具和细则

## 素材与致谢

角色和服装用的是 MakeHuman 官方及社区的 CC0 素材，房间里的少量模型和贴图来自 Poly Haven（CC0），其余大多由仓库里的脚本自己生成。字体是 Noto Sans SC、JetBrains Mono 和 LXGW Marker Gothic，都采用 SIL Open Font License 1.1。

AI 角色的语音由游戏台词经语音合成生成，其他声音都在浏览器里实时合成。四套 cosplay 装扮参照了社区创作的角色设计，按原作者的条款只能非商用。

逐项的来源、作者和授权见 [docs/redesign/asset-credits.md](docs/redesign/asset-credits.md)。

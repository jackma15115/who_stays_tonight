# 部署

## Docker

```bash
docker run -d --name who-stays-tonight -p 8787:8787 -v wst-data:/data \
  -e GAME_SECRET=<随机长字符串> \
  ghcr.io/jackma15115/who_stays_tonight:latest
```

访问 `http://<host>:8787`。镜像同时提供网页和 API，数据保存在 `/data`。

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `GAME_SECRET` | 开发用默认值 | 登录令牌的签名密钥。生产环境必须设置，设定后不要更换 |
| `PORT` | `8787` | 监听端口 |
| `DB_PATH` | `/data/overtime.db` | SQLite 数据库路径 |
| `ALLOWED_ORIGINS` | `*` | 允许的跨域来源，逗号分隔 |

## 二进制

从 Releases 下载对应平台的 `who-stays-tonight-server-*`，以及同版本的 `who-stays-tonight-web-*.zip`：

```bash
tar -xzf who-stays-tonight-server-<版本>-linux-amd64.tar.gz
unzip who-stays-tonight-web-<版本>.zip -d web
./overtime-server --static-dir ./web --secret <随机长字符串>
```

命令行参数与上表的环境变量对应，`./overtime-server -h` 查看全部。也可以用 nginx 等托管 `web/`，把 `/api` 和 `/ws`（WebSocket）反向代理到服务端。

## Cloudflare

前端部署在 Pages，后端是 Worker 加 D1。凭据写在 `.env`，格式见 `.env.example`。

首次部署：

```bash
npx wrangler d1 create office-cards-db        # 将输出的 database_id 写入 wrangler.toml
npx wrangler secret put GAME_SECRET
npx wrangler pages project create office-cards --production-branch main
```

之后运行 `npm run deploy`，依次执行数据库迁移、部署 Worker、部署 Pages。使用自己的账号时，需要修改 `wrangler.toml` 中的资源名和 `client/.env.live` 中的 API 地址。

集群部署见 [server.md](server.md)。

## 发布

推送到 `main` 会自动发布新版本，patch 位加 1；只改动文档时不发布。每个版本包含各平台的服务端、网页包和 GHCR 镜像，镜像标签为 `X.Y.Z`、`X.Y` 和 `latest`。

要升 minor 或 major 版本，在 Actions → Release → Run workflow 中手动运行。

# 部署与发布 / Deployment & Releases

「下班别走」/ Who Stays Tonight 的线上部署、自动发布和自己架服务器的方法。两套后端和集群模式见 [server.md](server.md)。

## 目录 / Contents

1. [Cloudflare 生产部署 / Cloudflare Production Deployment](#cloudflare-生产部署--cloudflare-production-deployment)
2. [自动发布：二进制、镜像与网页包 / Automatic Releases](#自动发布二进制镜像与网页包--automatic-releases)
3. [自己部署 / Self-hosting](#自己部署--self-hosting)

## Cloudflare 生产部署 / Cloudflare Production Deployment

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

## 自动发布：二进制、镜像与网页包 / Automatic Releases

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

## 自己部署 / Self-hosting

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

Go 服务端的全部参数（端口、数据库、集群模式等）运行 `overtime-server -h` 查看，集群部署见 [server.md](server.md)。 / Run `overtime-server -h` for every flag; see server.md for clusters.

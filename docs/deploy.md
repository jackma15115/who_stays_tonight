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
| `PUBLIC_URL` | 空 | 服务端的对外地址，用于生成对局的 WebSocket 地址。为空时按请求的 `Host` 和 `X-Forwarded-Proto` 推算 |
| `STATIC_DIR` | `/app/web` | 网页文件目录。设为空则只提供 API |

## 二进制

从 Releases 下载对应平台的 `who-stays-tonight-server-*`，以及同版本的 `who-stays-tonight-web-*.zip`：

```bash
tar -xzf who-stays-tonight-server-<版本>-linux-amd64.tar.gz
unzip who-stays-tonight-web-<版本>.zip -d web
./overtime-server --static-dir ./web --secret <随机长字符串>
```

命令行参数与上表的环境变量对应，`./overtime-server -h` 查看全部。网页也可以交给 nginx 等单独托管，见下一节。

## 前后端分离部署

网页包是纯静态文件，可以和服务端分开部署。以下以 nginx 为例，其他 Web 服务器或静态托管同理。网页包要放在域名根路径下，并与服务端保持同一版本。

### 同一域名

网页和 API 共用 `https://game.example.com`。nginx 托管网页，把 `/api/` 和 `/ws/` 转发给服务端，服务端可以在另一台机器或容器里。网页包无需修改。

1. 启动服务端（下文假设地址为 `10.0.0.2:8787`）：

   ```bash
   ./overtime-server --port 8787 --secret <随机长字符串>
   ```

   或使用镜像：

   ```bash
   docker run -d --name who-stays-tonight -p 8787:8787 -v wst-data:/data \
     -e GAME_SECRET=<随机长字符串> \
     -e STATIC_DIR= \
     ghcr.io/jackma15115/who_stays_tonight:latest
   ```

   `STATIC_DIR=` 关闭镜像自带的网页，只提供 API；不关闭也不影响使用。服务端和 nginx 在同一台机器时，可改为 `-p 127.0.0.1:8787:8787` 不对外开放端口，下面 `upstream` 中的地址相应改为 `127.0.0.1:8787`。

2. 解压网页包：

   ```bash
   unzip who-stays-tonight-web-<版本>.zip -d /srv/who-stays-tonight/web
   ```

3. 新建 `/etc/nginx/snippets/who-stays-tonight-proxy.conf`，写入 API 和 WebSocket 的转发配置。下一节的不同域名部署也使用这个文件。

   ```nginx
   # API：短请求，请求体不超过 64 KB
   location /api/ {
       proxy_pass http://wst_backend;
       proxy_http_version 1.1;
       proxy_set_header Connection        "";
       proxy_set_header Host              $host;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;

       proxy_connect_timeout 5s;
       proxy_send_timeout    60s;
       proxy_read_timeout    60s;

       proxy_buffering         on;
       proxy_buffer_size       16k;
       proxy_buffers           8 16k;
       proxy_busy_buffers_size 32k;
       client_max_body_size    64k;
   }

   # WebSocket：匹配和对局
   location /ws/ {
       proxy_pass http://wst_backend;
       proxy_http_version 1.1;
       proxy_set_header Upgrade           $http_upgrade;
       proxy_set_header Connection        $connection_upgrade;
       proxy_set_header Host              $host;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;

       proxy_connect_timeout 5s;
       proxy_send_timeout    3600s;
       proxy_read_timeout    3600s;
   }
   ```

4. 新建 `/etc/nginx/conf.d/who-stays-tonight.conf`：

   ```nginx
   # map 和 upstream 在整个 nginx 配置中只定义一次
   map $http_upgrade $connection_upgrade {
       default upgrade;
       ''      close;
   }

   upstream wst_backend {
       server 10.0.0.2:8787;
       keepalive 32;
   }

   server {
       listen 80;
       server_name game.example.com;
       return 301 https://$host$request_uri;
   }

   server {
       listen 443 ssl;
       http2 on;                  # nginx 1.25.1 以前的版本删去此行，改为 listen 443 ssl http2;
       server_name game.example.com;

       ssl_certificate     /etc/nginx/ssl/game.example.com/fullchain.pem;
       ssl_certificate_key /etc/nginx/ssl/game.example.com/privkey.pem;

       root  /srv/who-stays-tonight/web;
       index index.html;

       gzip on;
       gzip_min_length 1024;
       gzip_types text/css text/javascript application/javascript application/json image/svg+xml;

       # 入口页、config.js、模型和语音每次按 ETag 校验，未改动时返回 304
       location / {
           try_files $uri $uri/ /index.html;
           add_header Cache-Control "no-cache";
       }

       # 构建生成的文件名带哈希，可以长期缓存
       location /assets/ {
           add_header Cache-Control "public, max-age=31536000, immutable";
       }

       include snippets/who-stays-tonight-proxy.conf;
   }
   ```

5. 检查并重载：

   ```bash
   nginx -t && nginx -s reload
   ```

转发参数的作用：

| 参数 | 作用 |
| :--- | :--- |
| `keepalive 32` | nginx 和服务端之间复用连接，API 请求不必每次新建 TCP 连接。需要同时设置 `proxy_http_version 1.1` 和空的 `Connection` 请求头 |
| `proxy_connect_timeout 5s` | 服务端不可用时 5 秒内返回 502，不让页面一直等待 |
| API 的 `proxy_read_timeout` / `proxy_send_timeout 60s` | API 都是短请求，60 秒足够；超时返回 504 |
| `proxy_buffer_size` / `proxy_buffers` / `proxy_busy_buffers_size` | 每个请求最多在内存中缓冲 128 KB 响应，排行榜等较大的响应不会写入磁盘临时文件 |
| `client_max_body_size 64k` | 与服务端的请求体上限一致，超出的请求由 nginx 直接拒绝 |
| WebSocket 的 `proxy_read_timeout` / `proxy_send_timeout 3600s` | 服务端每 30 秒发一次心跳，75 秒收不到回应才断开连接，所以超时必须大于 30 秒。设为 3600 秒后，断线只由服务端的心跳判定 |
| WebSocket 不设缓冲参数 | 连接升级后 nginx 直接转发数据，不经过 `proxy_buffers` |

在线人数较多时，还要调大 `nginx.conf` 中的连接数上限。每条 WebSocket 在 nginx 上占用 2 个连接，浏览器一侧和服务端一侧各 1 个：

```nginx
worker_rlimit_nofile 8192;

events {
    worker_connections 4096;
}
```

服务端根据请求的 `Host`（或 `X-Forwarded-Host`）和 `X-Forwarded-Proto` 生成对局的 WebSocket 地址，所以这两个请求头必须转发。代理无法转发时，给服务端设置 `PUBLIC_URL=https://game.example.com`。

如果限制了 `ALLOWED_ORIGINS`，要把 `https://game.example.com` 写进去：浏览器建立 WebSocket 时总会带上来源，同域名也会校验。

### 不同域名

网页在 `https://game.example.com`，可以用 nginx、对象存储加 CDN、Pages 等任意静态托管；API 在 `https://api.example.com`。

1. 解压网页包，编辑根目录下的 `config.js`，填入 API 地址：

   ```js
   window.GAME_CONFIG = {
     apiBase: 'https://api.example.com',
   };
   ```

   只写协议和域名（有端口时带端口），不带路径。页面的请求和 WebSocket 都会发往这个地址，`https://` 对应 `wss://`。留空时请求网页所在的域名。

2. 上传到静态托管：
   - 放在域名根路径，默认首页为 `index.html`；
   - `index.html` 和 `config.js` 不缓存或只短时间缓存，否则修改后浏览器和 CDN 仍使用旧文件；
   - 用 nginx 托管时，沿用上一节第 4 步的配置，删去 `upstream` 和 `include` 两处即可。

3. 启动服务端，允许网页所在的来源：

   ```bash
   docker run -d --name who-stays-tonight -p 127.0.0.1:8787:8787 -v wst-data:/data \
     -e GAME_SECRET=<随机长字符串> \
     -e STATIC_DIR= \
     -e ALLOWED_ORIGINS=https://game.example.com \
     -e PUBLIC_URL=https://api.example.com \
     ghcr.io/jackma15115/who_stays_tonight:latest
   ```

   使用二进制时：

   ```bash
   ./overtime-server --secret <随机长字符串> \
     --allowed-origins https://game.example.com \
     --public-url https://api.example.com
   ```

   `ALLOWED_ORIGINS` 同时用于 HTTP 跨域和 WebSocket 来源校验，按完整来源（协议、域名、端口）精确匹配，多个用逗号分隔，不带路径和末尾斜杠。`PUBLIC_URL` 写 API 的对外地址，设置后不再依赖代理转发的请求头。

4. 按上一节第 3 步创建 `snippets/who-stays-tonight-proxy.conf`，再为 API 域名新建配置（`map` 和 `upstream` 已定义过则省略）：

   ```nginx
   map $http_upgrade $connection_upgrade {
       default upgrade;
       ''      close;
   }

   upstream wst_backend {
       server 127.0.0.1:8787;
       keepalive 32;
   }

   server {
       listen 443 ssl;
       http2 on;
       server_name api.example.com;

       ssl_certificate     /etc/nginx/ssl/api.example.com/fullchain.pem;
       ssl_certificate_key /etc/nginx/ssl/api.example.com/privkey.pem;

       include snippets/who-stays-tonight-proxy.conf;
   }
   ```

   跨域响应头由服务端返回，nginx 不要再添加 `Access-Control-*`，否则响应头重复，浏览器同样会拒绝。

两个域名都要启用 HTTPS：https 页面不能请求 http 地址，也不能连接 `ws://`。

登录令牌通过 `Authorization` 请求头和 WebSocket 地址参数传递，不使用 Cookie，跨域不需要额外的 Cookie 设置。

### 检查

```bash
curl https://api.example.com/api/health     # 同一域名时为 https://game.example.com/api/health
```

返回 `{"ok":true,...}` 说明 API 可以访问。不同域名时，再检查跨域响应头：

```bash
curl -si -X OPTIONS https://api.example.com/api/solo \
  -H "Origin: https://game.example.com" \
  -H "Access-Control-Request-Method: POST" | grep -i access-control-allow-origin
```

应输出 `Access-Control-Allow-Origin: https://game.example.com`。

最后在浏览器中打开网页，打开开发者工具的 Network 面板，开一局 AI 对局：`/ws/room/...` 的状态应为 `101`，地址是 `wss://` 加 API 所在的域名；Console 中不应有 CORS 或 Mixed Content 报错。

### 常见问题

| 现象 | 原因 | 处理 |
| :--- | :--- | :--- |
| WebSocket 连接失败，返回 400 或 426 | 代理没有转发 `Upgrade` 和 `Connection` 请求头 | 按上面的配置加上 `proxy_http_version 1.1` 和这两个请求头 |
| WebSocket 返回 403 | 网页的来源不在 `ALLOWED_ORIGINS` 中 | 把网页的来源加入 `ALLOWED_ORIGINS` |
| Console 报 CORS 错误 | 网页的来源不在 `ALLOWED_ORIGINS` 中；或 API 返回了 502 等错误页，错误页不带跨域响应头 | 检查 `ALLOWED_ORIGINS` 的写法；用 `curl` 确认 API 正常 |
| Console 报 Mixed Content | https 页面请求了 http 地址或 `ws://` | API 启用 HTTPS，`apiBase` 写 `https://` 地址 |
| 返回 502 | 服务端没有启动，或 `upstream` 中的地址、端口不对 | 在 nginx 所在机器上 `curl http://<服务端地址>/api/health` 确认能访问 |
| API 返回 504 | 服务端处理超时，或 nginx 与服务端之间网络不通 | 查看服务端日志；确认防火墙放行服务端端口 |
| 进入对局后，每隔固定时间断线 | 代理的读超时或空闲超时太短 | nginx 设置 `proxy_read_timeout 3600s`；负载均衡或 CDN 的 WebSocket 空闲超时调到 60 秒以上 |
| `/ws/room/...` 连向内网地址，或在 https 页面上用了 `ws://` | 代理没有转发 `Host` 和 `X-Forwarded-Proto`，服务端按自己收到的地址生成房间地址 | 转发这两个请求头，或设置 `PUBLIC_URL` |
| 请求发到了网页所在的域名，返回 404 或网页内容 | `config.js` 没有修改，或仍是缓存的旧文件 | 直接打开 `/config.js` 检查内容，并取消它的缓存 |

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

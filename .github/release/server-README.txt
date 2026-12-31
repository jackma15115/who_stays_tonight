下班别走 / Who Stays Tonight - game server (overtime-server)

运行 / Run
  1. 下载同一版本的网页包 who-stays-tonight-web-<版本>.zip，解压到一个文件夹，比如 ./web
     Download the web bundle of the same version, who-stays-tonight-web-<version>.zip, and unzip it, e.g. into ./web
  2. 启动 / Start (Linux, macOS; on Windows run overtime-server.exe with the same flags):
       ./overtime-server --static-dir ./web --db ./overtime.db --secret <your-private-secret>
  3. 打开 / Open http://localhost:8787

说明 / Notes
  - 生产环境一定要用 --secret 或 GAME_SECRET 设一个自己的长随机串，默认值只是开发用的。
    Always set --secret (or GAME_SECRET) to a long private value in production; the default is a dev secret.
  - 每个参数也能用环境变量设：PORT、DB_PATH、GAME_SECRET、STATIC_DIR、SERVER_MODE 等。
    Every flag has an environment variable too: PORT, DB_PATH, GAME_SECRET, STATIC_DIR, SERVER_MODE, ...
  - ./overtime-server -help 列出全部参数；-version 显示版本。
    ./overtime-server -help lists all flags; -version prints the version.
  - macOS 第一次运行如果被拦，执行 xattr -d com.apple.quarantine overtime-server
    If macOS blocks the first run: xattr -d com.apple.quarantine overtime-server

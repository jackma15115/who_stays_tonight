# 自动化质检与全链路 E2E 套件 / Automated QA & Multi-Topology E2E Suites

> 部分内容可能已过时，以代码为准。 / Parts of this may be out of date; the code is the reference.

「下班别走」/ Who Stays Tonight 的检查脚本都在 `scripts/` 下。什么时候该跑哪一个，见 [redesign/dev-principles.md](redesign/dev-principles.md)：只改客户端时不跑重的测试，改到服务端规则或 AI 时只跑相关的那一个。

```bash
# 1) 校验 .glb 模型头/贴图/骨骼节点 + SQLite 迁移种子 + 中英 i18n 对齐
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

自动发布前，GitHub Actions 只跑 `go test ./...` 和 `npm run typecheck`，见 [deploy.md](deploy.md#自动发布二进制镜像与网页包--automatic-releases)。 / Before a release, GitHub Actions runs only `go test ./...` and `npm run typecheck`.

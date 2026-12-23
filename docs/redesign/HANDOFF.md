# 前端改造 · 状态存档（2026-12-22）

用途：换会话或隔几天再做时，从这里接着做。先读本文件，再读 `docs/redesign/plan-v4.md`（总计划）和记忆目录里的各条约定。各条线自己写的细节在 `docs/redesign/handoff/<线名>.md`。

- 分支 `frontend-overhaul`：提交 `f43c8eb`（12 月 22 日晚，整个改造）、`738a224`（12 月 23 日，标准化部署 + D1、英文牌面、缩短对局）、`efc78c9`（登录弹窗、罐子闪烁）、`bbf8cbb`（文案优化一轮、电脑不自动全屏），都没推送。线上（office-cards）是 `bbf8cbb` 那一版（12 月 23 日部署；健康检查正常，线上首页的 index 文件和本地 `dist/live` 一致，新文案在线上代码里查得到）。之后的改动照常在工作区，用户要时再提交。
- 12 月 21 日用户先让停工存档，**当天又说"继续任务吧。继续持续打磨"，已复工**。新派了三条线（新的子代理，靠交接说明接手）：脸和装扮支持、头发、对局接入的其余模式；装扮这条线排在下一个空位。
- 本文件 12 月 21 日整份重写过，旧的分轮记录已删（细节在各线的交接说明里）。

## 总原则（用户已定，详见记忆文件）
- 场景核心：**暗黑压抑**，不是温馨喜庆（"别像过年打麻将"）。现代大厂、商务风，不要中式和八九十年代风。透明玻璃桌。亮度用户选了 **B 档**（已烘焙），不要擅自再调暗。
- 原皮：朴素、偏冷、疲惫但好看。**可爱和纸醉金迷只属于装扮。**
- 脸的标准：Sims 4 社区捏脸（大眼、小鼻、厚唇、收窄的下半张脸、发片头发）。必须对着参考图并排判断。试点用户已看过并同意铺开。
- 装扮三条线：原始人、名流、整活 cos。不裸露。女角色名流和整活都配丝袜高跟；**不要长裙**；整活 cos 照社区原图，裙摆改到膝上；尾巴要。托尼蓝西装定名「猛男发布会」，强哥是 Out-RAM-an。配对：小唐 DeepSeek、王姐 GPT、薇薇安 Gemini、可可 Claude。
- 界面：操作提示必须是游戏内的设计元素，不能是开发文字。风格冷、克制。
- 全屏（12 月 23 日用户定）：电脑上不自动全屏，只能在设置里手动开（或 F11）；手机、平板点按钮时仍自动全屏并锁横屏。`App.tsx` 里点击监听只在 `(hover: none) and (pointer: coarse)` 时生效。
- 文案（12 月 23 日用户说生硬、AI 味、翻译腔）：统一标准见 `docs/redesign/copy-style.md`，各块的改前改后表在 `docs/redesign/copy/`。
- 只在本机构建和测试，不上 instabox；硬依赖请用户装；浏览器测试用 Playwright。
- 工作方式：子代理并行做，我验收，不够的直接打回。同时最多三条线（额度原因），用户可以要求更多。
- **开发原则（12 月 22 日用户定）：一个子代理只做一件事，约 30 分钟交回；检查跟改动成比例，不跑真实节奏整局、不重复跑重测试。细则见 `docs/redesign/dev-principles.md`，派活时附上。**

## 一眼看懂

| 线 | 状态 | 还不够的 |
|---|---|---|
| 场景 | 完成，已验收，收工 | 帧时间要在机器空闲时再测一次；身后偏暗 |
| 操作栏 | 完成，已验收，收工 | 没在真手机上试过 |
| 手和腿脚 | 完成，已验收，收工 | 无 |
| AI 行为和测试 | 完成，已验收，收工 | 三个端到端测试我没亲自复跑 |
| 接入真实对局 | 五个玩法都能从发牌打到结算；对局界面全部重做；H 到 K 轮（12 月 22 日）已验收，手机有可切换的 2D 平铺手牌 | 平铺手牌没上过真手机；电脑上开平铺时聊天面板盖住左边几张牌 |
| 脸 | 12 月 22 日第二次重做，八个人和 24 套装扮都已换上新脸，已验收 | 用户还没看过新脸 |
| 头发 | 八个默认发型和四个 cos 发型都做完，已验收 | 头发在两个手势里会穿过手臂一瞬间 |
| 装扮 | 24 套全部正式；八个人平时的衣服也改完；小修（帽子、眼镜、手套、袖子、袖口、老周领口、托尼袖口）都已验收 | 小唐右手虎口、阿杰拍桌时袖子仍略超检查上限（桌边看不出） |
| 装扮支持（构建流程） | 做完，已验收 | 没有 |
| 整体界面 | 全部验收，已是默认 | 没有 |
| 道具赛 | 规则、AI、界面、菜单入口、十个道具的动作全部验收；怪果时头发碰牌已修（十个道具最多 4.3 mm） | 道具的声音没人听过 |
| 声音 | 配音播放系统和全部音效已验收（只有测量，没人听过） | 用户挑声音；八个人各说各的台词、说得更多 |
| 清理 | 没开始 | 全部 |

## 各条线

### 1. 场景（完成）
- 整间办公室是现代大厂风：裸露的深色天花板加线性灯（大部分关着，一根在闪）、成排的白色升降桌、黑着灯的总经理玻璃房、霓虹标语、LED 滚动字幕、冷色加班榜、行军床、带红点的摄像头、窗外的雨。玻璃圆桌、网椅、哑光黑吊灯。
- 灯光：B 档；地面锯齿光圈已修；自己的手牌压暗（0.46 降到 0.20）；头和肩有来自窗户一侧的冷色轮廓光（`room.rim`）；桌面有向上的弱反光（`room.bounce`）。
- 12 月 21 日复工后我改的（`Room.ts`、新文件 `room/softShadow.ts`）：每个人胸口那块饱和的深蓝"围兜"没了。原因是头的影子落在衣服上，补光和轮廓光太蓝；现在补光 `0xeceaf0`、轮廓光 `0xd3def2`，都接近灰，在橙色灯光旁边看仍然偏冷，**不要再调蓝**。灯影改成按灯口大小算的软边（离得远的影子软，手指压在牌上的影子利落），代价约 0.3 毫秒（1920×1080，同负载交替测：中位 5.23 对 4.89）。对比图 `captures/wip/light/a1.jpg`（逐盏关灯）、`a3.jpg`、`b_quartet.jpg`、`b_down.jpg`；工具 `captures/wip/light/variants.mjs`、`ab.mjs`。
- 同日第二次调整：影子强度 `room.key.shadow.intensity = 0.8`（胸口和桌面反上来的光），否则脖子发亮、旁边的领口全黑，像戴了条黑领子；影子采样的抖动从整圈收到六分之一圈，灰白衣服上的颗粒基本没了。整体亮度没动。图 `captures/wip/light/c_right.jpg`、`c_left.jpg`（1.0、0.88、0.78 三档对比）、`d_a.jpg`、`d_down.jpg`（定稿）。
- 下载约 3.1 MB。图：`captures/wip/room/final2/q1_sheet.jpg`、`q2_sheet.jpg`、`portrait_sheet.jpg`、`close_sheet.jpg`。说明和重建命令：`docs/redesign/handoff/room.md`。
- 我的复测：类型检查与基线一致，穿模检查为空。帧时间我测到静止 4.1 到 4.45 毫秒、动作中 4.4 到 4.8 毫秒，但当时别的线在跑构建；做的人在安静时测的是 3.6 到 4.1 毫秒。**预算 4.5 毫秒，要在机器空闲时再测一次。**
- 小尾巴：玩家身后很暗；咖啡角大半被柱子挡住；出口标志和绿植还是绿色（很暗）。
- 文件：`client/src/stage/room/`、`pipeline/room/**`、`client/public/models/room/*`、`client/public/textures/room/*`。

### 2. 操作栏（完成）
- `client/src/stage/hud/`。样式变量 `--xb-*`（冷蓝强调色 `#5e9cff`，警示红只用于危险）是后面所有界面的基础。检查：`node captures/wip/hud/_check.mjs`（`WIRED=1`）。
- 小尾巴：拍桌图标偏抽象；没在真手机上试过。

### 3. 手和腿脚（完成）
- 第一人称握牌；玻璃桌下的坐姿和三种腿姿（分开、并腿、翘腿；阿杰和强哥翘腿时自动退回并腿）；高跟鞋脚姿；身体和衣服压在椅垫上；按手臂长度定放牌点。
- 我复跑：`node scripts/capture/stage_clip.mjs` 两组角色都退出 0，最深 1.1 毫米。
- 留给装扮的规则：高跟鞋要把鞋跟和足弓绑到 `foot_*`、鞋头绑到 `ball_*`。
- 文件：`client/src/stage/Puppet.ts`、`Performer.ts`、`Cards.ts`、`demo.ts`、`clip.ts`、`Table.ts`、`scripts/capture/*`。说明：`docs/redesign/handoff/hands-legs.md`。

### 4. AI 行为和测试（完成）
- AI 行为系统（`shared/botBehavior.ts` 等，Go 端同步）：延迟、表情、偷看、25 种小动作，按等级有侧重。
- 测试：`scripts/test_ai_difficulty.mjs` 固定种子；`scripts/test_browser_e2e.mjs`（Playwright）；`scripts/platform_support.mjs` 让脚本能在 Windows 上跑。
- 我亲自复跑过，全部通过：压力测试 400/400；后端端到端 19 组；难度测试（1,008,000 局）；浏览器测试 91 项（12 月 21 日又跑过两次，开关关闭，都通过）。集群三模式、高延迟、姿态同步这三个只有子代理的报告。
- 待清理：旧的 `scripts/test_browser_e2e.py`；`scripts/qa_visual_gate.py` 还在用 Selenium；购买流程没被测试覆盖（新账号 300 金币，最便宜的装扮 350）。

### 5. 把新场景接进真实对局（四个模式都可用；对局界面已重做）
- 用法：地址加 `?v2`（默认关，不加时和原来完全一样）。代码在 `client/src/stage/game/`（`index.ts`、`match.ts`、`apps.ts`、`phoneScreen.ts`、`game.css`），`App.tsx` 只有少量改动。说明、命令、旧角色到新角色的对应表：`docs/redesign/handoff/game-wiring.md`。
- 已做成：
  - 真实手牌；鼠标悬停抬牌、点击选牌；举牌放牌是单独操作；操作栏按真实规则亮灭。
  - 对手出牌、拍桌质疑、翻开被质疑的牌、胜负演出。
  - AI 的 25 种小动作都有演出（按 B 键的开发面板可逐个触发）。
  - **查手机在手里的手机上完成**：手机举到眼前，屏幕上是七个戏仿软件（Snack、Tears、Goggle Chat、飞鼠、Gmeh 邮箱、WhatsNap、危信，名字集中在 `game/apps.ts` 一张表里），点击、触摸或按 1 到 7 选；结果显示在手机屏幕上。
  - 中招不再全屏泛红：靠手机上的通知、灯光暗一下、身体演出和操作栏上方的一行字。
  - 结算：胜负演出先播，旧结算窗口 5 秒后出现在右下角。
  - 视角提示只在开局前 7 秒出现。
- 检查：
  - 我自己跑过第一轮的一局（6 分钟、13 轮、102 个事件、0 个页面错误，帧时间中位 3.24 毫秒；被我设的 6 分钟上限截断，没到结算）。图：`captures/wip/game/accept/`。
  - 第二轮我看了图（`captures/wip/game/pass2/`、`p5/`、`p6_touch/`、`p6_lazy/`），并亲自跑了类型检查（与基线一致）、构建、开关关闭时的浏览器测试（91 项通过）。第二轮的整局对局是做的人报告的（282 秒、14 轮、14 次查手机、0 个页面错误），我没重跑。
  - 帧时间只量了场景更新的计算部分，没量显卡渲染。
- 还不够的：
  - 手机横屏（844x390）：结算单和聊天面板各挡住一个人。1366x768 时右边的人前倾会被结算单挡住下巴。正在改。
  - 牌桌上穿装扮：正在做。
  - 英文界面下，标语、海报仍是中文；牌面 12 月 22 日晚已改成英文（用户定的）。
- **对局界面重做（12 月 21 日，已验收）**：顶部中央空出来；左上角一行字（轮次、牌或叫点、桌上张数）；倒计时在操作栏旁；人名、手牌数、未读数在头顶小牌上（轮到谁、看着谁、按住 Tab 时出现）；右上角一个按钮收着声音、全屏、离开；聊天收成一个按钮，表情是自己画的图标；结算是「加班申请单」（盖"已批准"，"本单无需本人签字"）或「下班打卡记录」（时间取自墙上的钟）。总览图 `captures/wip/game/hud/overview_*.jpg`。名字全部换成新角色。骰子揭晓改到两个后端都停 7 秒。
  - 顺带修的错：结算单把积分算了两遍（-8 显示成 984，应为 992）；旧结算窗口有同样的错，正在改。
  - 显卡进程崩溃后灯光图案和海报会丢：画布改用 `client/src/stage/canvas.ts` 的 `KEPT`，`Room.ts` 四处我已改；复测脚本 `captures/wip/integration/dec21/lost.mjs`。
  - 我复查过：类型检查维持基线、构建通过、Go 引擎测试通过。做的人报告：四个模式快速对局、后端端到端、引擎压力测试、开关关闭时的浏览器测试（91 项）都通过。
- **三个模式（12 月 21 日，已验收）**：恶魔的急件只能单独出，翻开后受罚的人依次查手机；混沌每次出一张，点名用点击、触摸、按 1 到 3，或看着谁按空格；骰子每人一个笔筒当骰盅（贴"固定资产"标签）、五颗骰子、一罐"续命"，桌中央是叫点牌，开盅后逐颗数，输的人真的喝。图：`captures/wip/game/modes/`（`devil_final`、`chaos_final`、`dice3`、`classic_fast`、`dice_phone_real`）。
  - 检查：四个模式快速对局都到结算、0 个页面错误（做的人报告）；经典模式按真实节奏一整局 834 秒、0 个页面错误（做的人报告，在最后几处小改之前）。我复查过：类型检查维持基线、构建通过、第一组手势检查和第二组四个骰子动作的穿模检查都退出 0。
  - 上面几处都已改好。
- **第二批（12 月 21 日，已验收）**：手机横屏的单子、聊天条和视角；骰子叫数行的位置；旧结算窗口的积分；牌桌上穿装扮（`&wear=cos` 或 `&wear=cos,,cave,socialite` 试穿）；AI 按规则穿装扮；两个真人从等候室打到结算（`scripts/capture/v2_pair.mjs`）；选人超时和叫错"正好"。图：`captures/wip/game/hud/overview_phone.jpg`、`captures/wip/game/pair/overview.jpg`、`captures/wip/game/modes/i6_overview.jpg`。
  - 做的人报告：经典模式按真实节奏一整局 20 分钟、12 轮、0 个问题；后端端到端和引擎测试通过。我复查过：类型检查 0 错误、Go 测试通过、看过图。
  - 结算单上的加班费已改成自己实得的数（以前输的人也看到赢家那份）。真实对局对过账：两人都输 40/40、AI 局输 15/15；赢家的 200 只用假消息验过，没有真赢过一局。
  - 我定的、已做：没有真人在场以后 AI 时间缩到三分之一，要读的停顿缩到三分之二（`WITHOUT_PEOPLE_PACE`、`WITHOUT_PEOPLE_READING`，两个后端）。模拟很多局，从最后一个真人出局到结算，中位数从 367 秒降到 171 秒；真人在场时节奏不变。
  - 没验证：真手机（含屏幕键盘挡不挡聊天条）。
- 自己起服务：游戏服务 `AI_PACE=0.25 node scripts/e2e_local_server.mjs --port 8796`，网页 `V2_API=8796 npx vite --config scripts/capture/vite.v2.config.ts`，然后开 `http://127.0.0.1:5183/?v2`。用完按任务号停掉。

### 6. 脸（12 月 22 日第二次重做，已转正）
- 过程：试点（薇薇安、阿杰）做了三轮，用户看过第三轮后说"铺开吧"；其余六个已铺开。
- 做法：结构和妆面分层（spec 里的 `macro`、`targets`、`face` 是结构，`look`、`rest_face`、`looks.<名字>` 是妆面）；嘴唇、脸颊用自己写的形变；眼睛用了一个社区的大眼形状（"Elvs very large Eyes1"，文件本身没写许可，索引标的是 CC0，已记入致谢，用户知情未反对）；睫毛并入头部网格；眼球有高光和眼睑阴影；皮肤的灯光响应带环绕和下限（头顶硬光下眼窝不死黑）。
- 六种脸型：王姐圆润、小唐娃娃脸大眼睛、可可心形脸、老周宽方、托尼窄长、强哥大方头。
- 原皮配色已改：王姐灰褐毛衣加细红框眼镜；可可深色头发、灰蓝毛衣；托尼深色西装；老周暗酒红领带（没松开，模型上没有这个造型）。
- 公共修正：皱眉时眉毛不再细成一条线；大笑露出一整排上牙；头顶硬光下眼下的深色圈试过一次后放弃。
- 体积（铺开时）：八个共 9.63 MB，每个 1.09 到 1.31 MB。
- 图：`captures/wip/faces/rollout/eight_long.jpg`、`eight_vs_refs.jpg`、`table_first_person.jpg`、`presets_six.jpg`；试点的图在 `captures/wip/faces/pilot/`。
- **我的看法（铺开后）**：隔桌可用。八张并排看，嘴都又小又淡，正面几乎看不到鼻子；王姐、小唐、可可的眉毛和男角色一样粗黑、没有睫毛；皮肤是一整块平色；老周的下颌和眉骨偏软、领带在牌桌视角里还是亮红。
- **打磨轮（写本文件时正在跑，是用户说的"这一轮"）**：女角色嘴唇做饱满并上自然的颜色，男角色嘴唇比肤色深一档；鼻子正面要看得出；三位女角色眉毛改细改淡、加睫毛；皮肤加一点血色和高光；口腔内部改暗；老周加强下颌和眉骨、领带压暗；重建时带上头发线的新发型。**结果见本节末尾的"打磨轮结果"。**
- 文件：`pipeline/blender/build_character.py`、`pipeline/tools/optimize_glb.mjs`、`client/src/stage/Character.ts`、`studio.ts`、`pipeline/characters/*.json`、`client/public/models/v2/<id>/`。说明：`docs/redesign/handoff/faces.md`。

#### 打磨轮结果（12 月 21 日，最后一轮，已回报，之后停工）
- 做了：女角色嘴唇更饱满、有唇峰、各自一种低饱和的玫瑰色；男角色嘴唇比肤色深一档。鼻子加了公共的画法（`look.nose`：鼻底、鼻翼、鼻侧的淡影和鼻梁鼻头的高光），鼻头略微前突。王姐、小唐、可可的眉毛改细改淡，四位女角色都有睫毛。皮肤加了公共的血色和颧骨高光（`look.warmth`）。口腔内部改暗。老周下颌更方、眉骨前移、领带改成 `#3d2026`。
- 八个正式目录都已重建，带上了头发线的新发型；强哥帽子后面的开口已涂暗（还有一条淡淡的接缝）。修了一个会让生成头发变成近黑色的毛病（`resync.cjs`）。
- 图：`captures/wip/faces/rollout/polish_eight.jpg`、`polish_eight_vs_refs.jpg`、`polish_table.jpg`、`polish_mouths.jpg`、`polish_cap.jpg`。
- 我的复测（最终构建上）：类型检查与基线一致（125 行，场景相关为空）；`vite build` 通过；`stage_clip.mjs` 两组角色都退出 0（日志 `captures/build_logs/accept4_clip_a.txt`、`accept4_clip_b.txt`）。`stage_acts.mjs` 这一轮没人重跑。
- 体积：八个角色目录在盘上共约 10.6 MB（含王姐和强哥目录里的两套装扮文件；做的人报的角色本身是 10.10 MB，每个 1.14 到 1.39 MB）。
- **我的看法**：比铺开时明显好，女角色正面读得出是女性，牌桌视角里八个人能分清，可以当现阶段的版本。还不够的：
  - 鼻子仍然偏弱：柔光正面看女角色看不到鼻孔，薇薇安和小唐的鼻子最小；台灯下是完整的。
  - 柔光下好几个人下巴下面到领口有一块深棕色阴影（薇薇安、阿杰、王姐、小唐最明显），像脏了一块。
  - 台灯下薇薇安和可可的唇色偏红，对"朴素的原皮"来说可能重了，要给用户看一眼。
  - 大笑时女角色的上唇盖住中间的牙并发黑；嘴角特写有一个小黑点。
  - 可可的淡眉毛几乎被眼镜框挡住；阿杰下颌偏软；托尼上唇在嘴角处偏尖、眉毛重；老周的眉骨只在侧面看得出；强哥正面鼻子宽而平。
  - 距离参考图那种精致度还有差距：皮肤细节、发丝、五官的立体感。

#### 复工后的结构轮（12 月 21 日，已验收）
- 做了：下巴下的深棕色块去掉（原因是一条旧的涂色规则把脖子前面当成了口腔内部，不是 `_AO`）；嘴角放平或微微上扬、各人略有差别，只有老周保留沉的嘴；鼻梁、眼窝、内眼角做进了网格；上眼皮跟着虹膜走，平视和侧看都是醒着的；可可的眼镜下框完整；大笑时八个人都有整齐的上牙。八个目录共 9.30 MB，带上了新发型。
- 图：`captures/wip/faces/part1/before_after_front.jpg`、`before_after_side.jpg`、`before_after_table.jpg`、`game_a.png`、`game_b.png`；表情 `captures/wip/faces/shape/expr_all.jpg`。
- **我的看法**：通过，游戏视角里薇薇安、阿杰、王姐、强哥都像样了。打回的三条小问题（正在改）：低头看牌时眼皮快闭上，邻座大半局像睡着；小唐侧面眼眶和鼻尖发红，像哭过；薇薇安和小唐外眼角有两条眼线、托尼眉毛太平太重。
- 打回的三条已改好、已验收（`captures/wip/faces/part2/read_a_2.png`、`read_b_2.png`）：低头看牌时看得见虹膜；眼眶和鼻尖不再发红；眼线合成一条，托尼的眉毛有弧度。遗留：可可的长刘海按设计就会盖住一只眼，正在改（头发目录现归脸这条线）。
- 接着做装扮支持（见第 9 节），顺序：装扮自带发型和妆面、皮革和缎面、挡视线的部件、托尼猛男身材，然后转正式目录。

#### 第二次重做（12 月 22 日，试点小唐和老周已看过，方向通过）
- 用户的旧要求仍然有效：皮肤干净，**不要毛孔、皱纹、细节法线**；活力靠画出来的腮红、阴影、高光和分区的光泽。鼻子、鼻孔、人中、分根睫毛、清楚的虹膜、嘴唇光泽都做了；老周头发重做。成本：小唐多 8 KB，老周多 68 KB，帧时间不变。
- 图：`captures/wip/faces/dec22/sheet_pilot.jpg`（参考、前、后）、`sheet_expressions.jpg`、`sheet_outfits.jpg`。文件在 `trial_face_xiao_tang`、`trial_face_lao_zhou`，**还没转正**。
- **八个都已验收（12 月 22 日）**，24 套也都在新脸上做过：图 `captures/wip/faces/dec22/final_table{1,2,3}.jpg`、`final_faces{1,2}.jpg`、`final_eyes{1,2}.jpg`、`final_fruit.jpg`、`sets/{a,b}.jpg`。低头看牌不再翻白眼、新的大笑已经在游戏代码里（`Puppet.ts`、`faces.ts`）。
- **八张新脸已转正（12 月 22 日 05:25 到 05:41）**，八个人和 24 套都换了；薇薇安的大笑和前发、王姐发际线、托尼 cos 下巴先修好了。对比图 `captures/review/faces_eight.jpg`。员工照 `client/src/menu/photos/*.webp`（更衣室、通讯录、排名用）和 `lines.html` 里的头像已重拍。做的人报告：24 套和两组人的穿模、动作、页面错误、脖子接缝、怪果全部通过，帧时间不变，除托尼外每个文件夹都变小。我复查了类型检查和图。
  - 退回旧脸：`.tools/backup/faces_dec22/README.txt`（git 忽略）。
  - 还知道的：可可的镜框在完全低头时挡住一部分眼睛；强哥的帽檐让对面看不见他看牌时的眼睛。
- 工具已并进 `pipeline/tools/`（新增 `face_teeth.mjs`）。

### 7. 头发（12 月 21 日复工后重做，默认和 cos 发型都已验收，这条线收工）
- 生成工具 `pipeline/hair/hairgen.py`：脚本在无界面 Blender 里长头发，由角色 spec 的 `hair_style` 调用。现在的做法是**发束靠自身形状收尖**，不再靠贴图抠边。每个头 2,522 到 7,448 个三角面、一次绘制、一张 1024 贴图。
- 我的看法（看了前后对比 `captures/wip/hair/eight_before_after.jpg` 和游戏里的 `game_a.png`、`game_b.png`、`game_c.png`）：**通过，近看也立得住。** 剪纸一样的刘海、额头上方的"帽子"、脸旁的零散黑点都没了；小唐的马尾有弧度，阿杰的刘海、托尼的侧分效果最好。这是以后头发的标准。
- 小毛病：王姐的发髻从背后看偏暗、头发像辐条一样收进去，发际的灰色几乎看不出；薇薇安发缝在四分之三侧面有几个黑缺口；老周头顶轮廓有细齿；小唐发缝末端有一道色阶。
- 没验证：大幅转头、帧时间、和默认装扮以外的衣服。
- 背光的头发偏深蓝，原因在加载器的发色下限（`Character.ts`），已转给脸那条线。
- 四个整活 cos 发型 `cos_<id>.json` 已做完、已验收：小唐蓝色长卷发、王姐白到淡紫的长发、薇薇安蓝紫到粉的长发加双髻、可可橙色长直发，每个头 1.0 万到 1.2 万个三角面。和原图并排：`captures/wip/hair/cos/sheet_<id>.jpg`；游戏里：`game_player_view.png`、`game_all_four.png`。不足：发尾是波浪、不是原图那种大卷；看手机时前面那缕发梢有约三分之一秒穿过小臂（小唐、王姐、薇薇安），出牌时碰到上臂（王姐、可可），看着像头发搭在袖子上，没再做短版。旧生成代码、六个旧样式、九个旧工具已删（名单在 `handoff/hair.md`）。
- 王姐和老周的默认发型又改过一次（王姐发际的灰色看得出来了，发髻变亮），等脸那条线下次重建带上。
- 正式目录要等脸那条线重建后才带上新发型。
- 文件：`pipeline/hair/**`、`captures/wip/hair/`。说明：`docs/redesign/handoff/hair.md`。

### 8. 装扮（第四轮进行中；四套女角色 cos 已验收）
- **第四轮第一部分已验收（12 月 21 日）**：四套女角色 cos 的衣服重做并转为正式装扮（`vivian:cos`、`xiao_tang:cos`、`wang_jie:cos`、`keke:cos`）。和原图并排一眼能认；裙底从玻璃上方和桌下看都不透明；穿着的穿模和手势检查通过（做的人报告）。图：`captures/outfits/p4/worn/table_a.png`、`table_b.png`，并排图 `captures/wip/integration/dec21/p4_busts.jpg`。我量的帧时间：四人都穿 cos 中位 5.69 毫秒，默认装扮 5.41（1920x1080，同负载交替测；机器上有别的任务，只看差值），脚本 `captures/wip/integration/dec21/ab_worn.mjs`。
- **第四轮第二部分已验收（12 月 21 日）**：托尼和强哥的原始人重做，老周的皮衣、兽皮、酒窖主人，王姐老钱，阿杰的头显，强哥 Out-RAM-an 重做，四套女角色 cos 的小毛病。现在 **13 套正式**。图：`captures/outfits/p4/compare/cosplays_eight.jpg`、`table_men.png`，每套还有 `captures/outfits/p4/<名字>_bust.jpg` 和 `_across.png`。
  - 我抽查：老周 cos、阿杰 cos、强哥原始人、王姐名流一桌，全部牌的手势、手机、喝、指人都 0 失败；四套新装扮帧时间中位 6.43 毫秒，默认 5.67。
  - 没解决：放下骰盅时小指进杯子约 0.1 秒（默认 1.0 毫米，王姐和小唐穿装扮最多 3.8 毫米），怀疑在 `Puppet.ts` 的手指求解，交对局线。
- **四套女角色名流装已验收（12 月 21 日）**：薇薇安暗红亮片深 V 配黑长手套、工牌还挂着；小唐小黑裙、吊牌露在外面；可可垂褶缎裙、香槟塞项链和"已售"红点；王姐水滴领旗袍、貂皮滑到臂弯。现在 **16 套正式**。图：`captures/outfits/p4/compare/evening_four.jpg`、`table_evening_1.png`、`table_evening_2.png`；裙底检查 `hems_evening_*.jpg`，全部不透明。托尼的毛边已改软。
  - 我定的：都并膝坐，不做翘腿；可可从绿色改成香槟金（和王姐撞色）。
- **平时的衣服八个人全部验收（12 月 22 日）**：布料模拟的褶皱烘进模型，图 `captures/outfits/p4/compare/usual_eight.jpg`、`usual_table_1.png`、`usual_table_2.png`、`usual_before_after_{1,2}.jpg`。每人文件夹 1.24 到 1.45 MB，帧时间四个最重的 4.83 ms（旧的 4.45）。做法在 `handoff/outfits.md`。小修也已验收：王姐毛衣条纹减半、薇薇安裙边烫平。
- **男装 cos 和名流的布料已验收（12 月 22 日）**：阿杰、强哥、托尼的 cos，老周皮衣手肘，小唐和老周的名流装，阿杰裤子、老周兽皮、托尼礼服；托尼肚子上的破口和领口的折都没了。总图 `captures/outfits/p4/compare/{cosplays,socialites,caves,usual}_eight.jpg`、`table_all_lines.png` 都是新的。做的人报告：两组人和九套改过的装扮全部动作通过，裙底不透，帧时间不变。
  - **最后几处也已验收（12 月 22 日 06:53，在新脸上）**：薇薇安外套下摆的小黑口、小唐小黑裙上下统一成很深的藏青丝绒、托尼 cos 翻领的缝和翘起的尖、阿杰原始人上衣有了褶。做的人报告四套和两组人全部动作通过，裙底不透，帧时间不变。
  - 留着：小唐名流装的手套有些姿势会拉长（要手画拇指附近的权重）；阿杰原始人袖子在拍桌时腋下拉长，藏在毛皮背心下面。
  - 这条线收工。新脸转正后做脸的人检查过头上的部件（阿杰头显、女角色头饰），都合。
- 12 月 22 日已验收：男装两腿之间的布条、强哥的帽子、托尼 cos 胸口碰罐子、阿杰的鞋、原始人套装全部低于 800 KB。
- **24 套全部转正（12 月 21 日）**。三张总图 `captures/outfits/p4/compare/{caves,socialites,cosplays}_eight.jpg`，混搭一桌 `table_all_lines.png`，裙底 `captures/outfits/p4/hems_*.jpg`（全部不透明，cos 裙下加了深色安全裤）。每套的面数、大小和小毛病在 `handoff/outfits.md`。
  - 打回：阿杰"期权兑现"和强哥"拆迁到账"的衣襟在两腿之间垂下一条；强哥的帽子换色；五套原始人装超过 0.95 MB。
  - 接着做：平时的衣服加褶皱、缝线、加班痕迹（仍然朴素），先给小唐和托尼。
  - 没用的 `trial_*` 有 77 个、约 100 MB：第 4 轮的 23 个是现在这些装扮的来源，要改装扮就得留；另外 54 个约 67 MB 可以清。没有删。
- 强哥的 Out-RAM-an 已重做并验收：胸口大内存条带会变色的灯（平时青到紫，快输时红闪，赢了彩虹），弹带 30 根。
- 用户没定、我定的：电脑玩家一半时候穿原皮，另一半在三条线里随机，一桌最多两个人穿装扮（两个后端都改，对局线在做）。装扮和旧商品的对应写在 `client/src/stage/game/outfits.ts`（2 号位原始人、4 号位名流、5 号位 cos，3 号位没有对应）。
- 24 套（八人各三条线）都有试穿模型：`client/public/models/v2/trial_p3_<谁>_<cave|soc|cos>`。每套 24 个视角的图：`captures/outfits/p3/game/<名字>/_views_classes.png`。设计表：`docs/redesign/outfits.md`。说明：`docs/redesign/handoff/outfits.md`。
- 做工：按整张图的尺寸看，没有上一轮的撕裂和尖刺。数值检查还有 47 处不过，集中在 7 套（白龙的披肩和袖子 17、阿杰的毛皮背心 9、猫 6、鲸鱼 6、学者 4、小唐的兽皮裙 4、老周 1）。
- **我的看法**（四套女角色 cos 和原图并排：`captures/wip/integration/accept_cos_vs_ref.jpg`）：
  - 小唐（蓝色女仆鲸鱼）、可可（橙发学者）认得出。
  - 王姐（白龙）认得出一半：头发还是她原来的灰发髻，没有翅膀。
  - 薇薇安（猫）不行：上身只是一件素色背心，没有渐变长发和星星，喇叭袖还挡视线。
  - 男角色成立的：托尼的白礼服、老周的兽皮配红领带、强哥的金外套加金链。
  - 不成立的：托尼的原始人只是一件棕色毛衣；强哥的原始人只是工装换色；老周的名流装整套一个红色；阿杰的 cos 只是一件灰 T 恤。
- 像不像一大半卡在别的线：每套装扮自己的头发（头发线）、妆、分部位染色、材质光泽、猛男形态（装扮支持）。
- 我替用户定的三件事（用户可以推翻）：① 挡住自己视线的部件（披肩边、胸前模块、披帛）在自己的视角里隐藏，喇叭袖收窄；② 托尼的原始人重做；③ 强哥的原始人重做。
- 其他已知问题：成品高跟鞋的鞋尖盖不住脚趾（要按游戏里的脚重新适配鞋）；尾巴只跟着骨盆，没有骨骼链；翅膀、戒指、每套装扮的头发和妆都没做；14 套是在一个权重错误修好之前建的，没重建。
- 过期目录：第二轮的 18 个 `trial_*` 试穿目录（名单在 `docs/redesign/handoff/outfits.md`）可以删。
- 文件：`pipeline/outfits/**`、`captures/outfits/`、`docs/redesign/outfits.md`、`docs/redesign/asset-credits.md` 的装扮一节。它往 MPFB 数据目录里装过 39 个衣服和 3 个头发文件夹。

### 9. 装扮支持（12 月 21 日做完，已验收）
- 装扮能自带发型、妆面、瞳色；皮革、缎面、羊毛料（`pipeline/tools/tailor.mjs`，有织纹、缝线、扯出来的褶）；挡自己视线的部件能隐藏；强哥胸口的灯条紧张时闪、高兴时变色。
- **托尼猛男**通过：下巴和脖子加粗、胸口把扣子撑开露出衬衫、深蓝羊毛西装，隔桌一眼能懂。图 `captures/wip/faces/part3/tony_pair.jpg`。
- 转正式的流程：`pipeline/tools/outfit_from_trial.mjs`，步骤在 `docs/redesign/handoff/faces.md` 的 "From a trial to the game"。现有六套正式装扮：老周原始人、老周皮衣、托尼猛男、强哥 cos、王姐名流、小唐 cos（等第四轮替换）。
- 穿着装扮的穿模和手势检查：两组角色覆盖六套，都退出 0（做的人报告）。命令里用 `id:outfit`，例如 `--cast lao_zhou:cave,qiang_ge:cos,keke,xiao_tang:cos`。
- 遗留（都在部件上，已转装扮线）：王姐的打底裤透出裙子、丝袜和鞋互相穿、领子埋进脖子、皮草像木纹；老周兽皮的打底短裤露出来、领带被褶子切断；老周皮衣领子埋进脖子。
- 可可的刘海已让开，两只眼睛从三个座位看都露着。
- 负责的是脸那条线（它拥有构建脚本、优化脚本、加载器）。进度记在 `docs/redesign/handoff/faces.md` 的 "Outfit log"；需求在 `pipeline/outfits/build_needs.md`。
- 做法：装扮是角色 spec 上的覆盖层（`pipeline/characters/outfits/`），单独出文件，运行时穿上和脱下，不增加原皮的下载。
- 已证明：`wang_jie.socialite` 走通 `pipeline/tools/build_outfit.sh`，在牌桌上穿上和脱下，增加下载 389 KB。`qiang_ge.cos`（Out-RAM-an）也走通了：244 KB，金属材质分类生效。材质分类、白布封顶、薇薇安袖口毛边都已做。图：`captures/wip/faces/outfits/both_worn.png`、`outram_stage.jpg`、`outram_own_ab.jpg`。
- "自己视角里隐藏"已有：覆盖层里的 `own_view` 标记的部件，在自己的视角里和头一起隐藏（强哥胸前的模块低头时消失，背带保留）。更稳的做法是由装扮配方写一个顶点属性 `_OWN`，优化脚本已经会读，但没验证过。
- 没接：`outfit_light`（装扮上会发光的材质）在场景里没接线。
- 在测试覆盖层上跑过：猛男形态、部件移除、分部位染色、妆、表情底、减面、胡子、单眼虹膜颜色。
- 没证明或有毛病：`cull_inside` 没东西可删；接上去的尾巴骨骼没跑过；皮革和缎面大面积深色时像湿塑料；胡子只画在一侧；妆面层是第一版猜的数。

## 还没开始的
- 整体界面：对局里的已重做。**菜单样板已验收（12 月 21 日）**：登录（打卡上班、办理入职）、主菜单（开始加班；更衣室、绩效排名、考勤记录、通讯录、员工手册）、选玩法（加班申请，"提交，马上开始"）、更衣室（八个角色活的坐在灯下，可录用、买、穿）。标题做成桌上的金属桌牌，等人时翻过来写"审批中""人齐了"。中英文、三种尺寸都有图：`captures/wip/menu/desk/`、`laptop/`、`phone/` 和对应的 `_en`；换装总览 `captures/wip/menu/lockers_desk_zh.jpg`。代码 `client/src/menu/`，说明 `docs/redesign/handoff/menus.md`。做的人报告：流程检查 26 项全过，开关关闭时的浏览器测试 91 项通过。
  - 我定的：离开牌桌回主菜单；3 号位的旧装扮不再卖；英文里的 "Gemini Manager" 改成 "Two-Faced Manager"（玩家看到的名字里不用真实产品名）。
  - 菜单已换到舞台的正式入口（`onStage`、`MenuStage.frame`、`stage.tableSet`、`room.lampGlow`）。
  - **四个新页面已验收（12 月 21 日）**：绩效排名在办公室的大屏上，考勤记录是桌上的打卡单（带职级阶梯和最近 15 次），通讯录是你那台电量 3% 的手机，员工手册是摊开的一本书（每个玩法一页，加按键一页）。图：`captures/wip/menu/desk/50` 到 `84`，总览 `sheet_places.jpg`；手机版在 `phone/`。样板的几处小毛病也已改好。
  - 做的人报告：`check.mjs` 26/26、`check_places.mjs` 26/26、开关关闭的浏览器测试 91 项通过；我复查了类型检查（0 错误）和图。
  - 更衣室变白的原因：显卡进程崩溃。崩一次会自己恢复；几分钟内崩第二次浏览器不再给画面，菜单现在变黑并提示刷新，对局里还没有这个提示（已交给对局线）。
  - 改过的文案：经典模式那句原来写"谁不信谁掀"，规则其实只有下家能质疑，已改。
  - 第五个玩法叫「道具赛」/ "Office Perks"，位置已留好，还没显示。
  - **序章、"请横屏"、旧样式清理已验收（12 月 21 日）**：序章是舞台里四个短镜头，约 15.5 秒，可跳过，图 `captures/wip/menu/prologue/four.jpg`；连不上桌子时有正式的提示和出路，图 `fix/entering.jpg`；整屏的横线滤镜去掉了，对局里也是。`?v2` 下已找不到旧弹窗。
  - **新界面已是默认（12 月 21 日，已验收）**：直接打开就是新版，旧版用 `?old`（代码在 `client/src/old/`，只在用到时加载；**文件不删，等用户同意**）。`?v2` 不再有意义。
  - **冷启动**（构建后的页面，空缓存，1366x768，中位数，做的人测）：房间出现 7.25 秒 → 1.83 秒，人和灯到位 6.9 秒 → 2.1 秒；20 Mbit/s 下 10.9 → 2.7 秒和 10.5 → 5.2 秒。代价是登录框晚约 0.2 秒。黑暗里先出现 23:52 的钟。图 `captures/wip/menu/cold/start_sheet.png`。
  - 菜单里已打开道具赛，手册有规则和道具两页（`captures/wip/menu/five/`）。两个服务器的 66 条报错都有中英文说法。显卡停用时的提示写明按 F5。
  - **字体和构建已验收（12 月 21 日）**：自带裁剪过的 Noto Sans SC（302 KB，1336 字，OFL），页面和场景里的字都用它；加了新文案后跑 `node pipeline/fonts/characters.mjs`，缺字再跑 `pipeline/fonts/cut.py`。前后对比 `captures/wip/menu/font/before_after.png`。`scripts/build_client.mjs` 现在就是 `vite build`，输出 66.5 MB，不含 `trial_*`；缺文件会直接失败。首次打开房间约 2.0 秒，刚好压线。
  - 机器内存紧张：12 月 21 日 20:31 Windows 两次虚拟内存不足，大头是用户自己的 Chrome 和 IDE，不是我们的测试浏览器。已要求每条线最多同时两个浏览器。
  - `client/public` 158.7 MB，其中 94.5 MB 是 `trial_*`（已不进构建）。部署脚本没有跑过。
  - 装扮的名字和一句话都在 `client/src/menu/wardrobe.ts`，已发给用户看，等回话。
- 语音：**等用户挑和划**：`captures/review/lines.html`（双击打开；每句能点开听，每个人最上面选 A 或 B，底部拼成一句答案，可直接给 `record.py --pick`）。旧的 `voices.html` 已并入并删除。edge-tts 是微软的在线服务，使用条款没查过。
  - **播放系统已验收（12 月 21 日）**：先全用 A，按座位定位、压低背景、嘴型跟音量，设置里有单独的"人声"。用户选好后跑 `pipeline/voices` 里的 `record.py --pick "老周 B, 小唐 A"` 再构建。
  - **音效已验收**：以前很多动作没声音，出牌早响 1.6 秒、拍桌早响 0.5 秒，胜负和手机还是旧版的喇叭声；现在都对上接触的那一帧。核对页 `captures/review/sounds.html`（66 个，含 24 个道具音，等用户听），带声音的实录 `captures/review/match_with_sound.mp4`（85 秒，22:20 录的）。对照图 `captures/wip/sound/proof.png`。
  - 顺带修好：网络断一下就把登录信息删掉（游客等于丢号）；现在只有服务器明确说无效才删。
  - **台词已验收（12 月 22 日凌晨）**：八个人 361 句，`client/src/talk/words.json`；什么时候说在 `client/src/talk/tableTalk.ts`；说话从 150 到 200 秒一句变成 35 到 52 秒一句，AI 的出牌一步没变（做的人用同样的种子对比了 5000 局）。用户划掉不要的：`captures/review/lines.html`。
  - **第二轮已验收（12 月 22 日）**：共 535 句，11 组互相接话，新时机有旁观出牌、报时、叫数过高、看别人被抓、道具；「看我干嘛」一类降到 10% 到 14%，说话 36 到 39 秒一句。1070 条录音，10.3 MB，默认就是各自的台词，旧通用录音已删。没有人听过。测试页签在做的人自己的脚本里崩过三次，原因不明，真实对局没有。
  - 手册道具页已换成道具小图（`client/public/models/items/pictures/`），我自己改的，图 `captures/wip/integration/dec22/book.jpg`。
  - 评审首页 `captures/review/index.html` 已重写。
- **道具赛（玩法标识 `items`，12 月 21 日规则和界面已验收）**：两个后端都能从头打到结算，界面完整，不计排位分。实现时的取舍写在 `docs/redesign/item-mode-rules.md` 末尾。图：`captures/wip/game/items/states_1366x768/`（每种时机一张）、`play_1366x768/`、`pair/`；总览 `captures/wip/integration/dec21/items_a.jpg`、`items_b.jpg`、`items_phone.jpg`。
  - 做的人报告：49 组规则用例两端共用，600 局模拟，13959 步保密检查，AI 四档胜率 3.3 / 20.4 / 31.8 / 44.4%，按真实节奏模拟一局 18.7 分钟。我复查过：两端类型检查 0、Go 测试重新跑过、看过图。
  - **道具样板已验收（12 月 21 日）**：怪果、黑锅、公章，图 `captures/wip/game/items/sheet_pilot_{default,dressed,phone}_*.jpg`，做法见 `handoff/game-wiring.md` 的 "Things and acts"。骰盅小指已修。`items.glb` 267 KB，只在道具赛里加载。
  - **怪果加大、厕纸、信号屏蔽器、碎纸机、老板来电已验收（12 月 22 日）**：图 `captures/wip/game/items/sheet_four_{default,dressed,phone}_*.jpg`、`sheet_pilot_*_fruit_*.jpg`，真实对局 `real9/a.jpg`、`real11/a.jpg`。本地固定抽取：环境变量 `ITEM_DRAWS=fruit,-,stamp`。骰盅小指的真正原因是左手（检查工具里的姿势），已修，48 次摇骰 0 次接触；强哥拇指已修（最深 0.8 mm）。
  - **十个道具的动作全部验收（12 月 22 日）**：转椅、需求变更单、催办单，图 `captures/wip/game/items/sheet_{chair,change,urge}.jpg`。空椅子搭了件外套，长头发会让开罐子和手机（怪果时仍有 5.6 mm 碰到邻座的牌），碎纸时镜头俯身，手机英文 0 处问题，`items.glb` 697 KB（上限 700）。做的人报告：十个道具对 Go 服务端都打过。顺带修好：镜头会一直歪向邻座。我复查了类型检查、Go 测试、构建（81.3 MB）。
  - **F 轮已验收（12 月 22 日）**。数字都是做的人报告的，我复查了类型检查、Go 测试和图：
    - 显存泄漏修好：以前每局的四个人都留在显存（两局后 942 → 1552 MB），现在连打 30 桌稳定（几何体 193，纹理 148）。很可能就是测试页签崩溃的原因，没证实。检查脚本 `scripts/capture/v2_endure.mjs`。
    - 两个真人同桌（房间码，电脑加手机，两种服务器，经典和道具赛，六局打完）：两边一致，秘密不外泄。修了：对方的头和放牌举牌以前看不到；关掉页签 28 分钟内能回到座位；掉线、超时有提示。图 `captures/review/match_two_people.jpg`，脚本 `v2_pair.mjs`。没试过：好友邀请进桌、真实节奏。
    - 画质 自动/高/中/低，低于 40 fps 约 4 秒自动降一档；只用人为拖慢测过，没有弱机器。脚本 `v2_pace.mjs`。
    - 箭头改成磨旧的夜光贴，图 `captures/review/match_arrows.jpg`。
    - Firefox 和 WebKit 没装，等用户同意再装。
  - **G 轮已验收（12 月 22 日）**：新账号随机是阿杰或薇薇安（两个后端，旧账号不动）；同桌撞脸时后坐的人上衣换个暗色；AI 看谁、什么时候看、墙上的钟，所有页面一致（同一目标 95% 以上，钟差 0.15 秒内）；第一局的新手提示 15 句（中英文，只出一次，设置里可关，不挡脸和牌），图 `captures/wip/game/first_help4/*_help.jpg`；屏蔽器时王姐前臂、转椅、按铃、怪果的穿模修好。服务端改了，8787 已重启。
    - 真实节奏一局（两个脚本模拟的人加两个 AI，经典）：15 分 16 秒，17 轮；一个人真正在做决定的时间约四分之一；闷的地方全在 AI 想牌和 AI 查手机（12 秒以上的 14 段里 12 段没有一句话）。`captures/wip/game/real_pace/timeline.json`。
  - **H 轮已验收（12 月 22 日）**。数字是做的人报告的，我复查了类型检查、Go 检查和测试、图；服务端改了，8787 已重启（重启前确认没人连着）。
    - 只剩 AI 时快进：桌上没有真人连着（走了或出局），AI 三倍速打完，照常结算加班费；28 分钟内回来恢复正常速度。顶部写「剩下的都是 AI，快进中」。两个后端都有测试。
    - 排队：页面每 5 秒报一次平安，20 秒没消息就移出队列并提示；Go 那边必须靠这个，网页套接字自己的心跳挡不住死页面。
    - 20 秒没人来就叫 AI 补位，提示「没人来，叫了几个同事补位」；表单里可选「只等真人」，浏览器记住选择。
    - AI 想牌时的小动作（看牌、碰牌、瞄人、喝一口，至多嘀咕一句）和查手机时的拇指，两边页面一致，节奏不变。真实节奏一局里，长回合平均 4.7 秒内会再动一下（最长 6.5 秒）。图 `captures/wip/game/round_h/`（beat、ahead、thumb、bell_tony_cos）。
    - 想牌时间按等级成为破绽：最低级说谎 19.8 秒、说真话 12.1 秒，最高级 12.7 对 12.6 秒，还会反着来。5000 局里决定一处不变，平均时间差 0.1% 以内；28 条录像里 21 条只改了时间。写在 `docs/redesign/ai-behaviour.md`。
    - 别人回合可以先选牌（鼠标、触摸、方向键），轮到自己再出，提示「已选 N 张，轮到你再出」。触摸只在电脑上用同一段代码测过。
    - 按铃：托尼 cos 的袖口碰铃是动作的问题，改了手的落点，五套人物每个座位都不碰铃。
    - 真实节奏对比：G 轮 15:16/17 轮，H 轮 8:05/7 轮（主人第 2 轮就出局，所以短）；AI 回合 14.1 → 13.9 秒；长回合里有一句话的 2/16 → 6/15。`captures/wip/game/real_pace_h/timeline.json`。
    - 还不够：全新无缓存的浏览器补位后约 30 秒才出牌桌（没查原因）；AI 嘀咕只有字没有声音；对面查手机只看得到手；两个页面在服务器消息恰好同时到时，小动作可能差一瞬间；Firefox、WebKit 没试。
  - 道具的声音没有人听过，只按响度测量调过。
  - 顺带修好：出的牌滑到手机底下；服务器消息刚到时按键会丢；对局中刷新能回到座位（`client/src/stage/game/seat.ts`）。
- 验收和清理：`trial_*` 目录、临时脚本、`captures/` 下的中间文件（头发约 460 MB、装扮约 590 MB 以上）、旧的 Selenium 脚本、`captures/review/index.html` 更新。

## 下一步
1. 对局线：H 轮已验收。我自己从排队开始打了一整局（12 月 22 日，测试用服务器，5 分 25 秒，7 轮，赢，0 个问题，帧时间中位 3.7 ms），图 `captures/wip/game/full_h/`。首次进入：打包好的正式版本、全新浏览器、20 Mbps，点开局后 3.1 秒进牌桌（`captures/wip/integration/dec22/cold.mjs`）；之前的 30 秒是开发服务器第一次编译，不用改。
   - **I 轮已验收（12 月 22 日，对局 `a1a429baabdff4c15`）**。我复查了类型检查、Go 检查和测试、图；服务端改了，8787 已重启（重启前确认没人连着）。
     - 出局的人：中招后 2.6 秒的输掉动作，之后每个角色按自己的节奏循环做事（回消息拇指在动、屏幕照亮脸、抱头、揉眼睛、托腮、看一眼天花板、喝一口、叹气），翻牌、中招、按铃时会看向桌面；所有页面一致。结局三个输家姿势不同。`stage/game/stuck.ts`，图 `captures/wip/game/round_i/out_st6_*.jpg`、`out_st7_*.jpg`。
     - 翻牌：翻开的牌在 0.55 秒时立起来朝向每个看的人，停 2.5 秒再躺下，镜头略往前倾；字高 1366x768 约 19 像素、手机约 18 像素（平躺时只有 3.4）。图 `round_i/reveal/`、`reveal_sheet.jpg`。
     - 排队：补位时桌牌变成「叫同事了 / 没人来，同事来补位」；范围说法改成「先找附近的人 → 附近地区也在找 → 全国都在找」。
     - 墙上的钟：打开页面从 23:52 开始只往前走，05:30 以后变慢，逼近 06:00 但到不了；一局里所有页面一致（服务器记最远的那个），下一局从上一局的时间接着走。
     - 嘀咕：服务器在 AI 出手前至少 1.5 秒放一个嘀咕时机，不多抽随机数（5000 局决定一处不变）；想完就收。
     - 真实节奏连打两局：9 分 29 秒，0 个问题，帧时间中位 3.3 ms。图 `round_i/real_two_matches/`。
     - 还不够：本地玩家自己出局时，第一人称镜头会看天花板约 2.6 秒；托尼 cos 的笑脸疲惫表情盖不住；接触检查有一帧 6 mm（老周喝水前手指碰桌）；排行榜测试第一次跑没过、第二次过了，原因没找到。
   - **J 轮已验收（12 月 22 日，对局）**，服务端没改。自己出局：垮下去、双手放在桌上、视线落到自己手上、画面暗 20%，4 秒后视线回到原处，5.5 秒后手里拿起手机看今晚的加班通知，空格或「收起手机」放下。怪果时头发碰果子、牌的问题修了（十个道具头发最多 4.3 mm）。手机横屏：面板改成顶上一行，不挡脸；下班打卡单放在挡得少的一边。四把桌边椅子加了很淡的冷色轮廓（画面亮度只多 0.1%），空椅子转动看得出了。老周喝水不再碰桌。排行榜测试是测试本身错了（共用了之前的账号），已改。图 `captures/wip/game/round_j/`（`hud_sheet.jpg`、`chairs_sheet.jpg`、`07d2_my_notice.png`）。还不够：强哥原始人装接老板电话点头时领口碰手机 5.0 到 5.5 mm（早上是 1.9，原因没找到）；手机上的拇指 3.8 到 4.3 mm。
   - **K 轮已验收（12 月 22 日，对局）**，服务端没改，tsc 两边 0。
     - **可切换的 2D 牌扇**（计划里定的「手机保留可切换的 2D 牌扇」）：自己的手牌平铺在底部左侧，用的是桌上同一套牌面（英文版也是中文牌面）；点选和桌上的牌走同一套逻辑（混战或碎纸机只能选 1 张、恶魔牌单出、别人回合可以先选）；选中的牌抬高、蓝边；方向键还能用；放牌后变成三张牌背加张数，点一下举起来。牌扇模式下第一人称的 3D 手牌藏起来，只有出牌那一下出现，那只手搭在桌边。手机默认开、电脑默认关，浏览器记住（`ol_flat_hand`）；手机上菜单按钮旁有个小开关，对局菜单和主菜单设置里有「平铺手牌」一行；骰子模式不显示；对局中切换不丢已选的牌。844×390 中英、骰子、1366×768 开和关，`v2_hud` 都是 0 个问题；经典、恶魔、混战、道具赛都打过。
     - 自己出局垮下去那 3.7 秒，顶上状态栏和角落按钮淡出，不再挡脸。
     - 骰子模式自己出局：之前根本没有加班通知手机，补上了（骰子桌上没手机，通知时临时拿出来）；「收起手机」提示不再被骰子提示吞掉。
     - 图 `captures/wip/game/round_k/`（`fan_sheet.jpg`、`dice_sheet.jpg`、`fan_844.jpg`、`fan_844_down.jpg`、`fan_1366.jpg`、`dice_notice.jpg`）。
     - 还不够：只在 Chromium 里模拟过触屏，没上真手机、Firefox、Safari；恶魔模式那局没抽到恶魔牌（代码同一条路）；电脑上开牌扇时聊天面板会盖住左边几张牌；偶尔有一条别人的话压在那人自己手牌上（J 轮就有）。
     - **强哥老板来电领口碰手机：不是退步，结案。** 脸代理在自己的端口上把 11:46 的 `faces.ts`/`Character.ts` 和现在的各跑两次：老代码 4.1 到 5.4 mm，新代码 4.8 到 5.4 mm，同一版本两次之间就差 1.3 mm；11:53 的身体解码后除贴图外逐字节相同。早上的 1.9 是一次运气好的测量。我自己让强哥坐到能看见的座位拍了来电那 0.6 秒（`round_k/boss_call_seat1.jpg`，这次 3.6 mm）：碰到的是手机下沿和领口，在胡子和手后面，看不出。
   - **L 轮已验收（12 月 22 日，对局）**，服务端改了节奏常数（两边），8787 已重启。
     - 手机怼进镜头：是翻牌时自己镜头往前探（`Performer.leanIn`）穿过举着的通知手机；手机举着时不探、快进时不探。
     - 通知手机 9 秒后自己放下（点一下或空格立刻放下）。
     - 人全出局后真快进：AI 节奏 1/16、停留 1/5，客户端桌面和三个 AI 动画快 3.3 倍，自己座位正常速度、不嘀咕；动画一个不跳。从出局到结算单：我那局 315 秒，现在同类大约 70 秒（模拟中位数 172 秒降到 41 秒）。
     - AI 行为对照文件只重新生成了时间：28 局里出牌、目标、道具、查手机、输赢、桌面状态全部一致，6 局在玩家出局后的时间和表情/台词/嘀咕时机变了（我自己核对：两份逐局导出与新旧文件哈希一致，对比脚本 `scratchpad/pace/golddiff.mjs`）。
     - 出局后的选择：通知放下后操作栏出现「多看一会」（空格）和「先去加班」（L），提示「多看一会，还是先去加班？加班费这局结完照样到账」；英文 "Watch a bit" / "Off to work"。选了多看一会，「先去加班」仍留在栏里，菜单里也有。离场两个服务器本来就安全（座位保留、结束时照样结算），新加端到端检查「出局后离场」：15 加班费、-8 分、场次 +1、排行榜一致。离场后菜单每 5 秒查一次账，结完自动更新（1000 分 / 300 → 992 分 / 315）。
     - 小修：牌扇宽度不再随提示变；电脑上开聊天面板时牌扇让到右边；平铺模式出牌时左手不再抬起。
     - 检查（我自己复跑）：tsc 两边 0，go vet / go test 通过。做的人跑过：端到端 25/25、AI 行为、压力 400/400、AI 难度 1,008,000 局。
     - 图 `captures/wip/game/round_l/`（我看了 `out_choice_844en/844zh/1366zh`、`watching_844en`、`lens_phone_up_reveal_844`、`fan_talk_open_1366`、`leave_then_paid_1366zh_sheet`）。
     - 还不够：骰子模式有一次点「收起手机」没反应（9.6 秒自己放下了），没复现出来；手机横屏中文经典模式的选择画面没有最终版截图；手机上出一张牌后牌扇宽度还会变一次；快进时配音会不会叠在一起没人听过；离场后结算到账时没有提示，只是数字变了。
   - **M 轮已验收（12 月 22 日傍晚，对局）**，只改客户端，服务端没动（8787 不用重启）。
     - 离场后到账提示：那局结完时菜单弹一条「上一局结完了：加班费 +15，积分 -8」（英文 "Last match settled: pay +15, points -8"），样式同菜单的错误提示，点一下关，开新局也清掉；到账前已经开了新局就不弹。`App.tsx` 的 `paid`，`menu/Menu.tsx`、`menu/menu.css`。
     - 骰子模式「收起手机」点了没反应：30 次没复现（844 触屏 12 次、1366 鼠标 12 次、先选多看一会再来通知 6 次；点击时间 0 到 4 秒），每次都立刻放下，点击都到了处理函数、中心没被盖住。没改代码；原来可能的路径（选择先于通知出现）现在要通知晚 25 秒以上才可能。
     - 手机牌扇宽度：按整局里操作栏、道具、便条到过的最远处留位，触屏从第一手就预留便条的位置；844 三整局里每种张数只有一个宽度（5、4 张 223 px，3 张 208 px）。电脑上便条位置是学出来的，第一次出现时可能窄一下（1366 下没遇到）。
     - 台词压在自己手牌上（"plates flake"）：只在手机上开聊天栏时出现，聊天栏把所有人的台词往下压，左边邻座和对面的台词落到自己手牌上。`plates.ts` 改成台词永远不盖说话人自己的手牌：能往上让就让，让不开就暂时不显示（聊天记录里还有）；`match.ts` 把每个座位的手牌交给它。检查：开聊天栏 192 次采样，压牌从 38 次到 0，隐藏 13 次；关聊天栏 0 / 0。
     - 补图 `out_choice_844zh_classic.jpg`、`watching_844zh_classic.jpg`、`out_844zh_classic_sheet.jpg`。
     - 检查（我自己复跑）：tsc 两边 0；最后一轮验收后 shared/worker/go-server 没有新改动。字体检查全有（做的人跑的）。
     - 图 `captures/wip/game/round_m/`（我看了 `paid_notice_menu_1366zh`、`paid_notice_menu_844en`、`out_choice_844zh_classic`、`watching_844zh_classic`、`plates_talk_open_before_844`、`plates_talk_open_after_844`）。
     - 还不够：没有脚本真正点关过到账提示（两次跑都没走到离场）；开聊天栏时台词有时被藏起来而不是显示；骰子那次没反应仍没解释；快进时配音叠不叠没人听过。
   - **登录/注册改成二级弹窗：已验收（12 月 23 日，用户说原来不明显、交互晕；小代理约 10 分钟）**。首页只剩两个按钮：蓝色「打卡上班」（Enter）和「办理入职」，服务器一行小字在下面。点开是居中弹窗，背景压暗：标题就是两个标签页（打卡上班 / 办理入职），账号、密码带标签，一行提示（注册时是规则，出错时变红），提交按钮，× 和 Esc 关。键盘：Enter 打开并聚焦账号，Tab 在弹窗内循环，左右切标签，Esc 只关弹窗；忙时显示「稍等」。触屏不自动聚焦，844 下两个框并排、弹窗 178 px 高，模拟 200 px 键盘时框不被挡。文件 `menu/SignIn.tsx`（重写，portal 到 `.mn`）、`menu/menu.css`、`Menu.tsx` 一行；`scripts/capture/first_match.mjs` 改成走弹窗（真注册一次成功）。图 `captures/wip/menu/signin_dialog/`（四张我都看了）。tsc 两边 0。还不够：没上真手机；手机上服务器那行偏暗、折成两行；captures/wip 里旧的菜单截图脚本还找旧登录条。
   - **「续命」罐子上条纹一直闪：已修（12 月 23 日，用户报的，小代理约 6 分钟）**。是深度冲突：罐子金属车削体在罐身中段有一圈和标签同半径的壁，两层抢同一批像素，金属条纹在字上爬。改成中段金属缩进标签里 0.5 mm（`tableProps.ts` `createCan` 两个点），外观不变；带盖咖啡杯本来不闪。每帧亮度变化：菜单 3.3 → 0.3，座位 4.4 → 0.4（对面那罐 5.2 → 0.2）。图 `captures/wip/room/cup_flicker/`（我看了座位的前后六帧条）。tsc client 0。做的人另外注意到：镜头不动时物体轮廓也有几像素的变化，可能是镜头的呼吸晃动，没查。
   - **一局时长已验收（12 月 22 日晚，小代理约 11 分钟）**，两边服务端都改了，8787 已重启（任务 `b66fr8zyd`，存档不变）。
     - AI 想的时间（下限到上限）：出牌 10–28 → 5–16 秒，质疑 3.5–22 → 2.5–12，查手机 4.5–20 → 3–11，选人 3–11 → 2–7，道具 4–13 → 2.5–8；超过下限的部分再乘 0.6。想多久仍是破绽：实习生说谎平均 10.7 秒、出真牌 6.1 秒（原来 19.8 和 12.1），最高档 6.7 和 6.6。动作的随机数按旧时间排好再压缩（`BOT_LAYOUT_LIMITS`），所以打法不变。
     - 嘀咕、旁观者的话、小动作、“你好慢”都按比例提前；新一轮那句话的概率 0.38 → 0.3。
     - 一局时长（模拟真实节奏，一个人约 8 秒一手加 3 个 AI，中位 / 九成分位，分钟）：经典 12.6/24.4 → 9.0/17.5，恶魔 13.2/23.2 → 9.4/16.1，混乱 12.7/22.1 → 9.0/15.4，道具 13.2/23.0 → 9.9/16.5，骰子 7.6/11.5 → 5.3/7.9；四个 AI 经典 18.1/29.1 → 11.0/17.5。九成分位仍超 15 分钟：剩下的是局数的波动、人自己的时间和翻牌（4.2 秒）、查手机结果（3–4.3 秒）、发牌（3.4 秒）这些停顿，它们跟客户端动画绑着，这次没动。人早早出局时最短 3–4 分钟（剩下的快进）。
     - AI 行为对照文件：重新生成前 28 局每一步都一致，只有时间和嘀咕变了；另外 3000 局新旧代码对比也一致。
     - 检查（我自己复跑）：tsc 两边 0，go vet、go test engine 通过，`test_bot_behaviour` 全过。
     - 文件：`shared/botPersona.ts`、`shared/botBehavior.ts`、`go-server/internal/engine/bot_persona.go`、`bot_behavior.go`、`bot_behavior_test.go`、`testdata/bot_golden.json`、`scripts/test_bot_behaviour.mjs`、`docs/redesign/ai-behaviour.md`。
   - **英文牌面已验收（12 月 22 日晚，小代理约 10 分钟）**：英文界面下牌面用界面里的叫法 CONTRACT / INVOICE / DOSSIER / WILD / TRAP / PICK / ALL-IN，角上竖排，画里的字和底部小句也是英文；中文牌面不变。切换语言只能在菜单里，切了桌上的 3D 牌立即重画，手机平铺手牌下一次发牌时更新。文件 `tableProps.ts`、`stage/game/fan.ts`、`stage/game/index.ts`（`setLang`）、`App.tsx`。图 `captures/wip/game/cards_en/`（我看了 1366 英文手牌和 844 平铺）。tsc client 0。还不够：手机平铺牌只有约 110 px 高，角上的字偏小；合同牌底部名字条压到笔尖一点；牌背两种语言都是「下班别走」。
   - **N 轮（12 月 22 日晚，对局）：用户嫌一个子代理跑了 2 小时 32 分钟、检查太重，提前收尾；之后按 `docs/redesign/dev-principles.md` 一件事一个小代理。** 只改客户端，服务端没动。
     - 到账提示：真实一局 `v2_match --lose --leave`（844 英文）离场 18 秒后到账，提示点一下就关（`round_n/paid_notice_before_tap_844en.jpg`、`paid_notice_after_tap_844en.jpg`，我看了）。
     - 快进时配音：1366 中文 78 秒 6 句、844 英文 70 秒 3 句，0 重叠、0 截断，一次只一个人说话本来就是这么设计的；`voices.ts` 加了每句的日志，`v2_match` 统计重叠。
     - 弱机器（CPU 降速 4 倍）：p95 33.5 ms（1366 中位 33.3，844 中位 16.8），发牌和查手机 p95 50 ms；超过 1 秒的长帧只在搭桌时（加载模型）；对局中最长 117 ms。最大开销是 three 的渲染 60%（uniform 上传 37%、阴影 18.5%）、摆手 22%。改了：降分辨率没用时（`quality.ts` 的 `cpuBound`）灯的阴影隔一帧画一次（`Stage.ts`），快机器不变。之后小代理做了开关对比（1366，开局一段，约 14 分钟做完）：4 倍时帧时间 p95 都是 50 ms（每帧工作量只降约 3%，没跨过刷新档）；6 倍时 p95 从 100 降到 83 ms、中位数从 66.6 降到 50.1 ms，所以保留。不降速时 `cpuBound` 一直是 false，帧时间 16.7 / 16.8 ms，快机器不受影响。代价是影子晚一帧（6 倍时 1/15 秒），影子不会和手脱开（`captures/wip/game/weak/shadow_lag_{on,off}_tap_table.jpg`，我看了）。测试开关 `v2_match --cpubound on|off`，只在开发版生效。
     - 台词不盖自己手牌：现在会试往上、另一边、旁边、头顶，不盖脸、不盖别人的台词。六对对局：被藏 78/87（没降），盖到别人台词 22 → 0，盖自己手牌 0/0。剩下藏起来的主要是对面那人，被两边邻座的话和聊天栏夹住。
     - 查手机拇指：放手时手抬 12 mm、路上高 2 cm 再落下，节拍不变；三个座位 2.5/4.0/2.6 mm → 无/0/无，屏蔽器、老板来电也都 ≤0.3 mm；`stage_clip --only phone,sip,point` 0 失败（`round_n/phone_thumb_after_435.jpg`，我看了）。
     - 检查（我自己复跑）：tsc 两边 0。
     - 文件：`client/src/audio/voices.ts`、`stage/game/plates.ts`、`stage/Performer.ts`、`stage/Stage.ts`、`stage/quality.ts`、`scripts/capture/v2_match.mjs`（`--lose`、`--throttle`、`--pace`）。
   - **装扮小修一轮（12 月 22 日傍晚）：四项都没修成，已发布的东西一个字节没变**（网页目录与备份 `.tools/backup/outfits_dec22_small/` 逐字节相同，接触检查通过，tsc 0）。
     - 小唐名流手套虎口：出牌时拉长 1.97 倍（右手拇指根 6 到 7 条边），试了四种刷权重都压不下去。原因是游戏出牌时拇指中节弯得很深，虎口只有 15 mm 宽，手套就是皮肤表面本身。座位上看不出。
     - 阿杰原始人袖子：拍桌时 1.62 到 1.66 倍，腋下 1 到 2 条长边（26、42 mm），已经有 48 轮模糊；再模糊反而 2.2 倍。毛皮背心挡着。
     - 查手机拇指：不是举着时（离屏幕 19 到 22 mm），是放回手机后右手回原位途中拇指压在手机背上，2.6 到 4 mm。修法在 `Performer.ts`，已转给对局接入（N 轮第 5 项）。
     - 老周 cos 领角：试了领角压低 4 mm、抹平领口凸点，look_seat 的 1 到 2 mm 小缺口还在，保留 14:20 的构建，脖子没动。
     - 收尾：`captures/characters/lao_zhou.cos` 按正式规格重建（4,408 三角面，姿势检查 0 失败），导出到临时目录与正式 `outfits/cos` 逐字节相同；顺手修了 `client/public/models/v2/lao_zhou/manifest.json` 里试验留下的 cos 大小（525,385 → 525,285，我核对过文件夹合计），旧文件存 `.tools/backup/outfits_dec22_small/web/lao_zhou_manifest_before_cleanup.json`；删了试验留下的 `character.blend1`。
     - 图 `captures/outfits/p4/small/`（我看了 `1_2_glove_and_sleeve_as_is.jpg`、`3_phone_thumb_as_is.jpg`），说明在 `docs/redesign/handoff/outfits.md` 的 "Small round"。
   - **我自己的手机全程一局（12 月 22 日下午，844×390 触屏，平铺手牌开）**：379 秒，0 个问题，帧时间中位 3.22 ms。第 2 轮我就出局，之后看了 310 秒（13 轮）。发现：加班通知手机举着一直不放下（整个界面都藏着）；出局期间两次手机和拇指怼满镜头（`t0101`、`t0161`）；「快进中」其实每 4 到 7 秒才出一手；出局提示「等他们打完，加班费才到账」等于逼人干等。图 `captures/wip/game/full_k/`。已交给 L 轮。**用户决定（12 月 22 日）：出局后由玩家手动选择继续观战或离场，两个都行，不自动替他选；离场不影响加班费和积分。按钮文字用户定为「多看一会」和「先去加班」。** L 轮的快进改了 AI 节奏常数，AI 行为对照文件（bot golden）只重新生成时间和嘀咕，决定不变（我批准的，交回时要核对逐项对比）。
   - **老周 cos 脖子两侧的黑锯齿、托尼 cos 袖口尖角已验收（12 月 22 日，装扮）**。老周：不是拉链齿，是 T 恤领口两角爬上了脖子 5 到 14 mm、罗纹全挤在两个角上、翻领顶端露头；`suits.py` 的 `biker4` 改成领口等高、罗纹只走中间 40 mm、翻领从低三个点起，脖子处的穿插从 8590 降到 2810，座位距离看设计不变，只剩 look_seat 时领角一两毫米的小缺口。托尼：`build_character.py` 的 `press_sleeves` 加了可选的 `turn`/`even`（只有 tony.cos 用，别的套装构建结果不变），袖口离手腕从 20 到 31 mm 收到 4 到 10 mm，自己视角里的尖角没了；五项风险都查过，四组阵容穿模检查通过。图 `captures/outfits/p4/collar/`（我看了 `lao_zhou_cos_seat2_teeth_before_after.jpg`、`lao_zhou_cos_seat2_body_before_after.jpg`、`tony_cos_hem_own_view_before_after.jpg`），备份 `.tools/backup/outfits_dec22_sleeves/`。
   - 自己座位第一人称的袖口已验收（12 月 22 日，装扮）：薇薇安手腕的白色锯齿是袖口下被藏起来的手部皮肤（手在袖子里转，露出洞）；规则改成带手部权重的皮肤永远不藏（`build_character.py` 的 `open_cuffs`，装扮自己的 `fit.py` 也一样）。可可的长袖口、托尼 cos 的衬衫袖口也修了。32 套在自己座位上都查过，图 `captures/outfits/p4/cuffs/wrists_before_after.jpg`、`own_view/phone_32_after.jpg`，备份 `.tools/backup/outfits_dec22_cuffs/`。还剩：托尼 cos 外套下摆一小角（动共享脚本才能去）。
   - 手和出局表情已验收（12 月 22 日，脸）：手上的红线是网页那一步自己画的掌纹、指节皱纹和指甲圈，改成宽而淡的弯折阴影，八个人只换了 `body.glb`；疲惫、挨打、生气、害怕这些皱眉表情会压掉角色自带的笑、酒窝和张嘴（`faces.ts`、`Character.ts`），托尼 cos、强哥名流等都不再笑。图 `captures/wip/faces/dec22/hands/`（`hands_before_after.jpg`、`side.jpg`、`stuck_tony.jpg`、`stuck_more.jpg`），备份 `.tools/backup/hands_dec22/`。
   - 老周 cos 领口（12 月 22 日，装扮）：皮肤穿出已修（夹克领子后移、翻领放低压平、新 `kit.keep_off_neck` 让领口离开脖子 4 mm，测量的穿出从 13140 处降到 0），共用领口的其他套装都看过不用改。图 `captures/outfits/p4/collar/`，备份 `.tools/backup/outfits_dec22_collar/`。还在做：对面座位看到脖子两侧还有几处黑色锯齿状的小块（可能是拉链齿或包边），再收一下；托尼 cos 袖子下摆的尖角，用一个只给托尼 cos 的新开关处理（共用脚本默认不变）。
   - 嘀咕台词已验收（12 月 22 日，声音 `af00caa039b0aab8b`）：八个人各 5 句想牌、2 句看手机，中英文共 112 句，各用自己的 A 声音录得更低更慢，比正常说话轻 9 dB；对局线已接进去（想牌 7 到 12 秒时、看手机 2.6 到 4.2 秒时，有一定概率）。语音包增加约 0.8 MB。`captures/review/lines.html` 每人多两组可划掉。托尼的中文想牌 1、2、3、5 句当时录音服务拒绝，12 月 22 日 14:18 重跑 `record.py` 补上了，`record.py --check` 全部通过（嘀咕现在八个人都有声音）。
   - 装扮四处小修已验收（12 月 22 日）：强哥的帽子往后推了 15 度，三套衣服从对面都看得见眼睛；可可四套衣服的镜框上移 5 mm，低头看牌时瞳孔露在镜片里；小唐的短手套褶子移到手腕上方，去掉了会变成锯齿的缝线（右手虎口在出牌、拿手机时仍略超检查上限）；阿杰原始人袖子的腋下接缝闭合（只在拍桌时一处边略超）。接触检查全部通过，帧时间在误差内。前后对比图 `captures/outfits/p4/leftovers/`，备份 `.tools/backup/outfits_dec22_leftovers/`（有 README）。
2. 脸：已转正，这条线收工；只剩上面两处小事。
3. 装扮线：收工。
4. 语音。
5. 用户同意后删掉旧画面和旧界面，清理中间文件，安静的机器上量帧时间。

## 等用户决定的
- **12 月 22 日晚用户已定：**
  - 英文界面的牌面也改成英文（只改牌面，标语和海报不动）。
  - 一局时长按 5 到 15 分钟来（用户参照同类游戏）：AI 出牌的下限 10 秒和上限 28 秒都要降。
  - 装扮名字、角色戏仿名、七个软件的戏仿名就用现在游戏里的那套，定稿（`client/src/menu/wardrobe.ts` 和 `docs/redesign/outfits.md` 一致，我核对过）。
  - 提交到 `frontend-overhaul`：已提交 `f43c8eb`（1899 个文件，只提交没推送；`.gitignore` 加了 `__pycache__/`、`*.pyc`）。
  - 别的浏览器（Firefox、Safari）不单独测。
- 八个人的配音选 A 还是 B，划掉不要的台词（`captures/review/lines.html`）。
- 音效有没有要换的（`captures/review/sounds.html`）。
- 旧版界面和旧模型能不能删（现在用 `?old` 还能进）。
- 旧角色 ID 的映射，还是存档重置。

## 常用命令
- **线上**：前端 https://office-cards.pages.dev （Pages 项目 `office-cards`），后端 https://office-cards-api.oc-d835e95c.workers.dev （Worker `office-cards-api`）。12 月 23 日第一次部署成功，当时账号存在 MasterStoreDO（里面只有 `live_*`、`probe_*`、`aff`、`afff` 这些测试账号，全是 1000 分 0 胜）。
- **用户随后定：用 D1、按标准化部署。** 已改成 wrangler 标准做法：`wrangler.toml` 顶部就是线上 Worker（`office-cards-api`、D1 `office-cards-db`、`ALLOWED_ORIGINS` 含 `https://office-cards.pages.dev`）；前端找后端的地址在 `client/.env.live`（只有 `vite build --mode live` 读，本地构建和测试不受影响，我核对过）；`npm run deploy` = `db:migrate:remote` → `deploy:api`（`wrangler deploy`）→ `deploy:web`（`vite build --mode live` + `wrangler pages deploy dist/client --project-name office-cards --branch main`）。wrangler 自己读根目录 `.env`（`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN`，git 忽略，我不读）。删了自写的 `scripts/deploy_cloudflare.mjs`、旧的 `scripts/deploy_office_cards_live.mjs`（伪装 Google 爬虫 UA、每次换 GAME_SECRET）和 `client/wrangler.toml`（Workers Assets 的旧前端配置）；`scripts/deploy_check.sh`、README 第 10 节已跟着改。
- **D1 已启用并按标准方式部署（12 月 23 日）**：用户给令牌加了 D1 权限后，`wrangler d1 create office-cards-db`（APAC，id 已写进 `wrangler.toml`），`npm run deploy` 跑通（建表、`wrangler deploy`、`wrangler pages deploy`）。线上 Worker 版本绑定：DB = 新 D1、三个 Durable Object、AUTH_LIMITER、GAME_SECRET（保留原来的）；不再绑 MasterStoreDO（类还在代码里导出，旧测试账号留在里面不用）。部署后我查过：健康检查、跨域、D1 九张表、排行榜为空（新库，部署后约 1 分钟生效）；在线上注册 → 登录 → 读资料（300 加班费、1000 分）都正常，测试账号已从 D1 删掉（剩 0 个）。部署用的构建现在输出到 `dist/live`（`--outDir ../dist/live`），本地测试用的 `dist/client` 不会被换成连线上后端的版本。
- **浏览器只通过 `scripts/capture/chrome.mjs` 的 `launchChrome()` 启动**（用户 12 月 22 日要求）：每次新建临时 Chrome 配置会在本机反复触发 LogonUser("")，所以所有脚本都连到一个常驻的无头 Chrome（每组启动参数一个，配置目录固定在 `.tools/chrome/<key>/profile`，Local State 保留）。`newContext()` 仍是全新的、互不相通，`browser.close()` 只关自己的页面。项目里 149 个脚本已全部换过。`node scripts/capture/chrome.mjs --list` 查看、`--stop` 停掉。
- 开发服务器：`npx vite --config vite.config.ts --port 5173 --strictPort`（只开一个）。
- 页面：`/?stage&cast=lao_zhou,vivian,a_jie,wang_jie`（加 `&dev`、`&legs=…`、`&heels=…`、`&nohud`、`&acts`），`/?studio&cast=…&light=soft|table|pool`，`/?content`。第二组角色：`tony,qiang_ge,keke,xiao_tang`。
- 类型检查：`npx tsc -p tsconfig.client.json`，**现在应为 0 行、退出码 0**（以前的 125 行只是少配了 `@shared` 路径，12 月 21 日已补）。`npx tsc -p tsconfig.worker.json` 也应为 0 行。构建：`npx vite build --config vite.config.ts`。
- 检查脚本：`node scripts/capture/stage_clip.mjs [--cast …]`、`node scripts/capture/stage_acts.mjs`、`node scripts/test_browser_e2e.mjs`、`node scripts/test_ai_difficulty.mjs`、`node scripts/test_engine_stress.mjs`、`node scripts/test_backend_e2e.mjs`。
- 一局带截图的对局：`node scripts/capture/v2_match.mjs --out captures/wip/game/<名字>`（先起第 5 节的两个服务）。
- 角色构建和优化：见记忆里的 `local-toolchain-who-stays-tonight.md` 和 `docs/redesign/handoff/faces.md`。
- 参考图（只看不用）：`.tools/dl/ref_sims/`、`ref_office/`、`ref_mascots/`、`ref_meme/`。

## 跑检查用的本地服务
- **要真的开局，得有游戏服务**：`node scripts/e2e_local_server.mjs --port 8787 --db D:/git-project/idea_zone/who-stays-tonight/.tools/play/play.sqlite`（存档留在 `.tools/play/`），然后开 `http://localhost:5175`。服务端代码改过就要重启它。
- 5173 是大家共用的，谁保存文件页面就刷新，长检查会被打断（日志里的 `retry: Execution context was destroyed`）。跑 `stage_clip.mjs`、`stage_acts.mjs`、帧时间这类检查用不自动刷新的那个：`npx vite --config scripts/capture/vite.still.config.ts`，地址 `http://localhost:5175`，脚本加 `--url http://localhost:5175`。
- `stage_clip.mjs` 可以按动作拆开同时跑：`--only rest,lower,raise,play,slam`、`--only phone,sip,point`、`--only win,lose,rest`。

## 本会话内的子代理编号（换会话后失效，届时按上面的状态重新派）
在跑：无。文案优化一轮做完（6 块共 232 条，汇总 `docs/redesign/copy/README.md`），未提交，等用户看。
已收工：登录弹窗 `a61160884c2f68229`、罐子闪烁 `a81c9294265c08927`、一局时长 `a3c8f4a4a50c3687d`、英文牌面 `a6acd17acad181e2b`、弱机器阴影对比 `a20f565b4ef11eb1c`、对局接入 `a1a429baabdff4c15`（N 轮，提前收尾，已停）、装扮 `a175fac67154b1b25`（小修一轮＋老周 cos 中间文件收尾）、脸 `afddd2756807392d4`（老板来电二分：不是退步）、声音 `af00caa039b0aab8b`、头发 `a4008004422cf7507`。

# 《下班别走》人物基底与修脸流程

**建议沿用 MakeHuman 的 hm08 基网格，在 Blender 里用 MPFB 2 改角色。** 当前的服装遮罩、妆面和表情都依赖这张网格。眼神僵硬、笑容夸张可以通过局部重雕和表情调整解决，不必为此重做 24 套换装。

## 看成品

本次交付在工作区的 `captures/review/face-repair/`，双击 [index.html](../../captures/review/face-repair/index.html) 即可离线切换同机位对比。先看薇薇安获胜时的眼角、上唇和牙齿，再看小唐静止时的眼白和下颌。对比图用的是游戏里的灯光；蓝底肖像是 Blender 的 Cycles 渲染，两者光照不同。

- `blender/<id>.blend`：每人一份可编辑工程，含默认服装和内嵌贴图。选中 **Head → 对象数据属性 → 形态键**，试调 `mouthSmileLeft`、`jawOpen` 或 `eyeBlinkLeft`。牙齿和舌头跟随相应的头部键。在大纲视图显示 **Rig** 后可摆姿势；按 **F12** 渲染。
- 游戏直接读取 `client/public/models/v2/<id>/body.glb` 和同目录的 `manifest.json`。更衣室、联系人和排名的静态头像在 `client/src/menu/photos/<id>.webp`。
- `captures/` 不进 Git。要给美术同事转交工程和肖像，使用 `captures/review/face-repair/Blender-Cast.zip`。只有仓库时，可以按下文从游戏模型生成工程。

## 哪些现成基底值得用

| 路线 | 适用情形 | 接入和授权 |
| --- | --- | --- |
| **[MakeHuman / MPFB 2](https://static.makehumancommunity.org/mpfb.html)** | 本作和后续同风格角色。用 [targets](https://static.makehumancommunity.org/mpfb/docs/assets/concept_targets.html) 调比例，再雕局部，保留顶点身份。 | [核心网格、形态和皮肤为 CC0](https://static.makehumancommunity.org/about/license.html)，[可用于闭源项目](https://static.makehumancommunity.org/mpfb/faq/use_in_closed_source.html)。插件代码和模型资产的授权不同。社区发型、服装需逐件核对，见[现有资产清单](asset-credits.md#characters)。 |
| [Character Creator + Blender Tools](https://www.reallusion.com/character-creator/blender.html) | 新开一条偏写实、需要成熟面部绑定与往返编辑的付费路线。 | 需要重新适配骨骼、表情键、服装与材质。先按[组件授权](https://www.reallusion.com/license/content.html)核对商业游戏、多角色复用、分发方式和 Standard / Extended；只供内部流程的 iContent 不适合直接导出游戏资产。 |
| [VRoid Studio](https://vroid.com/en/studio) | 确定改成二次元风格时，先做一人样片。可用 [VRM Add-on](https://github.com/saturday06/VRM-Addon-for-Blender) 导入 Blender。 | 要重做本作的表情映射、材质与换装。按[官方使用指引](https://vroid.com/en/studio/guidelines)，无特殊条款的预设通常可商用和跨软件编辑；样例、限定素材和他人贴图另查。 |
| [CharMorph](https://github.com/Upliner/CharMorph) | 在 Blender 里试其他体型库和 Rigify 绑定。 | 资产库不能一概按 CC0 处理。例如 [mb_female](https://github.com/Upliner/CharMorph-db/blob/master/characters/mb_female/license.txt) 标有 AGPLv3，[Antonia](https://github.com/Upliner/CharMorph-db/blob/master/characters/antonia/license.txt) 有单独修订的署名条款。 |

本次没有引入外部角色模型。若要验证新框架，先用一个同时戴眼镜、会说话且有换装的角色（如可可）测试：眼睑能否闭合、转头时镜框是否贴合、换装后能否还原，最后在牌桌灯下对比。

## 按问题找修改位置

- **静止时像瞪眼、嘟嘴**：在 Blender 里围绕原眼球中心一起调整眼球、眼睑和睫毛；收回过突的嘴唇，放宽嘴角和下颌，调整面颊支撑。每人分别设定幅度，见 [refine_face.py](../../pipeline/blender/refine_face.py) 的 `SCULPT`。
- **灯下瞳孔像玻璃、下颌有亮边**：在 [face_paint.mjs](../../pipeline/tools/face_paint.mjs) 调虹膜和眼神光，在 [Character.ts](../../client/src/stage/Character.ts) 减弱眼球的第二道反光、修正双面睫毛材质引起的轮廓反光。房间灯光不变。
- **表情像同一张面具**：在 [faces.ts](../../client/src/stage/faces.ts) 的 `VICTORY` 调个人笑容，`FaceLife` 控制眨眼和说话。譬如薇薇安抿嘴笑，阿杰稍偏一边，强哥开口大笑。牌桌和试衣间使用同一套表情参数。

## 再次编辑

在仓库根目录使用已有 Node 依赖和 Blender（本次为 4.5.18 LTS）。以下是 Linux 命令，`BLENDER` 可指向可执行文件；已在 PATH 中时可省略。遵守项目的 Instabox 执行规则。

**从当前成品生成可编辑工程**：无需 MPFB 插件。目标文件已存在时会拒绝覆盖，另选空目录即可。可在末尾追加其他人物目录。

```sh
BLENDER=/path/to/blender node pipeline/tools/refine_face.mjs \
  --blend-dir captures/review/another-take client/public/models/v2/vivian
```

**要改游戏里的脸**：修改上面的雕刻参数或形态键。本机的 `captures/wip/sculpt-codex/pre-sculpt-game.tar.gz` 保留了修复前的八组 `body.glb`、`manifest.json` 和头像。只想重试雕刻时，将备份解到独立目录，取其中一组身体与清单作为下文第二步的输入即可。备份不含未变动的服装和头发。

**要改体型或服装**：先在 `pipeline/characters/<id>.json` 调 `macro` 和 `targets`，再走原有 MPFB [人物构建流程](handoff/faces.md)。以下从已有的原始角色导出目录起，在独立目录工作：

```sh
node pipeline/tools/optimize_glb.mjs captures/characters/vivian captures/wip/new-vivian
BLENDER=/path/to/blender node pipeline/tools/refine_face.mjs captures/wip/new-vivian
```

第二步只对未精修的 Web 版执行一次；脚本会拒绝在已雕刻的版本上叠加。它让 Blender 编辑 Basis、眼球和表情形态，回填位移与法线差值并更新眼睑参数和文件大小。**不要从展示用的 .blend 直接导出并覆盖游戏 GLB**：普通导出可能重排顶点，破坏 `_VID` 的换装遮罩、头颈接缝和压缩坐标。改动基网格、UV、妆面布局或衣物时，还要重新适配对应的套装。

## 本轮验证 · 2026-12-29

- 八名角色的 55 根身体骨骼、52 个游戏表情键、原顶点编号和三角索引保留；每人头颈相接的 59 个顶点位置、基础法线未变。八个 `body.glb` 合计从 5,079,092 增至 6,335,168 字节，主要增加表情法线，让闭眼和微笑时的受光跟随形体。
- 游戏内检查了眨眼、说话、不同的获胜笑容，逐一试穿并还原 `cos`、`socialite`、`cave` 共 24 套。八份 Blender 工程均已重新打开，检查贴图、绑定与嘴部驱动，并实际渲染。
- Client、Worker 分别通过 TypeScript 类型检查；`npm run build:web` 通过。构建产物中确认八名人物、24 套换装引用和八张 200 × 240 头像齐全。

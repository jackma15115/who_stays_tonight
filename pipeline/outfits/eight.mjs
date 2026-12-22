//   node pipeline/outfits/eight.mjs <cave|socialite|cos|usual> <out.jpg>: the eight sets of one line, front and three-quarter, from the official seated pictures
import sharp from 'sharp';
const [kind, out] = process.argv.slice(2);
const who = [['vivian', '薇薇安'], ['xiao_tang', '小唐'], ['wang_jie', '王姐'], ['keke', '可可'], ['lao_zhou', '老周'], ['a_jie', '阿杰'], ['tony', '托尼'], ['qiang_ge', '强哥']];
const names = { cave: ['原始人事部', '史前实习生', '母系社会', '壁画第八稿', '原始股东', '刀耕火种', '原始方法论', '山洞物业'], socialite: ['年会红毯', '第一次年会', '老钱', '开幕酒会', '酒窖主人', '期权兑现', '甲方买单', '拆迁到账'], cos: ['双子座经理', '深度摸鱼', '白金会员', '今日额度已用完', '显卡管够', '二十件灰T', '猛男发布会', 'Out-RAM-an'], usual: [] }; // the usual clothes have no name
const list = [];
for (const [i, [id, name]] of who.entries()) {
  const file = `captures/outfits/p4/${id}_${kind}_seated.jpg`;
  const cells = [];
  for (const v of [0, 1]) cells.push(await sharp(file).extract({ left: 760 * v + 60, top: 0, width: 640, height: 1000 }).resize(480, 750).toBuffer());
  const [left, top] = [(i % 4) * 968, Math.floor(i / 4) * 758];
  cells.forEach((input, v) => list.push({ input, left: left + 480 * v, top }));
  const title = names[kind][i];
  list.push({ input: Buffer.from(`<svg width="700" height="50"><text x="14" y="36" font-family="Microsoft YaHei" font-size="28" fill="#15161a">${name}${title ? `「${title}」` : ''}</text></svg>`), left, top });
}
await sharp({ create: { width: 968 * 4 - 8, height: 758 * 2 - 8, channels: 3, background: '#33353c' } }).composite(list).jpeg({ quality: 90 }).toFile(out);

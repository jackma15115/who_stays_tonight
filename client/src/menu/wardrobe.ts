import { CHARACTERS, getOutfitsForCharacter, type CharacterDef } from '../../../shared/catalog.ts';
import type { UserProfile } from '../../../shared/protocol.ts';
import { CAST, CAST_NAMES } from '../stage/game/names.ts';
import { OUTFIT_LINES, OUTFIT_SLOTS, slotOf } from '../stage/game/outfits.ts';

interface Both {
  zh: string;
  en: string;
}

/** What is said about each of the eight: their job, and one line. Personas: docs/redesign/step1-personas-and-apps.md. */
export const PEOPLE: Record<string, { she: boolean; job: Both; line: Both }> = {
  a_jie: {
    she: false,
    job: { zh: '后端程序员', en: 'Back-end developer' },
    line: { zh: '三天没洗头，说是在等一个编译结果。', en: 'Has not washed his hair in three days. Says he is waiting for a build.' },
  },
  vivian: {
    she: true,
    job: { zh: '人事经理', en: 'HR manager' },
    line: { zh: '笑得很标准。手边的文件夹上写着“优化名单”。', en: 'The smile is by the book. The folder beside her says “Redundancies”.' },
  },
  lao_zhou: {
    she: false,
    job: { zh: '销售总监', en: 'Sales director' },
    line: { zh: '保温杯里泡着枸杞，酒桌上没输过谁。', en: 'Goji berries in the thermos. Has never lost to a client.' },
  },
  tony: {
    she: false,
    job: { zh: '外聘顾问', en: 'Outside consultant' },
    line: { zh: '按小时收费。加班对他来说是好消息。', en: 'Bills by the hour. Overtime is good news.' },
  },
  qiang_ge: {
    she: false,
    job: { zh: '物业师傅', en: 'Maintenance' },
    line: { zh: '上来修个灯，桌上差一个，没走成。', en: 'Came up to fix a light. They were one short.' },
  },
  wang_jie: {
    she: true,
    job: { zh: '财务', en: 'Accounts' },
    line: { zh: '谁报销过什么她都记得，包括你去年那张。', en: 'Remembers every expense claim, including yours from last year.' },
  },
  xiao_tang: {
    she: true,
    job: { zh: '实习生', en: 'Intern' },
    line: { zh: '来了两个星期，还没见谁准点走过。', en: 'Two weeks in. Has yet to see anyone leave on time.' },
  },
  keke: {
    she: true,
    job: { zh: '设计师', en: 'Designer' },
    line: { zh: '第八稿发过去了，对方说还是第一稿好。', en: 'Sent version eight. They liked version one.' },
  },
};

/**
 * Names and one line for each outfit, by character and line. Source: docs/redesign/outfits.md. Which item of the old
 * catalogue each stands for is said in client/src/stage/game/outfits.ts, for the table and for here.
 */
const NAMES: Record<string, Record<string, { name: Both; line: Both }>> = {
  lao_zhou: {
    cave: { name: { zh: '原始股东', en: 'Founding Shareholder' }, line: { zh: '公司还在山洞里的时候他就入股了。', en: 'He bought in when the company was still a cave.' } },
    socialite: { name: { zh: '酒窖主人', en: 'Cellar Owner' }, line: { zh: '刚从自家酒窖上来，保温杯里据说换成了红酒。', en: 'Straight from his own cellar. The thermos is said to hold red.' } },
    cos: { name: { zh: '显卡管够', en: 'GPUs in Stock' }, line: { zh: '黑皮衣一穿，逢人就说下一代更强，货管够。', en: 'The next one is always faster, and he can get you as many as you like.' } },
  },
  vivian: {
    cave: { name: { zh: '原始人事部', en: 'Prehistoric HR' }, line: { zh: '部落里负责“优化”的那位，工牌照样挂着。', en: 'She handles the tribe’s redundancies. Badge included.' } },
    socialite: { name: { zh: '年会红毯', en: 'Annual Gala' }, line: { zh: '年会走红毯的那一身，工牌还是没摘。', en: 'Dressed for the red carpet. The badge stayed on.' } },
    cos: { name: { zh: '双子座经理', en: 'Two-Faced Manager' }, line: { zh: '上午说“公司很重视你”，下午发名单。', en: 'You are valued in the morning. The list goes out in the afternoon.' } },
  },
  a_jie: {
    cave: { name: { zh: '刀耕火种', en: 'Written by Hand' }, line: { zh: '没有框架，没有库，全靠手搓。', en: 'No framework, no libraries, all by hand.' } },
    socialite: { name: { zh: '期权兑现', en: 'Options Vested' }, line: { zh: '敲钟那天的行头，头发终于洗了。', en: 'What he wore the day they rang the bell. Hair finally washed.' } },
    cos: { name: { zh: '二十件灰T', en: 'Twenty Grey Tees' }, line: { zh: '衣柜里二十件一模一样的，说是省下做决定的时间。', en: 'Twenty of the same shirt. Saves him a decision a day.' } },
  },
  wang_jie: {
    cave: { name: { zh: '母系社会', en: 'Matriarchy' }, line: { zh: '部落的账归她管，部落也归她管。', en: 'She keeps the tribe’s books. She also keeps the tribe.' } },
    socialite: { name: { zh: '老钱', en: 'Old Money' }, line: { zh: '钱都是她一笔一笔管出来的。', en: 'Every bit of it went through her ledger.' } },
    cos: { name: { zh: '白金会员', en: 'Platinum Member' }, line: { zh: '有问必答，问深了就让你开会员。', en: 'Answers anything. For the good answers you subscribe.' } },
  },
  xiao_tang: {
    cave: { name: { zh: '史前实习生', en: 'Prehistoric Intern' }, line: { zh: '部落新来的，兽皮是统一发的。', en: 'New to the tribe. The fur is company issue.' } },
    socialite: { name: { zh: '第一次年会', en: 'First Gala' }, line: { zh: '第一次参加年会，小黑裙是租的。', en: 'Her first annual gala. The black dress is rented.' } },
    cos: { name: { zh: '深度摸鱼', en: 'Deep Slacking' }, line: { zh: '摸鱼摸到深海里去了，一问就是“服务器繁忙”。', en: 'Slacks off at great depth. Ask her anything: “Server busy.”' } },
  },
  tony: {
    cave: { name: { zh: '原始方法论', en: 'Primal Framework' }, line: { zh: '原始人里最讲究的一个，激光笔照样往洞壁上打。', en: 'The best-dressed caveman. Still points a laser at the wall.' } },
    socialite: { name: { zh: '甲方买单', en: 'Client Pays' }, line: { zh: '甲方请的晚宴，他穿得比甲方还像甲方。', en: 'The client’s dinner. He looks more like the client than the client.' } },
    cos: { name: { zh: '猛男发布会', en: 'Strongman Keynote' }, line: { zh: '人整个加强了一档，西装没跟上。', en: 'Everything went up a size except the suit.' } },
  },
  qiang_ge: {
    cave: { name: { zh: '山洞物业', en: 'Cave Maintenance' }, line: { zh: '山洞漏水也归他修。', en: 'The cave leaks? Also his job.' } },
    socialite: { name: { zh: '拆迁到账', en: 'Relocation Money' }, line: { zh: '老家的拆迁款到账了。', en: 'They tore down the old house. The money has arrived.' } },
    cos: { name: { zh: 'Out-\u2060RAM-\u2060an', en: 'Out-RAM-an' }, line: { zh: '全楼电脑的内存条都被他拔了，挂了一身。', en: 'Every memory stick in the building, and he is wearing them.' } },
  },
  keke: {
    cave: { name: { zh: '壁画第八稿', en: 'Mural, Version 8' }, line: { zh: '壁画改到第八稿，酋长说还是第一稿好。', en: 'Eighth version of the mural. The chief liked the first.' } },
    socialite: { name: { zh: '开幕酒会', en: 'Gallery Opening' }, line: { zh: '画廊开幕，只喝香槟不看画。', en: 'Here for the champagne, not the pictures.' } },
    cos: { name: { zh: '今日额度\u200b已用完', en: 'Daily Limit Reached' }, line: { zh: '改稿改到一半，客客气气地让你五小时后再来。', en: 'Halfway through your file she politely asks you to come back in five hours.' } },
  },
};

/** What the characters wear anyway. */
const own = (she: boolean): { name: Both; line: Both } => ({
  name: { zh: '平时这身', en: 'Usual clothes' },
  line: { zh: '上班穿什么，加班就穿什么。', en: `What ${she ? 'she' : 'he'} came to work in.` },
});

export interface Person {
  /** the character's id in the catalogue, and the new character's */
  charId: string;
  id: string;
  price: number;
  name: Both;
  job: Both;
  line: Both;
  she: boolean;
}

export interface Dress {
  /** the outfit's id in the catalogue */
  outfitId: string;
  /** its name in the model's own list (null: what they wear anyway) */
  outfit: string | null;
  price: number;
  name: Both;
  line: Both;
}

export const ROSTER: readonly Person[] = CHARACTERS.filter((char: CharacterDef) => CAST[char.id]).map((char: CharacterDef) => {
  const id = CAST[char.id];
  return { charId: char.id, id, price: char.price, name: CAST_NAMES[id], ...PEOPLE[id] };
});

/** What can be put on this person: their own clothes, then what their folder has and the catalogue has a place for. */
export function dressesOf(person: Person, made: readonly string[]): Dress[] {
  const defs = getOutfitsForCharacter(person.charId);
  const first = defs.find((def) => slotOf(def.id) === 1);
  const list: Dress[] = [{ outfitId: first?.id ?? '', outfit: null, price: 0, ...own(person.she) }];
  for (const line of OUTFIT_LINES) {
    if (!made.includes(line)) continue;
    const def = defs.find((other) => slotOf(other.id) === OUTFIT_SLOTS[line]);
    const words = NAMES[person.id]?.[line];
    if (def) list.push({ outfitId: def.id, outfit: line, price: def.price, name: words?.name ?? { zh: line, en: line }, line: words?.line ?? { zh: '', en: '' } });
  }
  return list;
}

export const owns = (user: UserProfile, itemId: string): boolean => user.inventory.includes(itemId);

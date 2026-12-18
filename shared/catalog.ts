export type Gender = 'male' | 'female';

export type SignaturePropType =
  | 'lighter'
  | 'dossier'
  | 'whiskey'
  | 'keypad'
  | 'car_keys'
  | 'card_case'
  | 'loupe'
  | 'walkman';

export type CosmeticSeriesKey = 'classic' | 'neon' | 'velvet' | 'gala' | 'crimson';

export interface CharacterDef {
  id: string;
  gender: Gender;
  isDefault: boolean;
  price: number;
  name: { zh: string; en: string };
  role: { zh: string; en: string };
  skinTone: string;
  hairColor: string;
  hairStyle: 'short' | 'parted' | 'receding' | 'messy' | 'ponytail' | 'bob' | 'bun' | 'twintail';
  signatureProp: SignaturePropType;
  propLabel: { zh: string; en: string };
  traitLabel: { zh: string; en: string };
  bio: { zh: string; en: string };
  assetKey: string;
}

export interface OutfitDef {
  id: string;
  charId: string;
  tier: 1 | 2 | 3 | 4;
  price: number;
  isDefault: boolean;
  seriesKey: CosmeticSeriesKey;
  seriesLabel: { zh: string; en: string };
  perkLabel: { zh: string; en: string };
  trailColor: string;
  name: { zh: string; en: string };
  topColor: string;
  accentColor: string;
  pantsColor: string;
  accessory: 'lanyard' | 'eyemask' | 'headphones' | 'tie' | 'blanket';
  assetKey: string;
}

export const CHARACTERS: readonly CharacterDef[] = [
  {
    id: 'char_m1',
    gender: 'male',
    isDefault: true,
    price: 0,
    name: { zh: '阿杰', en: 'Jay' },
    role: { zh: '老牌公关', en: 'Veteran Fixer' },
    skinTone: '#e2b89b',
    hairColor: '#1f1c1a',
    hairStyle: 'messy',
    signatureProp: 'lighter',
    propLabel: { zh: '黄铜打火机', en: 'Brass Lighter' },
    traitLabel: { zh: '擅长空手套白狼', en: 'Deadpan Bluffer' },
    bio: {
      zh: '越是手里一张真牌都没有，扣牌的动作越干脆。',
      en: 'The emptier his hand, the cleaner and calmer he slides his cards.',
    },
    assetKey: 'models/chars/m1_base.glb',
  },
  {
    id: 'char_f1',
    gender: 'female',
    isDefault: true,
    price: 0,
    name: { zh: '温宁', en: 'Vera' },
    role: { zh: '冷面律师', en: 'Trial Counsel' },
    skinTone: '#ebcab2',
    hairColor: '#29201c',
    hairStyle: 'ponytail',
    signatureProp: 'dossier',
    propLabel: { zh: '红封卷宗与钢笔', en: 'Sealed Dossier' },
    traitLabel: { zh: '记牌极准', en: 'Card Counter' },
    bio: {
      zh: '极少多说半句废话，一旦开口掀牌，多半已经算准了你的底。',
      en: 'Rarely speaks; when she calls a bluff, she has already counted the deck.',
    },
    assetKey: 'models/chars/f1_base.glb',
  },
  {
    id: 'char_m2',
    gender: 'male',
    isDefault: false,
    price: 600,
    name: { zh: '老周', en: 'Master Zhou' },
    role: { zh: '笑面合伙人', en: 'Senior Partner' },
    skinTone: '#d7a98c',
    hairColor: '#2c2623',
    hairStyle: 'parted',
    signatureProp: 'whiskey',
    propLabel: { zh: '威士忌水晶杯', en: 'Whiskey Tumbler' },
    traitLabel: { zh: '重注施压派', en: 'Heavy Pressure' },
    bio: {
      zh: '喜欢笑眯眯地一次推出三张牌，就赌你没胆子当面掀开。',
      en: 'Loves sliding three cards at once with a warm smile, daring you to call.',
    },
    assetKey: 'models/chars/m2_base.glb',
  },
  {
    id: 'char_m3',
    gender: 'male',
    isDefault: false,
    price: 800,
    name: { zh: '韩默', en: 'Mo' },
    role: { zh: '夜班调查员', en: 'Night Investigator' },
    skinTone: '#dfb294',
    hairColor: '#3a3532',
    hairStyle: 'receding',
    signatureProp: 'keypad',
    propLabel: { zh: '金属机械小键盘', en: 'Custom Keypad' },
    traitLabel: { zh: '专抓微表情', en: 'Tell Reader' },
    bio: {
      zh: '习惯全程盯着对手的眼睛看，谁心虚低头一眼就会被他咬住。',
      en: 'Watches eyes instead of cards; flinch once and he locks onto you.',
    },
    assetKey: 'models/chars/m3_base.glb',
  },
  {
    id: 'char_m4',
    gender: 'male',
    isDefault: false,
    price: 1000,
    name: { zh: '陆川', en: 'Chuan' },
    role: { zh: '豪赌客', en: 'High Roller' },
    skinTone: '#e8c1a6',
    hairColor: '#3d2c20',
    hairStyle: 'short',
    signatureProp: 'car_keys',
    propLabel: { zh: '跑车金属钥匙', en: 'Roadster Keyfob' },
    traitLabel: { zh: '真牌假打', en: 'Reverse Baiter' },
    bio: {
      zh: '哪怕手里捏着真牌也要故意演得像在偷鸡，专钓冲动的人开牌。',
      en: 'Acts guilty on purpose even with a pure hand just to bait a reckless call.',
    },
    assetKey: 'models/chars/m4_base.glb',
  },
  {
    id: 'char_f2',
    gender: 'female',
    isDefault: false,
    price: 600,
    name: { zh: '沈曼', en: 'Monica' },
    role: { zh: '王牌经纪', en: 'Star Broker' },
    skinTone: '#efd0ba',
    hairColor: '#231815',
    hairStyle: 'bob',
    signatureProp: 'card_case',
    propLabel: { zh: '鎏金名片盒', en: 'Gold Card Case' },
    traitLabel: { zh: '气场控桌', en: 'Table Queen' },
    bio: {
      zh: '慢条斯理地把假牌推到桌心，气场稳到没人敢轻易质疑她。',
      en: 'Pushes bluffs to center felt with effortless poise nobody wants to test.',
    },
    assetKey: 'models/chars/f2_base.glb',
  },
  {
    id: 'char_f3',
    gender: 'female',
    isDefault: false,
    price: 800,
    name: { zh: '唐棠', en: 'Tang' },
    role: { zh: '独立审计', en: 'Forensic Auditor' },
    skinTone: '#e5bfa5',
    hairColor: '#1a1718',
    hairStyle: 'bun',
    signatureProp: 'loupe',
    propLabel: { zh: '黄铜放大镜', en: 'Brass Loupe' },
    traitLabel: { zh: '零容忍拆穿', en: 'Ruthless Caller' },
    bio: {
      zh: '对桌上的张数与概率极其敏感，想从她眼皮底下混过去难如登天。',
      en: 'Tracks every card count on the felt; slipping a lie past her is brutal.',
    },
    assetKey: 'models/chars/f3_base.glb',
  },
  {
    id: 'char_f4',
    gender: 'female',
    isDefault: false,
    price: 1000,
    name: { zh: '小夏', en: 'Xia' },
    role: { zh: '新来的替补', en: 'Wildcard Sub' },
    skinTone: '#f1d4be',
    hairColor: '#4a3126',
    hairStyle: 'twintail',
    signatureProp: 'walkman',
    propLabel: { zh: '复古磁带机', en: 'Retro Walkman' },
    traitLabel: { zh: '冷不丁掀桌子', en: 'Chaos Spark' },
    bio: {
      zh: '表面看起来最容易紧张，关键局却敢直接单出急件拉整桌人陪葬。',
      en: 'Looks nervous until she drops a lone Trap card to drag the whole table down.',
    },
    assetKey: 'models/chars/f4_base.glb',
  },
];

const OUTFIT_TEMPLATES: {
  idx: 1 | 2 | 3 | 4 | 5;
  tier: 1 | 2 | 3 | 4;
  price: number;
  seriesKey: CosmeticSeriesKey;
  seriesLabel: { zh: string; en: string };
  perkLabel: { zh: string; en: string };
  trailColor: string;
  accessory: OutfitDef['accessory'];
  palettes: Record<string, { zh: string; en: string; top: string; acc: string; pants: string }>;
}[] = [
  {
    idx: 1,
    tier: 1,
    price: 0,
    seriesKey: 'classic',
    seriesLabel: { zh: '经典常服', en: 'Classic Noir' },
    perkLabel: { zh: '基础桌面造型', en: 'Signature Look' },
    trailColor: '#d6c7ae',
    accessory: 'lanyard',
    palettes: {
      char_m1: { zh: '深棕皮夹克', en: 'Espresso Leather Jacket', top: '#4a3525', acc: '#d4a373', pants: '#1e1b18' },
      char_f1: { zh: '冷灰修身风衣', en: 'Slate Tailored Trench', top: '#475569', acc: '#e2e8f0', pants: '#1e293b' },
      char_m2: { zh: '深海蓝马甲套', en: 'Navy Waistcoat Set', top: '#1e3a5f', acc: '#eab308', pants: '#0f172a' },
      char_m3: { zh: '暗炭夜行冲锋衣', en: 'Charcoal Field Shell', top: '#27272a', acc: '#38bdf8', pants: '#18181b' },
      char_m4: { zh: '墨绿古巴领衬衫', en: 'Emerald Cuban Shirt', top: '#14532d', acc: '#fde68a', pants: '#1c1917' },
      char_f2: { zh: '勃艮第红西装', en: 'Burgundy Power Blazer', top: '#6b1d2f', acc: '#fbcfe8', pants: '#1f1318' },
      char_f3: { zh: '英伦驼色格纹装', en: 'Houndstooth Cape Coat', top: '#785a3c', acc: '#fef08a', pants: '#27201a' },
      char_f4: { zh: '撞色街头棒球服', en: 'Varsity Bomber Jacket', top: '#312e81', acc: '#fb923c', pants: '#1e1b4b' },
    },
  },
  {
    idx: 2,
    tier: 2,
    price: 350,
    seriesKey: 'neon',
    seriesLabel: { zh: '霓虹夜行', en: 'Neon Rain' },
    perkLabel: { zh: '出牌特效：冷青霓虹拖尾', en: 'Card Trail: Cyan Neon' },
    trailColor: '#22d3ee',
    accessory: 'eyemask',
    palettes: {
      char_m1: { zh: '霓虹雨夜机能装', en: 'Neon RainRunner', top: '#0f172a', acc: '#22d3ee', pants: '#090d16' },
      char_f1: { zh: '极光冷青风衣', en: 'Cyan Pulse Trench', top: '#164e63', acc: '#67e8f9', pants: '#082f49' },
      char_m2: { zh: '午夜电光夹克', en: 'Cobalt Surge Jacket', top: '#1e1b4b', acc: '#38bdf8', pants: '#0f0e26' },
      char_m3: { zh: '幽灵潜行战术服', en: 'Ghost Protocol Rig', top: '#111827', acc: '#2dd4bf', pants: '#030712' },
      char_m4: { zh: '霓虹街区夹克', en: 'Shibuya Neon Bomber', top: '#3b0764', acc: '#22d3ee', pants: '#1b0330' },
      char_f2: { zh: '冷焰流光套裙', en: 'Icefire Blazer', top: '#1e293b', acc: '#38bdf8', pants: '#0f172a' },
      char_f3: { zh: '深海荧光风衣', en: 'Abyssal Cyan Coat', top: '#134e4a', acc: '#5eead4', pants: '#042f2e' },
      char_f4: { zh: '电玩城夜行卫衣', en: 'Arcade Pulse Hoodie', top: '#1e1b4b', acc: '#a855f7', pants: '#0f172a' },
    },
  },
  {
    idx: 3,
    tier: 2,
    price: 450,
    seriesKey: 'velvet',
    seriesLabel: { zh: '港风暗夜', en: '90s Velvet' },
    perkLabel: { zh: '出牌特效：琥珀流金拖尾', en: 'Card Trail: Amber Gold' },
    trailColor: '#f59e0b',
    accessory: 'headphones',
    palettes: {
      char_m1: { zh: '九龙暗纹丝绒衫', en: 'Kowloon Velvet Shirt', top: '#581c87', acc: '#fbbf24', pants: '#1e102e' },
      char_f1: { zh: '复古琥珀丝绒装', en: 'Amber Velvet Suit', top: '#7c2d12', acc: '#fde68a', pants: '#291208' },
      char_m2: { zh: '老派教父大衣', en: 'Syndicate Overcoat', top: '#3f2e21', acc: '#f59e0b', pants: '#1c1510' },
      char_m3: { zh: '暗金唱片骑士服', en: 'Vinyl Rider Jacket', top: '#292524', acc: '#fb923c', pants: '#141211' },
      char_m4: { zh: '铜锣湾复古花衬', en: 'Harbor Retro Silk', top: '#7f1d1d', acc: '#fcd34d', pants: '#260b0b' },
      char_f2: { zh: '鎏金岁月丝绒裙', en: 'Golden Era Velvet', top: '#701a75', acc: '#fde047', pants: '#2e0a30' },
      char_f3: { zh: '旧港风衣礼装', en: 'Vintage Noir Trench', top: '#422006', acc: '#fbbf24', pants: '#1c0f04' },
      char_f4: { zh: '复古卡带夹克', en: 'Cassette Sunset Jacket', top: '#9a3412', acc: '#fef08a', pants: '#2e1107' },
    },
  },
  {
    idx: 4,
    tier: 3,
    price: 750,
    seriesKey: 'gala',
    seriesLabel: { zh: '黑金晚宴', en: 'Obsidian Gala' },
    perkLabel: { zh: '局内特效：黑金烫金席位框 + 鎏金牌边', en: 'Gilded Nameplate & Foil Trail' },
    trailColor: '#fde047',
    accessory: 'tie',
    palettes: {
      char_m1: { zh: '黑金私人晚宴服', en: 'Obsidian Tuxedo', top: '#111113', acc: '#eab308', pants: '#09090b' },
      char_f1: { zh: '曜石鎏金礼服', en: 'Onyx & Gold Blazer', top: '#141418', acc: '#fde047', pants: '#09090c' },
      char_m2: { zh: '皇家黑金三件套', en: 'Imperial Gold Bespoke', top: '#171717', acc: '#facc15', pants: '#0a0a0a' },
      char_m3: { zh: '暗夜公爵高领礼装', en: 'Noir Duke Formal', top: '#0f141c', acc: '#eab308', pants: '#070a0f' },
      char_m4: { zh: '香槟金丝绒礼服', en: 'Champagne Noir Suit', top: '#1c1917', acc: '#fef08a', pants: '#0c0a09' },
      char_f2: { zh: '午夜玫瑰晚礼服', en: 'Midnight Gala Gown', top: '#181118', acc: '#f59e0b', pants: '#0d080d' },
      char_f3: { zh: '黑金审判官礼装', en: 'Inquisitor Gold Suit', top: '#111827', acc: '#facc15', pants: '#060911' },
      char_f4: { zh: '黑金学院礼服', en: 'Gilded Crest Blazer', top: '#141c18', acc: '#fde047', pants: '#090d0b' },
    },
  },
  {
    idx: 5,
    tier: 4,
    price: 1200,
    seriesKey: 'crimson',
    seriesLabel: { zh: '绯红庄家', en: 'Crimson House' },
    perkLabel: { zh: '传说特效：猩红庄家聚光底座 + 重拍震屏', en: 'Crimson Spotlight + Table Slam' },
    trailColor: '#ef4444',
    accessory: 'blanket',
    palettes: {
      char_m1: { zh: '绯红暗夜大庄家', en: 'Crimson House Dealer', top: '#7f1d1d', acc: '#fbbf24', pants: '#170909' },
      char_f1: { zh: '绯红裁决者披风', en: 'Scarlet Arbiter Cloak', top: '#881337', acc: '#fde047', pants: '#19070d' },
      char_m2: { zh: '红桃庄主披肩礼服', en: 'velvet Pit-Boss Mantle', top: '#691216', acc: '#f59e0b', pants: '#140607' },
      char_m3: { zh: '赤月猎手斗篷', en: 'Blood-Moon Mantle', top: '#7c1724', acc: '#fca5a5', pants: '#140709' },
      char_m4: { zh: '绯红赌神大衣', en: 'High-Stakes Scarlet', top: '#991b1b', acc: '#fef08a', pants: '#1c0808' },
      char_f2: { zh: '猩红女王斗篷礼装', en: 'Crimson Queen Mantle', top: '#831843', acc: '#fcd34d', pants: '#1c0610' },
      char_f3: { zh: '红莲主审官披风', en: 'Lotus Judge Mantle', top: '#7f1d1d', acc: '#fdba74', pants: '#170808' },
      char_f4: { zh: '绯红王牌挑战者', en: 'Scarlet Wildcard Cape', top: '#9f1239', acc: '#fde68a', pants: '#1c060d' },
    },
  },
];

export const OUTFITS: readonly OutfitDef[] = CHARACTERS.flatMap((c) =>
  OUTFIT_TEMPLATES.map((tpl) => {
    const p = tpl.palettes[c.id];
    const shortId = c.id.replace('char_', '');
    return {
      id: `outfit_${shortId}_${tpl.idx}`,
      charId: c.id,
      tier: tpl.tier,
      price: tpl.price,
      isDefault: c.isDefault && tpl.idx === 1,
      seriesKey: tpl.seriesKey,
      seriesLabel: tpl.seriesLabel,
      perkLabel: tpl.perkLabel,
      trailColor: tpl.trailColor,
      name: { zh: p.zh.trim(), en: p.en.trim() },
      topColor: p.top,
      accentColor: p.acc,
      pantsColor: p.pants,
      accessory: tpl.accessory,
      assetKey: `models/outfits/${shortId}_${tpl.idx}.glb`,
    };
  }),
);

export function getCharacter(id: string): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}

export function getOutfit(id: string): OutfitDef {
  return OUTFITS.find((o) => o.id === id) ?? OUTFITS[0];
}

export function getOutfitsForCharacter(charId: string): OutfitDef[] {
  return OUTFITS.filter((o) => o.charId === charId);
}

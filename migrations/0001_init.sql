-- Overtime Liars (凌晨甩锅局) D1 Database Schema v2
-- Auth, currency, ranked RP + region leaderboards, 8 chars + 40 outfits, friends & room invites.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  coins INTEGER NOT NULL DEFAULT 300,
  rank_points INTEGER NOT NULL DEFAULT 1000,
  region TEXT NOT NULL DEFAULT 'AS-E',
  wins INTEGER NOT NULL DEFAULT 0,
  games_played INTEGER NOT NULL DEFAULT 0,
  equipped_char_id TEXT NOT NULL DEFAULT 'char_m1',
  equipped_outfit_id TEXT NOT NULL DEFAULT 'outfit_m1_1',
  preferred_lang TEXT NOT NULL DEFAULT 'zh',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('character', 'outfit')),
  char_id TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('male', 'female')),
  tier INTEGER NOT NULL DEFAULT 1,
  price INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  name_zh TEXT NOT NULL,
  name_en TEXT NOT NULL,
  asset_key TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_inventory (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, item_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES catalog_items(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS match_logs (
  room_id TEXT PRIMARY KEY,
  winner_user_id TEXT,
  mode TEXT NOT NULL,
  game_mode TEXT NOT NULL DEFAULT 'classic',
  human_count INTEGER NOT NULL,
  reward_coins INTEGER NOT NULL,
  participants_csv TEXT NOT NULL DEFAULT '',
  ended_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS friendships (
  user_id TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (friend_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS room_invites (
  id TEXT PRIMARY KEY,
  from_user_id TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  room_code TEXT NOT NULL,
  game_mode TEXT NOT NULL DEFAULT 'classic',
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (from_user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (to_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_rp_global ON users(rank_points DESC);
CREATE INDEX IF NOT EXISTS idx_users_rp_region ON users(region, rank_points DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_user ON user_inventory(user_id);
CREATE INDEX IF NOT EXISTS idx_friends_target ON friendships(friend_id, status);
CREATE INDEX IF NOT EXISTS idx_invites_target ON room_invites(to_user_id, expires_at DESC);

-- Seed 8 Characters (4 Male, 4 Female; char_m1 & char_f1 are default on registration)
INSERT OR IGNORE INTO catalog_items (id, item_type, char_id, gender, tier, price, is_default, name_zh, name_en, asset_key) VALUES
  ('char_m1', 'character', 'char_m1', 'male', 1, 0, 1, '阿杰', 'Jay', 'models/chars/m1_base.glb'),
  ('char_f1', 'character', 'char_f1', 'female', 1, 0, 1, '温宁', 'Vera', 'models/chars/f1_base.glb'),
  ('char_m2', 'character', 'char_m2', 'male', 2, 600, 0, '老周', 'Master Zhou', 'models/chars/m2_base.glb'),
  ('char_m3', 'character', 'char_m3', 'male', 2, 800, 0, '韩默', 'Mo', 'models/chars/m3_base.glb'),
  ('char_m4', 'character', 'char_m4', 'male', 3, 1000, 0, '陆川', 'Chuan', 'models/chars/m4_base.glb'),
  ('char_f2', 'character', 'char_f2', 'female', 2, 600, 0, '沈曼', 'Monica', 'models/chars/f2_base.glb'),
  ('char_f3', 'character', 'char_f3', 'female', 2, 800, 0, '唐棠', 'Tang', 'models/chars/f3_base.glb'),
  ('char_f4', 'character', 'char_f4', 'female', 3, 1000, 0, '小夏', 'Xia', 'models/chars/f4_base.glb');

-- Seed 40 Outfits (5 per character)
INSERT OR IGNORE INTO catalog_items (id, item_type, char_id, gender, tier, price, is_default, name_zh, name_en, asset_key) VALUES
  ('outfit_m1_1', 'outfit', 'char_m1', 'male', 1, 0, 1, '深棕皮夹克', 'Espresso Leather Jacket', 'models/outfits/m1_1.glb'),
  ('outfit_m1_2', 'outfit', 'char_m1', 'male', 2, 350, 0, '霓虹雨夜机能装', 'Neon RainRunner', 'models/outfits/m1_2.glb'),
  ('outfit_m1_3', 'outfit', 'char_m1', 'male', 2, 450, 0, '九龙暗纹丝绒衫', 'Kowloon Velvet Shirt', 'models/outfits/m1_3.glb'),
  ('outfit_m1_4', 'outfit', 'char_m1', 'male', 3, 750, 0, '黑金私人晚宴服', 'Obsidian Tuxedo', 'models/outfits/m1_4.glb'),
  ('outfit_m1_5', 'outfit', 'char_m1', 'male', 4, 1200, 0, '绯红暗夜大庄家', 'Crimson House Dealer', 'models/outfits/m1_5.glb'),
  ('outfit_f1_1', 'outfit', 'char_f1', 'female', 1, 0, 1, '冷灰修身风衣', 'Slate Tailored Trench', 'models/outfits/f1_1.glb'),
  ('outfit_f1_2', 'outfit', 'char_f1', 'female', 2, 350, 0, '极光冷青风衣', 'Cyan Pulse Trench', 'models/outfits/f1_2.glb'),
  ('outfit_f1_3', 'outfit', 'char_f1', 'female', 2, 450, 0, '复古琥珀丝绒装', 'Amber Velvet Suit', 'models/outfits/f1_3.glb'),
  ('outfit_f1_4', 'outfit', 'char_f1', 'female', 3, 750, 0, '曜石鎏金礼服', 'Onyx & Gold Blazer', 'models/outfits/f1_4.glb'),
  ('outfit_f1_5', 'outfit', 'char_f1', 'female', 4, 1200, 0, '绯红裁决者披风', 'Scarlet Arbiter Cloak', 'models/outfits/f1_5.glb'),
  ('outfit_m2_1', 'outfit', 'char_m2', 'male', 1, 0, 0, '深海蓝马甲套', 'Navy Waistcoat Set', 'models/outfits/m2_1.glb'),
  ('outfit_m2_2', 'outfit', 'char_m2', 'male', 2, 350, 0, '午夜电光夹克', 'Cobalt Surge Jacket', 'models/outfits/m2_2.glb'),
  ('outfit_m2_3', 'outfit', 'char_m2', 'male', 2, 450, 0, '老派教父大衣', 'Syndicate Overcoat', 'models/outfits/m2_3.glb'),
  ('outfit_m2_4', 'outfit', 'char_m2', 'male', 3, 750, 0, '皇家黑金三件套', 'Imperial Gold Bespoke', 'models/outfits/m2_4.glb'),
  ('outfit_m2_5', 'outfit', 'char_m2', 'male', 4, 1200, 0, '红桃庄主披肩礼服', 'velvet Pit-Boss Mantle', 'models/outfits/m2_5.glb'),
  ('outfit_m3_1', 'outfit', 'char_m3', 'male', 1, 0, 0, '暗炭夜行冲锋衣', 'Charcoal Field Shell', 'models/outfits/m3_1.glb'),
  ('outfit_m3_2', 'outfit', 'char_m3', 'male', 2, 350, 0, '幽灵潜行战术服', 'Ghost Protocol Rig', 'models/outfits/m3_2.glb'),
  ('outfit_m3_3', 'outfit', 'char_m3', 'male', 2, 450, 0, '暗金唱片骑士服', 'Vinyl Rider Jacket', 'models/outfits/m3_3.glb'),
  ('outfit_m3_4', 'outfit', 'char_m3', 'male', 3, 750, 0, '暗夜公爵高领礼装', 'Noir Duke Formal', 'models/outfits/m3_4.glb'),
  ('outfit_m3_5', 'outfit', 'char_m3', 'male', 4, 1200, 0, '赤月猎手斗篷', 'Blood-Moon Mantle', 'models/outfits/m3_5.glb'),
  ('outfit_m4_1', 'outfit', 'char_m4', 'male', 1, 0, 0, '墨绿古巴领衬衫', 'Emerald Cuban Shirt', 'models/outfits/m4_1.glb'),
  ('outfit_m4_2', 'outfit', 'char_m4', 'male', 2, 350, 0, '霓虹街区夹克', 'Shibuya Neon Bomber', 'models/outfits/m4_2.glb'),
  ('outfit_m4_3', 'outfit', 'char_m4', 'male', 2, 450, 0, '铜锣湾复古花衬', 'Harbor Retro Silk', 'models/outfits/m4_3.glb'),
  ('outfit_m4_4', 'outfit', 'char_m4', 'male', 3, 750, 0, '香槟金丝绒礼服', 'Champagne Noir Suit', 'models/outfits/m4_4.glb'),
  ('outfit_m4_5', 'outfit', 'char_m4', 'male', 4, 1200, 0, '绯红赌神大衣', 'High-Stakes Scarlet', 'models/outfits/m4_5.glb'),
  ('outfit_f2_1', 'outfit', 'char_f2', 'female', 1, 0, 0, '勃艮第红西装', 'Burgundy Power Blazer', 'models/outfits/f2_1.glb'),
  ('outfit_f2_2', 'outfit', 'char_f2', 'female', 2, 350, 0, '冷焰流光套裙', 'Icefire Blazer', 'models/outfits/f2_2.glb'),
  ('outfit_f2_3', 'outfit', 'char_f2', 'female', 2, 450, 0, '鎏金岁月丝绒裙', 'Golden Era Velvet', 'models/outfits/f2_3.glb'),
  ('outfit_f2_4', 'outfit', 'char_f2', 'female', 3, 750, 0, '午夜玫瑰晚礼服', 'Midnight Gala Gown', 'models/outfits/f2_4.glb'),
  ('outfit_f2_5', 'outfit', 'char_f2', 'female', 4, 1200, 0, '猩红女王斗篷礼装', 'Crimson Queen Mantle', 'models/outfits/f2_5.glb'),
  ('outfit_f3_1', 'outfit', 'char_f3', 'female', 1, 0, 0, '英伦驼色格纹装', 'Houndstooth Cape Coat', 'models/outfits/f3_1.glb'),
  ('outfit_f3_2', 'outfit', 'char_f3', 'female', 2, 350, 0, '深海荧光风衣', 'Abyssal Cyan Coat', 'models/outfits/f3_2.glb'),
  ('outfit_f3_3', 'outfit', 'char_f3', 'female', 2, 450, 0, '旧港风衣礼装', 'Vintage Noir Trench', 'models/outfits/f3_3.glb'),
  ('outfit_f3_4', 'outfit', 'char_f3', 'female', 3, 750, 0, '黑金审判官礼装', 'Inquisitor Gold Suit', 'models/outfits/f3_4.glb'),
  ('outfit_f3_5', 'outfit', 'char_f3', 'female', 4, 1200, 0, '红莲主审官披风', 'Lotus Judge Mantle', 'models/outfits/f3_5.glb'),
  ('outfit_f4_1', 'outfit', 'char_f4', 'female', 1, 0, 0, '撞色街头棒球服', 'Varsity Bomber Jacket', 'models/outfits/f4_1.glb'),
  ('outfit_f4_2', 'outfit', 'char_f4', 'female', 2, 350, 0, '电玩城夜行卫衣', 'Arcade Pulse Hoodie', 'models/outfits/f4_2.glb'),
  ('outfit_f4_3', 'outfit', 'char_f4', 'female', 2, 450, 0, '复古卡带夹克', 'Cassette Sunset Jacket', 'models/outfits/f4_3.glb'),
  ('outfit_f4_4', 'outfit', 'char_f4', 'female', 3, 750, 0, '黑金学院礼服', 'Gilded Crest Blazer', 'models/outfits/f4_4.glb'),
  ('outfit_f4_5', 'outfit', 'char_f4', 'female', 4, 1200, 0, '绯红王牌挑战者', 'Scarlet Wildcard Cape', 'models/outfits/f4_5.glb');

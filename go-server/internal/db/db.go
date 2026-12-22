package db

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	_ "modernc.org/sqlite"

	"overtime-liars/go-server/internal/auth"
	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/types"
)

var (
	usernameRegex  = regexp.MustCompile(`^[a-zA-Z0-9_]{3,20}$`)
	defaultUnlocks = []string{"char_m1", "char_f1", "outfit_m1_1", "outfit_f1_1"}
	// Who a new account sits at the table as: one of the two it owns, so that two new people are not twins.
	starters = [][2]string{{"char_m1", "outfit_m1_1"}, {"char_f1", "outfit_f1_1"}}
)

const initSchemaAndSeedSQL = `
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

INSERT OR IGNORE INTO catalog_items (id, item_type, char_id, gender, tier, price, is_default, name_zh, name_en, asset_key) VALUES
  ('char_m1', 'character', 'char_m1', 'male',   1, 0,    1, '陆小卷', 'Leo Crunch',    'models/chars/m1_base.glb'),
  ('char_f1', 'character', 'char_f1', 'female', 1, 0,    1, '林早八', 'Mia Dawn',      'models/chars/f1_base.glb'),
  ('char_m2', 'character', 'char_m2', 'male',   2, 600,  0, '陈大饼', 'Victor Vision', 'models/chars/m2_base.glb'),
  ('char_m3', 'character', 'char_m3', 'male',   2, 800,  0, '张秃然', 'Kevin Root',    'models/chars/m3_base.glb'),
  ('char_m4', 'character', 'char_m4', 'male',   3, 1000, 0, '顾摸鱼', 'Owen Slack',    'models/chars/m4_base.glb'),
  ('char_f2', 'character', 'char_f2', 'female', 2, 600,  0, '苏甲甲', 'Claire Client', 'models/chars/f2_base.glb'),
  ('char_f3', 'character', 'char_f3', 'female', 2, 800,  0, '周复盘', 'Grace Retro',   'models/chars/f3_base.glb'),
  ('char_f4', 'character', 'char_f4', 'female', 3, 1000, 0, '许实习', 'Chloe Intern',  'models/chars/f4_base.glb');

INSERT OR IGNORE INTO catalog_items (id, item_type, char_id, gender, tier, price, is_default, name_zh, name_en, asset_key) VALUES
  ('outfit_m1_1', 'outfit', 'char_m1', 'male', 1, 0, 1, '标准格子衬衫', 'Standard Plaid', 'models/outfits/m1_1.glb'),
  ('outfit_m1_2', 'outfit', 'char_m1', 'male', 2, 350, 0, '通宵发版连帽衫', 'Midnight Deploy Hoodie', 'models/outfits/m1_2.glb'),
  ('outfit_m1_3', 'outfit', 'char_m1', 'male', 2, 450, 0, '带薪摸鱼颈枕装', 'Paid-Nap Neck Pillow', 'models/outfits/m1_3.glb'),
  ('outfit_m1_4', 'outfit', 'char_m1', 'male', 3, 750, 0, '年会画饼西装', 'Gala Pitch Suit', 'models/outfits/m1_4.glb'),
  ('outfit_m1_5', 'outfit', 'char_m1', 'male', 4, 1200, 0, '已读乱回毛毯披风', 'Chaos Blanket Cape', 'models/outfits/m1_5.glb'),
  ('outfit_f1_1', 'outfit', 'char_f1', 'female', 1, 0, 1, '早八通勤衬衫', '8AM Commute Shirt', 'models/outfits/f1_1.glb'),
  ('outfit_f1_2', 'outfit', 'char_f1', 'female', 2, 350, 0, '凌晨赶稿针织衫', 'Late-Night Knit', 'models/outfits/f1_2.glb'),
  ('outfit_f1_3', 'outfit', 'char_f1', 'female', 2, 450, 0, '降噪耳机卫衣', 'ANC Hoodie', 'models/outfits/f1_3.glb'),
  ('outfit_f1_4', 'outfit', 'char_f1', 'female', 3, 750, 0, '晋升答辩小西装', 'Promo Defense Blazer', 'models/outfits/f1_4.glb'),
  ('outfit_f1_5', 'outfit', 'char_f1', 'female', 4, 1200, 0, '冰美式续命战袍', 'Iced-Latte Survival', 'models/outfits/f1_5.glb'),
  ('outfit_m2_1', 'outfit', 'char_m2', 'male', 1, 0, 0, '中层商务POLO', 'Middle-Mgmt Polo', 'models/outfits/m2_1.glb'),
  ('outfit_m2_2', 'outfit', 'char_m2', 'male', 2, 350, 0, '枸杞保温杯马甲', 'Goji-Thermos Vest', 'models/outfits/m2_2.glb'),
  ('outfit_m2_3', 'outfit', 'char_m2', 'male', 2, 450, 0, '团建徒步冲锋衣', 'Team-Building Shell', 'models/outfits/m2_3.glb'),
  ('outfit_m2_4', 'outfit', 'char_m2', 'male', 3, 750, 0, '赋能演讲三件套', 'Keynote Three-Piece', 'models/outfits/m2_4.glb'),
  ('outfit_m2_5', 'outfit', 'char_m2', 'male', 4, 1200, 0, '期权大饼黄金袍', 'Golden Options Robe', 'models/outfits/m2_5.glb'),
  ('outfit_m3_1', 'outfit', 'char_m3', 'male', 1, 0, 0, '架构师旧卫衣', 'Architect Old Hoodie', 'models/outfits/m3_1.glb'),
  ('outfit_m3_2', 'outfit', 'char_m3', 'male', 2, 350, 0, '机房防寒羽绒背心', 'Server-Room Puffer', 'models/outfits/m3_2.glb'),
  ('outfit_m3_3', 'outfit', 'char_m3', 'male', 2, 450, 0, '人字拖极客套装', 'Flip-Flop Geek Set', 'models/outfits/m3_3.glb'),
  ('outfit_m3_4', 'outfit', 'char_m3', 'male', 3, 750, 0, '技术峰会黑高领', 'Tech-Summit Turtleneck', 'models/outfits/m3_4.glb'),
  ('outfit_m3_5', 'outfit', 'char_m3', 'male', 4, 1200, 0, '删库跑路防辐射服', 'Drop-DB Hazmat Suit', 'models/outfits/m3_5.glb'),
  ('outfit_m4_1', 'outfit', 'char_m4', 'male', 1, 0, 0, '松弛感工装夹克', 'Chill Work Jacket', 'models/outfits/m4_1.glb'),
  ('outfit_m4_2', 'outfit', 'char_m4', 'male', 2, 350, 0, '工位午睡毛毯装', 'Desk-Nap Blanket', 'models/outfits/m4_2.glb'),
  ('outfit_m4_3', 'outfit', 'char_m4', 'male', 2, 450, 0, '茶水间特工风衣', 'Pantry-Spy Trench', 'models/outfits/m4_3.glb'),
  ('outfit_m4_4', 'outfit', 'char_m4', 'male', 3, 750, 0, '创意总监潮牌西装', 'Creative Dir. Suit', 'models/outfits/m4_4.glb'),
  ('outfit_m4_5', 'outfit', 'char_m4', 'male', 4, 1200, 0, '精神离职度假衫', 'Quiet-Quit Aloha', 'models/outfits/m4_5.glb'),
  ('outfit_f2_1', 'outfit', 'char_f2', 'female', 1, 0, 0, '干练职业套裙', 'Sharp Office Suit', 'models/outfits/f2_1.glb'),
  ('outfit_f2_2', 'outfit', 'char_f2', 'female', 2, 350, 0, '红眼航班风衣', 'Red-Eye Trench', 'models/outfits/f2_2.glb'),
  ('outfit_f2_3', 'outfit', 'char_f2', 'female', 2, 450, 0, '咖啡厅控场针织', 'Cafe-Pitch Cardigan', 'models/outfits/f2_3.glb'),
  ('outfit_f2_4', 'outfit', 'char_f2', 'female', 3, 750, 0, '酒会签单晚礼服', 'Deal-Closer Gown', 'models/outfits/f2_4.glb'),
  ('outfit_f2_5', 'outfit', 'char_f2', 'female', 4, 1200, 0, '血压拉满雷霆披肩', 'High-BP Storm Cape', 'models/outfits/f2_5.glb'),
  ('outfit_f3_1', 'outfit', 'char_f3', 'female', 1, 0, 0, '敏捷项目管理套装', 'Agile PM Set', 'models/outfits/f3_1.glb'),
  ('outfit_f3_2', 'outfit', 'char_f3', 'female', 2, 350, 0, '甘特图深夜大衣', 'Gantt Midnight Coat', 'models/outfits/f3_2.glb'),
  ('outfit_f3_3', 'outfit', 'char_f3', 'female', 2, 450, 0, '站会运动休闲装', 'Standup Athleisure', 'models/outfits/f3_3.glb'),
  ('outfit_f3_4', 'outfit', 'char_f3', 'female', 3, 750, 0, 'OKR 评审高定装', 'OKR Review Couture', 'models/outfits/f3_4.glb'),
  ('outfit_f3_5', 'outfit', 'char_f3', 'female', 4, 1200, 0, '灵魂对齐赛博风衣', 'Alignment Cyber Coat', 'models/outfits/f3_5.glb'),
  ('outfit_f4_1', 'outfit', 'char_f4', 'female', 1, 0, 0, '实习生帆布卫衣', 'Intern Canvas Hoodie', 'models/outfits/f4_1.glb'),
  ('outfit_f4_2', 'outfit', 'char_f4', 'female', 2, 350, 0, '赶毕设冲锋衣', 'Thesis-Crunch Shell', 'models/outfits/f4_2.glb'),
  ('outfit_f4_3', 'outfit', 'char_f4', 'female', 2, 450, 0, '二次元痛包套装', 'Ita-Bag Streetwear', 'models/outfits/f4_3.glb'),
  ('outfit_f4_4', 'outfit', 'char_f4', 'female', 3, 750, 0, '转正答辩学院风', 'Return-Offer Preppy', 'models/outfits/f4_4.glb'),
  ('outfit_f4_5', 'outfit', 'char_f4', 'female', 4, 1200, 0, '整顿职场反光马甲', 'Chaos-Intern Hi-Vis', 'models/outfits/f4_5.glb');
`

type Store struct {
	DB *sql.DB
}

type userRow struct {
	id               string
	username         string
	passwordHash     string
	passwordSalt     string
	coins            int
	rankPoints       int
	region           string
	wins             int
	gamesPlayed      int
	equippedCharID   string
	equippedOutfitID string
	preferredLang    string
	createdAt        int64
}

func Open(dbPath string) (*Store, error) {
	if dbPath == "" {
		dbPath = ":memory:"
	}
	isMem := dbPath == ":memory:" || strings.Contains(dbPath, "mode=memory")
	if !isMem && !strings.HasPrefix(dbPath, "file:") {
		dir := filepath.Dir(dbPath)
		if dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("mkdir db dir: %w", err)
			}
		}
	}

	dsn := dbPath
	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	dsn += sep + "_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)"

	sqldb, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	if isMem {
		sqldb.SetMaxOpenConns(1)
	} else {
		sqldb.SetMaxOpenConns(8)
	}

	if _, err := sqldb.Exec(initSchemaAndSeedSQL); err != nil {
		_ = sqldb.Close()
		return nil, fmt.Errorf("init schema: %w", err)
	}
	// Forward-compatibility if opening an older DB file without participants_csv
	_, _ = sqldb.Exec(`ALTER TABLE match_logs ADD COLUMN participants_csv TEXT NOT NULL DEFAULT ''`)

	return &Store{DB: sqldb}, nil
}

func (s *Store) Close() error {
	if s == nil || s.DB == nil {
		return nil
	}
	return s.DB.Close()
}

func normalizeLang(lang string) string {
	if strings.ToLower(strings.TrimSpace(lang)) == "en" {
		return "en"
	}
	return "zh"
}

func (s *Store) loadInventory(userID string) ([]string, error) {
	rows, err := s.DB.Query(`SELECT item_id FROM user_inventory WHERE user_id = ?`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	inv := make([]string, 0, 8)
	for rows.Next() {
		var itemID string
		if err := rows.Scan(&itemID); err != nil {
			return nil, err
		}
		inv = append(inv, itemID)
	}
	return inv, rows.Err()
}

func rowToProfile(r userRow, inv []string) *types.UserProfile {
	if inv == nil {
		inv = make([]string, 0)
	}
	chars := make([]string, 0, 4)
	outfits := make([]string, 0, 8)
	for _, id := range inv {
		if strings.HasPrefix(id, "char_") {
			chars = append(chars, id)
		} else if strings.HasPrefix(id, "outfit_") {
			outfits = append(outfits, id)
		}
	}
	region := r.region
	if region == "" {
		region = catalog.DefaultRegion
	}
	return &types.UserProfile{
		ID:               r.id,
		Username:         r.username,
		Coins:            r.coins,
		RankPoints:       r.rankPoints,
		Region:           region,
		Wins:             r.wins,
		GamesPlayed:      r.gamesPlayed,
		EquippedCharID:   r.equippedCharID,
		EquippedOutfitID: r.equippedOutfitID,
		PreferredLang:    normalizeLang(r.preferredLang),
		Inventory:        inv,
		UnlockedChars:    chars,
		UnlockedOutfits:  outfits,
	}
}

func scanUserRow(scanner interface{ Scan(dest ...any) error }) (userRow, error) {
	var r userRow
	err := scanner.Scan(
		&r.id,
		&r.username,
		&r.passwordHash,
		&r.passwordSalt,
		&r.coins,
		&r.rankPoints,
		&r.region,
		&r.wins,
		&r.gamesPlayed,
		&r.equippedCharID,
		&r.equippedOutfitID,
		&r.preferredLang,
		&r.createdAt,
	)
	return r, err
}

const selectUserCols = `id, username, password_hash, password_salt, coins, rank_points, region, wins, games_played, equipped_char_id, equipped_outfit_id, preferred_lang, created_at`

func (s *Store) RegisterUser(username, password, lang, region string) (*types.UserProfile, int, error) {
	uname := strings.TrimSpace(username)
	if !usernameRegex.MatchString(uname) {
		return nil, 400, errors.New("Username must be 3-20 chars (letters, numbers, _)")
	}
	if len(password) < 6 || len(password) > 72 {
		return nil, 400, errors.New("Password must be 6-72 characters")
	}

	var existingID string
	err := s.DB.QueryRow(`SELECT id FROM users WHERE username = ?`, uname).Scan(&existingID)
	if err == nil {
		return nil, 409, errors.New("Username already taken")
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, 500, err
	}

	userID := "u_" + auth.RandomHex(8)
	now := time.Now().UnixMilli()
	validRegion := catalog.NormalizeRegion(region)
	validLang := normalizeLang(lang)
	// (the last digit of the id is as random as any: even or odd)
	starter := starters[int(userID[len(userID)-1])%len(starters)]
	hash, salt := auth.HashPassword(password, "")

	tx, err := s.DB.Begin()
	if err != nil {
		return nil, 500, err
	}
	defer func() { _ = tx.Rollback() }()

	_, err = tx.Exec(
		`INSERT INTO users (id, username, password_hash, password_salt, coins, rank_points, region, wins, games_played, equipped_char_id, equipped_outfit_id, preferred_lang, created_at)
		 VALUES (?, ?, ?, ?, 300, 1000, ?, 0, 0, ?, ?, ?, ?)`,
		userID, uname, hash, salt, validRegion, starter[0], starter[1], validLang, now,
	)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, 409, errors.New("Username already taken")
		}
		return nil, 500, err
	}

	for _, itemID := range defaultUnlocks {
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO user_inventory (user_id, item_id, unlocked_at) VALUES (?, ?, ?)`,
			userID, itemID, now,
		); err != nil {
			return nil, 500, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, 500, err
	}

	prof, err := s.GetUserProfile(userID)
	if err != nil {
		return nil, 500, err
	}
	return prof, 200, nil
}

func (s *Store) LoginUser(username, password, region string) (*types.UserProfile, int, error) {
	uname := strings.TrimSpace(username)
	r, err := scanUserRow(s.DB.QueryRow(`SELECT `+selectUserCols+` FROM users WHERE username = ?`, uname))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, 401, errors.New("Invalid username or password")
	}
	if err != nil {
		return nil, 500, err
	}
	if !auth.VerifyPassword(password, r.passwordHash, r.passwordSalt) {
		return nil, 401, errors.New("Invalid username or password")
	}

	trimmedReg := strings.ToUpper(strings.TrimSpace(region))
	if trimmedReg != "" && catalog.NormalizeRegion(trimmedReg) == trimmedReg && trimmedReg != r.region {
		if _, err := s.DB.Exec(`UPDATE users SET region = ? WHERE id = ?`, trimmedReg, r.id); err == nil {
			r.region = trimmedReg
		}
	}

	inv, err := s.loadInventory(r.id)
	if err != nil {
		return nil, 500, err
	}
	return rowToProfile(r, inv), 200, nil
}

func (s *Store) GetUserProfile(userID string) (*types.UserProfile, error) {
	r, err := scanUserRow(s.DB.QueryRow(`SELECT `+selectUserCols+` FROM users WHERE id = ?`, userID))
	if err != nil {
		return nil, err
	}
	inv, err := s.loadInventory(userID)
	if err != nil {
		return nil, err
	}
	return rowToProfile(r, inv), nil
}

func (s *Store) UpdateLang(userID, lang string) error {
	_, err := s.DB.Exec(`UPDATE users SET preferred_lang = ? WHERE id = ?`, normalizeLang(lang), userID)
	return err
}

func containsStr(slice []string, target string) bool {
	for _, s := range slice {
		if s == target {
			return true
		}
	}
	return false
}

func (s *Store) BuyCatalogItem(userID, itemID string) (*types.UserProfile, int, error) {
	charDef, isChar := catalog.GetCharacter(itemID)
	outfitDef, isOutfit := catalog.GetOutfit(itemID)
	if !isChar && !isOutfit {
		return nil, 404, errors.New("Item not found")
	}

	prof, err := s.GetUserProfile(userID)
	if errors.Is(err, sql.ErrNoRows) || prof == nil {
		return nil, 404, errors.New("User not found")
	}
	if err != nil {
		return nil, 500, err
	}

	if containsStr(prof.Inventory, itemID) {
		return nil, 409, errors.New("Already owned")
	}
	if isOutfit && !containsStr(prof.Inventory, outfitDef.CharID) {
		return nil, 400, errors.New("Unlock the character first")
	}

	price := outfitDef.Price
	if isChar {
		price = charDef.Price
	}
	if prof.Coins < price {
		return nil, 400, errors.New("Not enough overtime pay")
	}

	now := time.Now().UnixMilli()
	tx, err := s.DB.Begin()
	if err != nil {
		return nil, 500, err
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.Exec(`UPDATE users SET coins = coins - ? WHERE id = ? AND coins >= ?`, price, userID, price)
	if err != nil {
		return nil, 500, err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return nil, 400, errors.New("Not enough overtime pay")
	}

	if _, err := tx.Exec(
		`INSERT OR IGNORE INTO user_inventory (user_id, item_id, unlocked_at) VALUES (?, ?, ?)`,
		userID, itemID, now,
	); err != nil {
		return nil, 500, err
	}

	if isChar {
		starterOutfitID := fmt.Sprintf("outfit_%s_1", strings.TrimPrefix(charDef.ID, "char_"))
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO user_inventory (user_id, item_id, unlocked_at) VALUES (?, ?, ?)`,
			userID, starterOutfitID, now,
		); err != nil {
			return nil, 500, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, 500, err
	}

	updated, err := s.GetUserProfile(userID)
	if err != nil {
		return nil, 500, err
	}
	return updated, 200, nil
}

func (s *Store) EquipLoadout(userID, charID, outfitID string) (*types.UserProfile, int, error) {
	prof, err := s.GetUserProfile(userID)
	if errors.Is(err, sql.ErrNoRows) || prof == nil {
		return nil, 404, errors.New("User not found")
	}
	if err != nil {
		return nil, 500, err
	}

	outfit, ok := catalog.GetOutfit(outfitID)
	if !ok || outfit.CharID != charID {
		return nil, 400, errors.New("Outfit does not match character")
	}
	if !containsStr(prof.Inventory, charID) || !containsStr(prof.Inventory, outfitID) {
		return nil, 403, errors.New("Item not unlocked")
	}

	if _, err := s.DB.Exec(
		`UPDATE users SET equipped_char_id = ?, equipped_outfit_id = ? WHERE id = ?`,
		charID, outfitID, userID,
	); err != nil {
		return nil, 500, err
	}

	updated, err := s.GetUserProfile(userID)
	if err != nil {
		return nil, 500, err
	}
	return updated, 200, nil
}

func (s *Store) SettleMatch(
	roomID, gameMode string,
	winnerUserID *string,
	participants []string,
	opts types.MatchSettleOptions,
) (map[string]types.UserMatchSettlement, error) {
	settlements := make(map[string]types.UserMatchSettlement)
	seen := make(map[string]bool, len(participants))
	uniqueIDs := make([]string, 0, len(participants))
	for _, uid := range participants {
		uid = strings.TrimSpace(uid)
		if uid != "" && !seen[uid] {
			seen[uid] = true
			uniqueIDs = append(uniqueIDs, uid)
		}
	}
	if len(uniqueIDs) == 0 {
		return settlements, nil
	}

	var existingRoom string
	err := s.DB.QueryRow(`SELECT room_id FROM match_logs WHERE room_id = ?`, roomID).Scan(&existingRoom)
	if err == nil {
		return settlements, nil // Idempotent guard
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	isOnlinePvP := len(uniqueIDs) >= 2
	mode := opts.Mode
	if mode == "" {
		if isOnlinePvP {
			mode = "online"
		} else {
			mode = "solo"
		}
	}
	diffIdx := catalog.ParseAiDifficulty(opts.MaxBotDifficulty, 1)

	winReward := opts.WinReward
	if winReward <= 0 {
		if isOnlinePvP {
			winReward = catalog.OnlineWinCoins
		} else {
			winReward = catalog.AiWinCoins[diffIdx]
		}
	}
	playReward := opts.PlayReward
	if playReward <= 0 {
		if isOnlinePvP {
			playReward = catalog.OnlinePlayCoins
		} else {
			playReward = catalog.AiPlayCoins
		}
	}

	rpWin := catalog.RankSoloWin[diffIdx]
	rpLoss := catalog.RankSoloLoss
	if isOnlinePvP {
		rpWin = catalog.RankOnlineWin
		rpLoss = catalog.RankOnlineLoss
	}
	if !catalog.IsRankedMode(gameMode) {
		rpWin, rpLoss = 0, 0
	}

	tx, err := s.DB.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	currentRP := make(map[string]int, len(uniqueIDs))
	for _, uid := range uniqueIDs {
		var rp int
		if err := tx.QueryRow(`SELECT rank_points FROM users WHERE id = ?`, uid).Scan(&rp); err == nil {
			currentRP[uid] = rp
		} else {
			currentRP[uid] = 1000
		}
	}

	now := time.Now().UnixMilli()
	var winVal any
	if winnerUserID != nil && *winnerUserID != "" {
		winVal = *winnerUserID
	}
	participantsCSV := "," + strings.Join(uniqueIDs, ",") + ","

	res, err := tx.Exec(
		`INSERT OR IGNORE INTO match_logs (room_id, winner_user_id, mode, game_mode, human_count, reward_coins, participants_csv, ended_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		roomID, winVal, mode, catalog.ParseGameMode(gameMode), len(uniqueIDs), winReward, participantsCSV, now,
	)
	if err != nil {
		return nil, err
	}
	inserted, _ := res.RowsAffected()
	if inserted == 0 {
		return settlements, nil
	}

	for _, uid := range uniqueIDs {
		isWin := winnerUserID != nil && *winnerUserID == uid
		coinsDelta := playReward
		rankDelta := rpLoss
		winInc := 0
		if isWin {
			coinsDelta = winReward
			rankDelta = rpWin
			winInc = 1
		}
		newRP := currentRP[uid] + rankDelta
		if newRP < 0 {
			newRP = 0
		}
		settlements[uid] = types.UserMatchSettlement{
			UserID:        uid,
			CoinsDelta:    coinsDelta,
			RankDelta:     rankDelta,
			NewRankPoints: newRP,
		}
		if _, err := tx.Exec(
			`UPDATE users
			 SET coins = coins + ?,
			     wins = wins + ?,
			     games_played = games_played + 1,
			     rank_points = MAX(0, rank_points + ?)
			 WHERE id = ?`,
			coinsDelta, winInc, rankDelta, uid,
		); err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return settlements, nil
}

func (s *Store) GetLeaderboard(scope, region, currentUserID string) (*types.LeaderboardResult, error) {
	validRegion := catalog.NormalizeRegion(region)
	isRegionScope := strings.ToLower(strings.TrimSpace(scope)) == "region"

	var (
		rows *sql.Rows
		err  error
	)
	if isRegionScope {
		rows, err = s.DB.Query(
			`SELECT id, username, rank_points, wins, region, equipped_char_id
			 FROM users
			 WHERE region = ?
			 ORDER BY rank_points DESC, wins DESC, created_at ASC
			 LIMIT 50`,
			validRegion,
		)
	} else {
		rows, err = s.DB.Query(
			`SELECT id, username, rank_points, wins, region, equipped_char_id
			 FROM users
			 ORDER BY rank_points DESC, wins DESC, created_at ASC
			 LIMIT 50`,
		)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	entries := make([]types.LeaderboardEntry, 0, 50)
	for rows.Next() {
		var e types.LeaderboardEntry
		if err := rows.Scan(&e.UserID, &e.Username, &e.RankPoints, &e.Wins, &e.Region, &e.EquippedCharID); err != nil {
			return nil, err
		}
		if e.Region == "" {
			e.Region = catalog.DefaultRegion
		}
		e.Rank = len(entries) + 1
		entries = append(entries, e)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	result := &types.LeaderboardResult{
		Entries: entries,
		MyRank:  nil,
		MyEntry: nil,
	}
	if currentUserID == "" {
		return result, nil
	}

	for i := range entries {
		if entries[i].UserID == currentUserID {
			rk := entries[i].Rank
			cp := entries[i]
			result.MyRank = &rk
			result.MyEntry = &cp
			return result, nil
		}
	}

	var (
		me        types.LeaderboardEntry
		createdAt int64
	)
	err = s.DB.QueryRow(
		`SELECT id, username, rank_points, wins, region, equipped_char_id, created_at FROM users WHERE id = ?`,
		currentUserID,
	).Scan(&me.UserID, &me.Username, &me.RankPoints, &me.Wins, &me.Region, &me.EquippedCharID, &createdAt)
	if errors.Is(err, sql.ErrNoRows) {
		return result, nil
	}
	if err != nil {
		return nil, err
	}
	if me.Region == "" {
		me.Region = catalog.DefaultRegion
	}
	if isRegionScope && me.Region != validRegion {
		return result, nil
	}

	var higherCnt int
	if isRegionScope {
		err = s.DB.QueryRow(
			`SELECT COUNT(*) FROM users
			 WHERE region = ?
			   AND (rank_points > ? OR (rank_points = ? AND wins > ?) OR (rank_points = ? AND wins = ? AND created_at < ?))`,
			validRegion, me.RankPoints, me.RankPoints, me.Wins, me.RankPoints, me.Wins, createdAt,
		).Scan(&higherCnt)
	} else {
		err = s.DB.QueryRow(
			`SELECT COUNT(*) FROM users
			 WHERE rank_points > ? OR (rank_points = ? AND wins > ?) OR (rank_points = ? AND wins = ? AND created_at < ?)`,
			me.RankPoints, me.RankPoints, me.Wins, me.RankPoints, me.Wins, createdAt,
		).Scan(&higherCnt)
	}
	if err != nil {
		return nil, err
	}

	myRank := higherCnt + 1
	me.Rank = myRank
	result.MyRank = &myRank
	result.MyEntry = &me
	return result, nil
}

func (s *Store) GetFriendsAndInvites(userID string) (*types.FriendsAndInvitesResult, error) {
	now := time.Now().UnixMilli()
	minCreatedAt := now - catalog.InviteTTLMs

	_, _ = s.DB.Exec(`DELETE FROM room_invites WHERE expires_at <= ? OR created_at < ?`, now, minCreatedAt)

	fRows, err := s.DB.Query(
		`SELECT
		   CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END AS other_id,
		   u.username,
		   u.rank_points,
		   u.region,
		   u.equipped_char_id,
		   f.status,
		   f.user_id AS requester_id
		 FROM friendships f
		 JOIN users u ON u.id = CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
		 WHERE f.user_id = ? OR f.friend_id = ?
		 ORDER BY f.created_at DESC`,
		userID, userID, userID, userID,
	)
	if err != nil {
		return nil, err
	}
	defer fRows.Close()

	friends := make([]types.FriendItem, 0)
	incoming := make([]types.FriendItem, 0)
	outgoing := make([]types.FriendItem, 0)
	seen := make(map[string]bool)

	for fRows.Next() {
		var (
			item        types.FriendItem
			rawStatus   string
			requesterID string
		)
		if err := fRows.Scan(
			&item.UserID,
			&item.Username,
			&item.RankPoints,
			&item.Region,
			&item.EquippedCharID,
			&rawStatus,
			&requesterID,
		); err != nil {
			return nil, err
		}
		if seen[item.UserID] {
			continue
		}
		seen[item.UserID] = true
		if item.Region == "" {
			item.Region = catalog.DefaultRegion
		}

		if rawStatus == "accepted" {
			item.Status = "accepted"
			friends = append(friends, item)
		} else if requesterID == userID {
			item.Status = "pending_out"
			outgoing = append(outgoing, item)
		} else {
			item.Status = "pending_in"
			incoming = append(incoming, item)
		}
	}
	if err := fRows.Err(); err != nil {
		return nil, err
	}

	iRows, err := s.DB.Query(
		`SELECT i.id, i.from_user_id, u.username AS from_username, i.room_id, i.room_code, i.game_mode, i.expires_at
		 FROM room_invites i
		 JOIN users u ON u.id = i.from_user_id
		 WHERE i.to_user_id = ? AND i.expires_at > ? AND i.created_at >= ?
		 ORDER BY i.created_at DESC
		 LIMIT 20`,
		userID, now, minCreatedAt,
	)
	if err != nil {
		return nil, err
	}
	defer iRows.Close()

	invites := make([]types.RoomInviteItem, 0)
	for iRows.Next() {
		var inv types.RoomInviteItem
		var rawMode string
		if err := iRows.Scan(
			&inv.ID,
			&inv.FromUserID,
			&inv.FromUsername,
			&inv.RoomID,
			&inv.RoomCode,
			&rawMode,
			&inv.ExpiresAt,
		); err != nil {
			return nil, err
		}
		inv.GameMode = catalog.ParseGameMode(rawMode)
		invites = append(invites, inv)
	}
	if err := iRows.Err(); err != nil {
		return nil, err
	}

	return &types.FriendsAndInvitesResult{
		Friends:          friends,
		IncomingRequests: incoming,
		OutgoingRequests: outgoing,
		RoomInvites:      invites,
	}, nil
}

func (s *Store) SendFriendRequest(userID, targetUsername string) (string, int, error) {
	targetName := strings.TrimSpace(targetUsername)
	if targetName == "" {
		return "", 400, errors.New("Username is required")
	}

	var targetID string
	err := s.DB.QueryRow(`SELECT id FROM users WHERE username = ?`, targetName).Scan(&targetID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", 404, errors.New("User not found")
	}
	if err != nil {
		return "", 500, err
	}
	if targetID == userID {
		return "", 400, errors.New("Cannot add yourself as a friend")
	}

	rows, err := s.DB.Query(
		`SELECT user_id, friend_id, status FROM friendships
		 WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`,
		userID, targetID, targetID, userID,
	)
	if err != nil {
		return "", 500, err
	}
	type fEdge struct {
		u, f, st string
	}
	edges := make([]fEdge, 0, 2)
	for rows.Next() {
		var e fEdge
		if err := rows.Scan(&e.u, &e.f, &e.st); err != nil {
			_ = rows.Close()
			return "", 500, err
		}
		edges = append(edges, e)
	}
	_ = rows.Close()

	for _, e := range edges {
		if e.st == "accepted" {
			return "", 409, errors.New("Already friends")
		}
		if e.u == userID && e.f == targetID {
			return "", 409, errors.New("Friend request already sent")
		}
		if e.u == targetID && e.f == userID {
			if _, err := s.DB.Exec(
				`UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?`,
				targetID, userID,
			); err != nil {
				return "", 500, err
			}
			return "accepted", 200, nil
		}
	}

	if _, err := s.DB.Exec(
		`INSERT INTO friendships (user_id, friend_id, status, created_at) VALUES (?, ?, 'pending', ?)`,
		userID, targetID, time.Now().UnixMilli(),
	); err != nil {
		return "", 500, err
	}
	return "pending", 200, nil
}

func (s *Store) RespondFriendRequest(userID, requesterID string, accept bool) (int, error) {
	reqID := strings.TrimSpace(requesterID)
	if reqID == "" {
		return 400, errors.New("requesterId is required")
	}

	var status string
	err := s.DB.QueryRow(
		`SELECT status FROM friendships WHERE user_id = ? AND friend_id = ?`,
		reqID, userID,
	).Scan(&status)
	if errors.Is(err, sql.ErrNoRows) || status != "pending" {
		return 404, errors.New("Pending friend request not found")
	}
	if err != nil {
		return 500, err
	}

	if accept {
		_, err = s.DB.Exec(`UPDATE friendships SET status = 'accepted' WHERE user_id = ? AND friend_id = ?`, reqID, userID)
	} else {
		_, err = s.DB.Exec(`DELETE FROM friendships WHERE user_id = ? AND friend_id = ?`, reqID, userID)
	}
	if err != nil {
		return 500, err
	}
	return 200, nil
}

func (s *Store) RemoveFriend(userID, friendID string) error {
	_, err := s.DB.Exec(
		`DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)`,
		userID, friendID, friendID, userID,
	)
	return err
}

func (s *Store) CreateRoomInvite(fromUserID, toUserID, roomID, roomCode, gameMode string) (inviteID string, expiresAt int64, status int, err error) {
	if strings.TrimSpace(toUserID) == "" || strings.TrimSpace(roomID) == "" || strings.TrimSpace(roomCode) == "" {
		return "", 0, 400, errors.New("friendId, roomId, and roomCode are required")
	}

	var okFlag int
	qErr := s.DB.QueryRow(
		`SELECT 1 FROM friendships
		 WHERE status = 'accepted'
		   AND ((user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?))`,
		fromUserID, toUserID, toUserID, fromUserID,
	).Scan(&okFlag)
	if errors.Is(qErr, sql.ErrNoRows) {
		return "", 0, 403, errors.New("You can only invite accepted friends")
	}
	if qErr != nil {
		return "", 0, 500, qErr
	}

	now := time.Now().UnixMilli()
	expiresAt = now + catalog.InviteTTLMs
	inviteID = "inv_" + auth.RandomHex(8)
	validMode := catalog.ParseGameMode(gameMode)
	cleanCode := strings.ToUpper(strings.TrimSpace(roomCode))

	tx, txErr := s.DB.Begin()
	if txErr != nil {
		return "", 0, 500, txErr
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(
		`DELETE FROM room_invites WHERE from_user_id = ? AND to_user_id = ? AND room_id = ?`,
		fromUserID, toUserID, roomID,
	); err != nil {
		return "", 0, 500, err
	}
	if _, err := tx.Exec(
		`INSERT INTO room_invites (id, from_user_id, to_user_id, room_id, room_code, game_mode, created_at, expires_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		inviteID, fromUserID, toUserID, roomID, cleanCode, validMode, now, expiresAt,
	); err != nil {
		return "", 0, 500, err
	}
	if err := tx.Commit(); err != nil {
		return "", 0, 500, err
	}
	return inviteID, expiresAt, 200, nil
}

func (s *Store) DismissRoomInvite(userID, inviteID string) error {
	_, err := s.DB.Exec(`DELETE FROM room_invites WHERE id = ? AND to_user_id = ?`, inviteID, userID)
	return err
}

func (s *Store) GetRecentMatches(userID string, limit int) ([]types.RecentMatchItem, error) {
	safeLimit := limit
	if safeLimit <= 0 {
		safeLimit = 15
	}
	if safeLimit > 50 {
		safeLimit = 50
	}

	rows, err := s.DB.Query(
		`SELECT room_id, winner_user_id, mode, game_mode, human_count, reward_coins, ended_at
		 FROM match_logs
		 WHERE winner_user_id = ? OR participants_csv LIKE ?
		 ORDER BY ended_at DESC
		 LIMIT ?`,
		userID, "%,"+userID+",%", safeLimit,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	matches := make([]types.RecentMatchItem, 0, safeLimit)
	for rows.Next() {
		var m types.RecentMatchItem
		var winNull sql.NullString
		var rawMode string
		if err := rows.Scan(
			&m.RoomID,
			&winNull,
			&m.Mode,
			&rawMode,
			&m.HumanCount,
			&m.RewardCoins,
			&m.EndedAt,
		); err != nil {
			return nil, err
		}
		if winNull.Valid {
			w := winNull.String
			m.WinnerUserID = &w
			m.Won = w == userID
		}
		m.GameMode = catalog.ParseGameMode(rawMode)
		matches = append(matches, m)
	}
	return matches, rows.Err()
}

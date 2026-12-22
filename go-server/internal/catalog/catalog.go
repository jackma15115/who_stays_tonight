package catalog

import (
	"fmt"
	"math/rand"
	"strings"

	"overtime-liars/go-server/internal/types"
)

const (
	ProtocolVersion = 2
	TableSize       = 4
	DefaultRegion   = "AS-SE"
	InviteTTLMs     = 15 * 60 * 1000

	OnlineWinCoins  = 200
	OnlinePlayCoins = 40
	AiPlayCoins     = 15

	RankOnlineWin  = 32
	RankOnlineLoss = -20
	RankSoloLoss   = -8
)

var (
	AiWinCoins  = [4]int{60, 90, 130, 180}
	RankSoloWin = [4]int{5, 10, 16, 22}

	Regions = []string{
		"AS-E", "AS-SE", "AS-S", "OC",
		"EU-W", "EU-E", "ME", "AF",
		"NA-W", "NA-E", "SA",
	}

	RegionNeighbors = map[string][]string{
		"AS-E":  {"AS-SE", "OC"},
		"AS-SE": {"AS-E", "AS-S", "OC"},
		"AS-S":  {"AS-SE", "ME"},
		"OC":    {"AS-SE", "AS-E"},
		"EU-W":  {"EU-E", "AF", "NA-E"},
		"EU-E":  {"EU-W", "ME"},
		"ME":    {"EU-E", "AS-S", "AF"},
		"AF":    {"EU-W", "ME"},
		"NA-W":  {"NA-E", "SA"},
		"NA-E":  {"NA-W", "SA", "EU-W"},
		"SA":    {"NA-E", "NA-W"},
	}

	// WorkApps matches shared/constants.ts WORK_APPS wire IDs 100% ("slack", "teams", "gchat", ...).
	WorkApps = []string{
		"slack", "teams", "gchat", "lark", "gmail", "whatsapp", "wechat",
	}

	QuickEmojis = []string{
		"😅", "🤡", "💀", "🔥", "👀", "💻", "☕", "🙏",
	}

	Characters = []types.CharacterDef{
		{
			ID:        "char_m1",
			Gender:    "male",
			IsDefault: true,
			Price:     0,
			Name:      types.LocalizedText{Zh: "阿杰", En: "Jay"},
			Role:      types.LocalizedText{Zh: "老牌公关", En: "Veteran Fixer"},
			SkinTone:  "#e2b89b",
			HairColor: "#1f1c1a",
			AssetKey:  "models/chars/m1_base.glb",
		},
		{
			ID:        "char_f1",
			Gender:    "female",
			IsDefault: true,
			Price:     0,
			Name:      types.LocalizedText{Zh: "温宁", En: "Vera"},
			Role:      types.LocalizedText{Zh: "冷面律师", En: "Trial Counsel"},
			SkinTone:  "#ebcab2",
			HairColor: "#29201c",
			AssetKey:  "models/chars/f1_base.glb",
		},
		{
			ID:        "char_m2",
			Gender:    "male",
			IsDefault: false,
			Price:     600,
			Name:      types.LocalizedText{Zh: "老周", En: "Master Zhou"},
			Role:      types.LocalizedText{Zh: "笑面副总", En: "Smiling VP"},
			SkinTone:  "#d7a98c",
			HairColor: "#2c2623",
			AssetKey:  "models/chars/m2_base.glb",
		},
		{
			ID:        "char_m3",
			Gender:    "male",
			IsDefault: false,
			Price:     800,
			Name:      types.LocalizedText{Zh: "韩默", En: "Mo"},
			Role:      types.LocalizedText{Zh: "夜班调查员", En: "Night Investigator"},
			SkinTone:  "#dfb294",
			HairColor: "#3a3532",
			AssetKey:  "models/chars/m3_base.glb",
		},
		{
			ID:        "char_m4",
			Gender:    "male",
			IsDefault: false,
			Price:     1000,
			Name:      types.LocalizedText{Zh: "陆川", En: "Chuan"},
			Role:      types.LocalizedText{Zh: "金牌销售", En: "Top Salesman"},
			SkinTone:  "#e8c1a6",
			HairColor: "#3d2c20",
			AssetKey:  "models/chars/m4_base.glb",
		},
		{
			ID:        "char_f2",
			Gender:    "female",
			IsDefault: false,
			Price:     600,
			Name:      types.LocalizedText{Zh: "沈曼", En: "Monica"},
			Role:      types.LocalizedText{Zh: "王牌经纪", En: "Star Broker"},
			SkinTone:  "#efd0ba",
			HairColor: "#231815",
			AssetKey:  "models/chars/f2_base.glb",
		},
		{
			ID:        "char_f3",
			Gender:    "female",
			IsDefault: false,
			Price:     800,
			Name:      types.LocalizedText{Zh: "唐棠", En: "Tang"},
			Role:      types.LocalizedText{Zh: "独立审计", En: "Forensic Auditor"},
			SkinTone:  "#e5bfa5",
			HairColor: "#1a1718",
			AssetKey:  "models/chars/f3_base.glb",
		},
		{
			ID:        "char_f4",
			Gender:    "female",
			IsDefault: false,
			Price:     1000,
			Name:      types.LocalizedText{Zh: "小夏", En: "Xia"},
			Role:      types.LocalizedText{Zh: "新来的替补", En: "Wildcard Sub"},
			SkinTone:  "#f1d4be",
			HairColor: "#4a3126",
			AssetKey:  "models/chars/f4_base.glb",
		},
	}

	Outfits []types.OutfitDef
)

type outfitTemplate struct {
	idx       int
	tier      int
	price     int
	accessory string
	palettes  map[string]struct {
		zh, en, top, acc, pants string
	}
}

var charBotPersona = map[string]types.LocalizedText{
	"char_m1": {Zh: "[AI] 阿杰", En: "[AI] Jay"},
	"char_f1": {Zh: "[AI] 温宁", En: "[AI] Vera"},
	"char_m2": {Zh: "[AI] 老周", En: "[AI] Master Zhou"},
	"char_m3": {Zh: "[AI] 韩默", En: "[AI] Mo"},
	"char_m4": {Zh: "[AI] 陆川", En: "[AI] Chuan"},
	"char_f2": {Zh: "[AI] 沈曼", En: "[AI] Monica"},
	"char_f3": {Zh: "[AI] 唐棠", En: "[AI] Tang"},
	"char_f4": {Zh: "[AI] 小夏", En: "[AI] Xia"},
}

var (
	charByID    = make(map[string]types.CharacterDef, 8)
	outfitByID  = make(map[string]types.OutfitDef, 40)
	regionSet   = make(map[string]bool, 11)
	emojiSet    = make(map[string]bool, 8)
	workAppNorm = map[string]string{
		"slack":       "slack",
		"teams":       "teams",
		"gchat":       "gchat",
		"googlechat":  "gchat",
		"google chat": "gchat",
		"lark":        "lark",
		"gmail":       "gmail",
		"whatsapp":    "whatsapp",
		"wechat":      "wechat",
	}
)

func init() {
	templates := []outfitTemplate{
		{
			idx: 1, tier: 1, price: 0, accessory: "lanyard",
			palettes: map[string]struct{ zh, en, top, acc, pants string }{
				"char_m1": {"深棕皮夹克", "Espresso Leather Jacket", "#4a3525", "#d4a373", "#1e1b18"},
				"char_f1": {"冷灰修身风衣", "Slate Tailored Trench", "#475569", "#e2e8f0", "#1e293b"},
				"char_m2": {"深海蓝马甲套", "Navy Waistcoat Set", "#1e3a5f", "#eab308", "#0f172a"},
				"char_m3": {"暗炭夜行冲锋衣", "Charcoal Field Shell", "#27272a", "#38bdf8", "#18181b"},
				"char_m4": {"墨绿古巴领衬衫", "Emerald Cuban Shirt", "#14532d", "#fde68a", "#1c1917"},
				"char_f2": {"勃艮第红西装", "Burgundy Power Blazer", "#6b1d2f", "#fbcfe8", "#1f1318"},
				"char_f3": {"英伦驼色格纹装", "Houndstooth Cape Coat", "#785a3c", "#fef08a", "#27201a"},
				"char_f4": {"撞色街头棒球服", "Varsity Bomber Jacket", "#312e81", "#fb923c", "#1e1b4b"},
			},
		},
		{
			idx: 2, tier: 2, price: 350, accessory: "eyemask",
			palettes: map[string]struct{ zh, en, top, acc, pants string }{
				"char_m1": {"霓虹雨夜机能装", "Neon RainRunner", "#0f172a", "#22d3ee", "#090d16"},
				"char_f1": {"极光冷青风衣", "Cyan Pulse Trench", "#164e63", "#67e8f9", "#082f49"},
				"char_m2": {"午夜电光夹克", "Cobalt Surge Jacket", "#1e1b4b", "#38bdf8", "#0f0e26"},
				"char_m3": {"幽灵潜行战术服", "Ghost Protocol Rig", "#111827", "#2dd4bf", "#030712"},
				"char_m4": {"霓虹街区夹克", "Shibuya Neon Bomber", "#3b0764", "#22d3ee", "#1b0330"},
				"char_f2": {"冷焰流光套裙", "Icefire Blazer", "#1e293b", "#38bdf8", "#0f172a"},
				"char_f3": {"深海荧光风衣", "Abyssal Cyan Coat", "#134e4a", "#5eead4", "#042f2e"},
				"char_f4": {"电玩城夜行卫衣", "Arcade Pulse Hoodie", "#1e1b4b", "#a855f7", "#0f172a"},
			},
		},
		{
			idx: 3, tier: 2, price: 450, accessory: "headphones",
			palettes: map[string]struct{ zh, en, top, acc, pants string }{
				"char_m1": {"九龙暗纹丝绒衫", "Kowloon Velvet Shirt", "#581c87", "#fbbf24", "#1e102e"},
				"char_f1": {"复古琥珀丝绒装", "Amber Velvet Suit", "#7c2d12", "#fde68a", "#291208"},
				"char_m2": {"老派教父大衣", "Syndicate Overcoat", "#3f2e21", "#f59e0b", "#1c1510"},
				"char_m3": {"暗金唱片骑士服", "Vinyl Rider Jacket", "#292524", "#fb923c", "#141211"},
				"char_m4": {"铜锣湾复古花衬", "Harbor Retro Silk", "#7f1d1d", "#fcd34d", "#260b0b"},
				"char_f2": {"鎏金岁月丝绒裙", "Golden Era Velvet", "#701a75", "#fde047", "#2e0a30"},
				"char_f3": {"旧港风衣礼装", "Vintage Noir Trench", "#422006", "#fbbf24", "#1c0f04"},
				"char_f4": {"复古卡带夹克", "Cassette Sunset Jacket", "#9a3412", "#fef08a", "#2e1107"},
			},
		},
		{
			idx: 4, tier: 3, price: 750, accessory: "tie",
			palettes: map[string]struct{ zh, en, top, acc, pants string }{
				"char_m1": {"黑金私人晚宴服", "Obsidian Tuxedo", "#111113", "#eab308", "#09090b"},
				"char_f1": {"曜石鎏金礼服", "Onyx & Gold Blazer", "#141418", "#fde047", "#09090c"},
				"char_m2": {"皇家黑金三件套", "Imperial Gold Bespoke", "#171717", "#facc15", "#0a0a0a"},
				"char_m3": {"暗夜公爵高领礼装", "Noir Duke Formal", "#0f141c", "#eab308", "#070a0f"},
				"char_m4": {"香槟金丝绒礼服", "Champagne Noir Suit", "#1c1917", "#fef08a", "#0c0a09"},
				"char_f2": {"午夜玫瑰晚礼服", "Midnight Gala Gown", "#181118", "#f59e0b", "#0d080d"},
				"char_f3": {"黑金审判官礼装", "Inquisitor Gold Suit", "#111827", "#facc15", "#060911"},
				"char_f4": {"黑金学院礼服", "Gilded Crest Blazer", "#141c18", "#fde047", "#090d0b"},
			},
		},
		{
			idx: 5, tier: 4, price: 1200, accessory: "blanket",
			palettes: map[string]struct{ zh, en, top, acc, pants string }{
				"char_m1": {"绯红暗夜大庄家", "Crimson House Dealer", "#7f1d1d", "#fbbf24", "#170909"},
				"char_f1": {"绯红裁决者披风", "Scarlet Arbiter Cloak", "#881337", "#fde047", "#19070d"},
				"char_m2": {"红桃庄主披肩礼服", "velvet Pit-Boss Mantle", "#691216", "#f59e0b", "#140607"},
				"char_m3": {"赤月猎手斗篷", "Blood-Moon Mantle", "#7c1724", "#fca5a5", "#140709"},
				"char_m4": {"绯红赌神大衣", "High-Stakes Scarlet", "#991b1b", "#fef08a", "#1c0808"},
				"char_f2": {"猩红女王斗篷礼装", "Crimson Queen Mantle", "#831843", "#fcd34d", "#1c0610"},
				"char_f3": {"红莲主审官披风", "Lotus Judge Mantle", "#7f1d1d", "#fdba74", "#170808"},
				"char_f4": {"绯红王牌挑战者", "Scarlet Wildcard Cape", "#9f1239", "#fde68a", "#1c060d"},
			},
		},
	}

	Outfits = make([]types.OutfitDef, 0, len(Characters)*len(templates))
	for _, c := range Characters {
		charByID[c.ID] = c
		shortID := strings.TrimPrefix(c.ID, "char_")
		for _, tpl := range templates {
			p := tpl.palettes[c.ID]
			o := types.OutfitDef{
				ID:          fmt.Sprintf("outfit_%s_%d", shortID, tpl.idx),
				CharID:      c.ID,
				Tier:        tpl.tier,
				Price:       tpl.price,
				IsDefault:   c.IsDefault && tpl.idx == 1,
				Name:        types.LocalizedText{Zh: p.zh, En: p.en},
				TopColor:    p.top,
				AccentColor: p.acc,
				PantsColor:  p.pants,
				Accessory:   tpl.accessory,
				AssetKey:    fmt.Sprintf("models/outfits/%s_%d.glb", shortID, tpl.idx),
			}
			Outfits = append(Outfits, o)
			outfitByID[o.ID] = o
		}
	}

	for _, r := range Regions {
		regionSet[r] = true
	}
	for _, e := range QuickEmojis {
		emojiSet[e] = true
	}
}

func GetCharacter(id string) (types.CharacterDef, bool) {
	c, ok := charByID[id]
	return c, ok
}

func GetOutfit(id string) (types.OutfitDef, bool) {
	o, ok := outfitByID[id]
	return o, ok
}

func GetOutfitsForCharacter(charID string) []types.OutfitDef {
	out := make([]types.OutfitDef, 0, 5)
	for _, o := range Outfits {
		if o.CharID == charID {
			out = append(out, o)
		}
	}
	return out
}

// IsRankedMode is whether a mode counts for the ranking. Pay and matches played count in every mode.
func IsRankedMode(mode string) bool {
	return ParseGameMode(mode) != "items"
}

func ParseGameMode(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "devil":
		return "devil"
	case "chaos":
		return "chaos"
	case "dice":
		return "dice"
	case "items":
		return "items"
	default:
		return "classic"
	}
}

func ParseAiDifficulty(raw int, fallback int) int {
	if raw < 0 {
		if fallback >= 0 && fallback <= 3 {
			return fallback
		}
		return 0
	}
	if raw > 3 {
		return 3
	}
	return raw
}

func NormalizeRegion(raw string) string {
	trimmed := strings.ToUpper(strings.TrimSpace(raw))
	if regionSet[trimmed] {
		return trimmed
	}
	return DefaultRegion
}

func NormalizeWorkApp(raw string) (string, bool) {
	key := strings.ToLower(strings.TrimSpace(raw))
	canon, ok := workAppNorm[key]
	return canon, ok
}

func IsValidQuickEmoji(e string) bool {
	return emojiSet[e]
}

// dressedSlots is what AI players may dress up in: the catalogue's slots that stand for caveman, socialite and
// cosplay (see client/src/stage/game/outfits.ts). Slot 1 is what they wear anyway. The same in worker/rooms.ts.
var dressedSlots = []int{2, 4, 5}

// MaxDressedBots is how many AI players at one table may be dressed up: the office stays an office.
const MaxDressedBots = 2

// IsDressedBot reports whether a seat is an AI player in something other than their usual clothes.
func IsDressedBot(bot bool, outfitID string) bool {
	return bot && !strings.HasSuffix(outfitID, "_1")
}

// CountDressedBots counts the AI players among these slots who are dressed up.
func CountDressedBots(slots []types.RoomSlotInit) int {
	n := 0
	for i := range slots {
		if IsDressedBot(slots[i].Bot, slots[i].OutfitID) {
			n++
		}
	}
	return n
}

// MakeBotSlot makes an AI player. dressedBots is how many AI players at the table are dressed up already.
func MakeBotSlot(difficulty int, usedCharIDs map[string]bool, dressedBots int) types.RoomSlotInit {
	validDiff := ParseAiDifficulty(difficulty, 1)
	pool := make([]types.CharacterDef, 0, len(Characters))
	if usedCharIDs != nil {
		for _, c := range Characters {
			if !usedCharIDs[c.ID] {
				pool = append(pool, c)
			}
		}
	}
	if len(pool) == 0 {
		pool = Characters
	}
	ch := pool[rand.Intn(len(pool))]
	if usedCharIDs != nil {
		usedCharIDs[ch.ID] = true
	}
	outfits := GetOutfitsForCharacter(ch.ID)
	// half of the time their usual clothes, otherwise one of the three with equal chance
	slot := 1
	if dressedBots < MaxDressedBots && rand.Intn(2) == 0 {
		slot = dressedSlots[rand.Intn(len(dressedSlots))]
	}
	outfit := outfits[0]
	for _, o := range outfits {
		if strings.HasSuffix(o.ID, fmt.Sprintf("_%d", slot)) {
			outfit = o
			break
		}
	}
	persona, ok := charBotPersona[ch.ID]
	if !ok {
		persona = types.LocalizedText{
			Zh: "[AI] " + ch.Name.Zh,
			En: "[AI] " + ch.Name.En,
		}
	}
	return types.RoomSlotInit{
		UserID:     nil,
		Name:       fmt.Sprintf("%s (Lv.%d)", persona.Zh, validDiff+1),
		Bot:        true,
		Difficulty: validDiff,
		CharID:     ch.ID,
		OutfitID:   outfit.ID,
	}
}

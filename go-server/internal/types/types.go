package types

// ServerMode defines the 3 deployment roles shared by both Golang and Cloudflare Workers backends.
type ServerMode string

const (
	ModeAllInOne   ServerMode = "ALL_IN_ONE"
	ModeGameMaster ServerMode = "GAME_MASTER"
	ModeGameUnit   ServerMode = "GAME_UNIT"
)

func ParseServerMode(raw string) ServerMode {
	switch raw {
	case "GAME_MASTER":
		return ModeGameMaster
	case "GAME_UNIT":
		return ModeGameUnit
	default:
		return ModeAllInOne
	}
}

type LocalizedText struct {
	Zh string `json:"zh"`
	En string `json:"en"`
}

type CharacterDef struct {
	ID        string        `json:"id"`
	Gender    string        `json:"gender"`
	Name      LocalizedText `json:"name"`
	Role      LocalizedText `json:"role"`
	Price     int           `json:"price"`
	IsDefault bool          `json:"isDefault"`
	AssetKey  string        `json:"assetKey"`
	SkinTone  string        `json:"skinTone"`
	HairColor string        `json:"hairColor"`
}

type OutfitDef struct {
	ID          string        `json:"id"`
	CharID      string        `json:"charId"`
	Tier        int           `json:"tier"`
	Name        LocalizedText `json:"name"`
	Price       int           `json:"price"`
	IsDefault   bool          `json:"isDefault"`
	AssetKey    string        `json:"assetKey"`
	TopColor    string        `json:"topColor"`
	PantsColor  string        `json:"pantsColor"`
	AccentColor string        `json:"accentColor"`
	Accessory   string        `json:"accessory"`
}

type UserProfile struct {
	ID               string   `json:"id"`
	Username         string   `json:"username"`
	Coins            int      `json:"coins"`
	RankPoints       int      `json:"rankPoints"`
	Region           string   `json:"region"`
	Wins             int      `json:"wins"`
	GamesPlayed      int      `json:"gamesPlayed"`
	EquippedCharID   string   `json:"equippedCharId"`
	EquippedOutfitID string   `json:"equippedOutfitId"`
	PreferredLang    string   `json:"preferredLang"`
	Inventory        []string `json:"inventory"`
	UnlockedChars    []string `json:"unlockedChars,omitempty"`
	UnlockedOutfits  []string `json:"unlockedOutfits,omitempty"`
}

type LeaderboardEntry struct {
	Rank           int    `json:"rank"`
	UserID         string `json:"userId"`
	Username       string `json:"username"`
	RankPoints     int    `json:"rankPoints"`
	Wins           int    `json:"wins"`
	Region         string `json:"region"`
	EquippedCharID string `json:"equippedCharId"`
}

type LeaderboardResult struct {
	Entries []LeaderboardEntry `json:"entries"`
	MyRank  *int               `json:"myRank"`
	MyEntry *LeaderboardEntry  `json:"myEntry"`
}

type FriendItem struct {
	UserID         string `json:"userId"`
	Username       string `json:"username"`
	RankPoints     int    `json:"rankPoints"`
	Region         string `json:"region"`
	EquippedCharID string `json:"equippedCharId"`
	Status         string `json:"status"` // "accepted" | "pending_in" | "pending_out"
}

type RoomInviteItem struct {
	ID           string `json:"id"`
	FromUserID   string `json:"fromUserId"`
	FromUsername string `json:"fromUsername"`
	RoomID       string `json:"roomId"`
	RoomCode     string `json:"roomCode"`
	GameMode     string `json:"gameMode"`
	ExpiresAt    int64  `json:"expiresAt"`
}

type FriendsAndInvitesResult struct {
	Friends          []FriendItem     `json:"friends"`
	IncomingRequests []FriendItem     `json:"incomingRequests"`
	OutgoingRequests []FriendItem     `json:"outgoingRequests"`
	RoomInvites      []RoomInviteItem `json:"roomInvites"`
}

type RecentMatchItem struct {
	RoomID       string  `json:"roomId"`
	WinnerUserID *string `json:"winnerUserId"`
	Mode         string  `json:"mode"`
	GameMode     string  `json:"gameMode"`
	HumanCount   int     `json:"humanCount"`
	RewardCoins  int     `json:"rewardCoins"`
	EndedAt      int64   `json:"endedAt"`
	Won          bool    `json:"won"`
}

type UserMatchSettlement struct {
	UserID        string `json:"userId"`
	CoinsDelta    int    `json:"coinsDelta"`
	RankDelta     int    `json:"rankDelta"`
	NewRankPoints int    `json:"newRankPoints"`
}

type MatchSettleOptions struct {
	Mode             string `json:"mode,omitempty"`
	MaxBotDifficulty int    `json:"maxBotDifficulty"`
	WinReward        int    `json:"winReward,omitempty"`
	PlayReward       int    `json:"playReward,omitempty"`
}

// --- Engine & Room Wire Types (100% parity with shared/protocol.ts) ---

type RoomSlotInit struct {
	UserID     *string `json:"userId"`
	Name       string  `json:"name"`
	Bot        bool    `json:"bot"`
	Difficulty int     `json:"difficulty"`
	CharID     string  `json:"charId"`
	OutfitID   string  `json:"outfitId"`
}

type RoomInit struct {
	RoomID            string         `json:"roomId"`
	IsPrivate         bool           `json:"isPrivate"`
	GameMode          string         `json:"gameMode"`
	AiDifficulty      int            `json:"aiDifficulty"`
	Code              string         `json:"code,omitempty"`
	MasterCallbackURL string         `json:"masterCallbackUrl,omitempty"`
	Slots             []RoomSlotInit `json:"slots"`
}

type PublicSeat struct {
	Seat         int      `json:"seat"`
	UserID       *string  `json:"userId"`
	Name         string   `json:"name"`
	Bot          bool     `json:"bot"`
	Difficulty   int      `json:"difficulty"`
	CharID       string   `json:"charId"`
	OutfitID     string   `json:"outfitId"`
	Alive        bool     `json:"alive"`
	Connected    bool     `json:"connected"`
	HandCount    int      `json:"handCount"`
	CheckedApps  []string `json:"checkedApps"`
	OvertimeApp  *string  `json:"overtimeApp"`
	EnergyDrinks int      `json:"energyDrinks"`
}

// NightMark is the wall clock as read at a moment: seconds since 23:52 at server time At (ms).
type NightMark struct {
	Wall float64 `json:"wall"`
	At   int64   `json:"at"`
}

type LastPlayInfo struct {
	Seat  int `json:"seat"`
	Count int `json:"count"`
	// Item mode only: the true card at the time of the play (it can have been changed since).
	Target string `json:"target,omitempty"`
}

// ItemEvent is something that was used, for everybody to see. N counts them through the match.
type ItemEvent struct {
	N    int    `json:"n"`
	Item string `json:"item"`
	// Who used it (more than one only for a break before the deal).
	Seats  []int `json:"seats"`
	Target *int  `json:"target"`
	// change: the new true card
	Card string `json:"card,omitempty"`
	// boss_call: the messages that are read now
	Apps []string `json:"apps,omitempty"`
	// tissue: too few would have been left, nobody gets away
	Void bool `json:"void,omitempty"`
}

// PublicItems is what everybody at the table sees of the items. Only there in the item mode.
type PublicItems struct {
	// By seat: how many, what was used in this round, who sits this round out.
	Counts []int     `json:"counts"`
	Used   []*string `json:"used"`
	Away   []bool    `json:"away"`
	// 1: play goes round as always, -1: the other way for the rest of the round
	TurnDir int `json:"turnDir"`
	// How many more messages the loser of this round has to open.
	Urges int `json:"urges"`
	// The last play cannot be called.
	Stamped bool `json:"stamped"`
	// Who has handed on the message that is due now: it cannot come back to them.
	Passed []int      `json:"passed"`
	Event  *ItemEvent `json:"event"`
}

// ItemPeek is a hand seen with a fruit, as it was then.
type ItemPeek struct {
	Seat  int      `json:"seat"`
	Cards []string `json:"cards"`
}

// PrivateItems is what only its owner is told. Only there in the item mode.
type PrivateItems struct {
	Mine []string `json:"mine"`
	// The hand seen in this round.
	Peek *ItemPeek `json:"peek"`
	// The secret choice before the deal.
	OnBreak bool `json:"onBreak"`
}

type RevealInfo struct {
	AccuserSeat    int      `json:"accuserSeat"`
	TargetSeat     int      `json:"targetSeat"`
	Cards          []string `json:"cards"`
	WasLie         bool     `json:"wasLie"`
	SpecialTrigger string   `json:"specialTrigger,omitempty"`
	PunishedSeats  []int    `json:"punishedSeats"`
	// Item mode only: the true card these were laid as.
	Target string `json:"target,omitempty"`
}

type DiceBid struct {
	Seat     int `json:"seat"`
	Quantity int `json:"quantity"`
	Face     int `json:"face"`
}

type DiceRevealInfo struct {
	CallerSeat    int           `json:"callerSeat"`
	BidderSeat    int           `json:"bidderSeat"`
	CallType      string        `json:"callType"` // "liar" | "spot_on"
	Bid           DiceBid       `json:"bid"`
	ActualCount   int           `json:"actualCount"`
	AllDice       map[int][]int `json:"allDice"`
	PunishedSeats []int         `json:"punishedSeats"`
}

type PhoneResultInfo struct {
	Seat    int    `json:"seat"`
	App     string `json:"app"`
	HitBomb bool   `json:"hitBomb"`
}

type ChatMessage struct {
	ID    string `json:"id"`
	Seat  int    `json:"seat"`
	Name  string `json:"name"`
	Text  string `json:"text,omitempty"`
	Emoji string `json:"emoji,omitempty"`
	// Key is set on lines spoken by AI seats: the key of the line in botLines (shared/i18n.ts), so a
	// client can show it in its own language. Text always carries the Chinese line as a fallback.
	Key string `json:"key,omitempty"`
	Ts  int64  `json:"ts"`
}

type PublicGameState struct {
	RoomID     string `json:"roomId"`
	Code       string `json:"code,omitempty"`
	IsPrivate  bool   `json:"isPrivate"`
	GameMode   string `json:"gameMode"`
	HostSeat   int    `json:"hostSeat"`
	Phase      string `json:"phase"`
	Round      int    `json:"round"`
	TargetCard string `json:"targetCard"`
	TurnSeat   int    `json:"turnSeat"`
	DeadlineMs int64  `json:"deadlineMs"`
	// When this match began (0: not yet): the clock on the wall is the same for everybody.
	StartedAt int64 `json:"startedAt"`
	// The wall clock of the match: the furthest that one of its people's pages has reported, read at server time At (nil: none yet).
	Night         *NightMark       `json:"night"`
	PileCount     int              `json:"pileCount"`
	LastPlay      *LastPlayInfo    `json:"lastPlay"`
	Reveal        *RevealInfo      `json:"reveal"`
	ChooserSeat   *int             `json:"chooserSeat"`
	PunishedSeat  *int             `json:"punishedSeat"`
	PunishQueue   []int            `json:"punishQueue"`
	PhoneResult   *PhoneResultInfo `json:"phoneResult"`
	CurrentBid    *DiceBid         `json:"currentBid"`
	DiceReveal    *DiceRevealInfo  `json:"diceReveal"`
	WinnerSeat    *int             `json:"winnerSeat"`
	RewardCoins   int              `json:"rewardCoins"`
	RankDeltaWin  int              `json:"rankDeltaWin"`
	RankDeltaLoss int              `json:"rankDeltaLoss"`
	Seats         []PublicSeat     `json:"seats"`
	// Item mode only.
	Items *PublicItems `json:"items,omitempty"`
}

// --- Distributed Cluster Protocol (GAME_MASTER <-> GAME_UNIT) ---

type UnitHealthResponse struct {
	OK            bool       `json:"ok"`
	Runtime       string     `json:"runtime"` // "golang" | "worker"
	Mode          ServerMode `json:"mode"`
	Region        string     `json:"region"`
	PublicURL     string     `json:"publicUrl"`
	WsBaseURL     string     `json:"wsBaseUrl"`
	ActiveRooms   int        `json:"activeRooms"`
	ActivePlayers int        `json:"activePlayers"`
	Ts            int64      `json:"ts"`
}

type UnitAllocateRequest struct {
	RoomID            string         `json:"roomId"`
	Region            string         `json:"region,omitempty"`
	IsPrivate         bool           `json:"isPrivate"`
	Code              string         `json:"code,omitempty"`
	GameMode          string         `json:"gameMode"`
	AiDifficulty      int            `json:"aiDifficulty"`
	MasterCallbackURL string         `json:"masterCallbackUrl,omitempty"`
	Slots             []RoomSlotInit `json:"slots"`
}

type UnitAllocateResponse struct {
	OK        bool              `json:"ok"`
	RoomID    string            `json:"roomId"`
	Code      string            `json:"code,omitempty"`
	GameMode  string            `json:"gameMode"`
	UnitURL   string            `json:"unitUrl"`
	WsBaseURL string            `json:"wsBaseUrl"`
	Tickets   map[string]string `json:"tickets"` // userId -> signed joinToken
}

type JoinUserPayload struct {
	UserID   string `json:"userId"`
	Name     string `json:"name"`
	CharID   string `json:"charId"`
	OutfitID string `json:"outfitId"`
}

type UnitJoinTokenRequest struct {
	RoomID string          `json:"roomId"`
	Code   string          `json:"code"`
	User   JoinUserPayload `json:"user"`
}

type UnitJoinTokenResponse struct {
	OK        bool   `json:"ok"`
	RoomID    string `json:"roomId"`
	Code      string `json:"code"`
	GameMode  string `json:"gameMode"`
	Ticket    string `json:"ticket"`
	UnitURL   string `json:"unitUrl"`
	WsBaseURL string `json:"wsBaseUrl"`
}

type ClusterSettleRequest struct {
	RoomID           string   `json:"roomId"`
	GameMode         string   `json:"gameMode"`
	WinnerUserID     *string  `json:"winnerUserId"`
	Participants     []string `json:"participants"`
	Mode             string   `json:"mode"`
	MaxBotDifficulty int      `json:"maxBotDifficulty"`
}

type ClusterSettleResponse struct {
	OK          bool                           `json:"ok"`
	Settlements map[string]UserMatchSettlement `json:"settlements"`
}

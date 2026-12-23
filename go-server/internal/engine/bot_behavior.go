package engine

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/types"
)

// The bot director: makes AI seats behave like people at the table.
//
// The rules engine decides what a bot plays. This layer decides everything around it:
//   - how long the bot thinks, by level, by kind of decision and by how hard the decision was;
//   - the small acts it performs meanwhile (a behaviour tree, see pickTurnAct and friends);
//   - when it sends an emoji or says a line.
//
// A room calls DirectorSync after every change of the game state. The director then plans the
// acting bot's move right away, sets the engine's think delay, and queues timed cues. The room
// sends each cue when its time comes (DirectorPopDue) and the engine plays the planned move when
// the think delay is over.
//
// Nothing here is sent ahead of time and nothing a cue carries depends on another seat's cards.
// The TypeScript twin is shared/botBehavior.ts: same tables, same order of random draws, so one
// seed gives the same plan in both. Keep the two files in step, line for line.

const (
	CueAct   = "act"
	CueEmoji = "emoji"
	CueChat  = "chat"
	// CueMutter: the seat may say a line under the breath now (the page picks the line, and whether).
	CueMutter = "mutter"

	displayCalm    = "calm"
	displayNeutral = "neutral"
	displayNervous = "nervous"
)

// SeatActs is every act name a seat can perform. Clients must ignore names they do not know.
var SeatActs = []string{
	"look_cards", "sort_cards", "hover_card", "look_seat", "stare", "avert_gaze", "look_pile",
	"peek_neighbor", "look_phone", "phone_hover", "nod", "shake_head", "shrug", "smirk", "fidget",
	"wipe_brow", "gulp", "sip_drink", "lean_in", "lean_back", "tap_table", "sigh", "laugh", "slump",
	"celebrate",
}

// BotCue is one thing an AI seat does at a given moment: an act, an emoji or a spoken line.
type BotCue struct {
	AtMs       int64  // server time at which the cue is due
	Seat       int    //
	Gen        int    // phase generation the cue belongs to; cues of an older generation are dropped
	Kind       string // CueAct | CueEmoji | CueChat | CueMutter
	Act        string
	TargetSeat int // seat the act is aimed at, or -1
	DurMs      int
	Intensity  float64
	Emoji      string
	LineKey    string // key of the spoken line (botLines in shared/i18n.ts, BotLinesZh here)
}

// BotPlan is what the acting bot settled on at the start of its turn.
type BotPlan struct {
	Gen        int
	Seat       int
	Kind       string // "turn" | "target" | "phone"
	move       aiMove
	TargetSeat int
	App        string
	Save       *ItemUse // item mode: used instead of opening the message
	ThinkMs    int64    // delay from the start of the phase to the move, already scaled by the pace
	MovesAtMs  int64    // a turn: when the move comes; 0 otherwise
	Display    string
	Staged     bool // true when the display is a deliberate false tell
}

type botMood struct {
	round   int
	intent  BotIntent
	display string
	staged  bool
	cards   int
}

type botLineSent struct {
	seat int
	atMs int64
}

// talkOffer is small talk that a bot could begin in this moment (settleTalk picks).
type talkOffer struct {
	seat   int
	event  string
	atMs   float64
	chance float64
	r      float64
}

// BotDirector holds the plans and the queued cues of one table.
type BotDirector struct {
	gen              int
	sig              string
	cues             []BotCue
	plan             *BotPlan
	mood             map[int]botMood // what each bot showed on its last play of the current round
	lastEmoteAt      map[int]int64
	emotesSent       map[int]int
	lastTableEmoteAt int64
	lastLine         *botLineSent     // the last line that was sent: whose it was, and when
	linesSent        map[int]int      //
	said             map[int][]string // what each bot has said already: it says something else first
	nagged           map[int]bool     // seats that already complained once about a slow player
	offers           []talkOffer      // what could be said in this moment about what everybody saw; empty again after each DirectorSync
	rowMany          int              // how many cards the last play of this round had (or dice the last bid)
	rowTimes         int              // and how many in a row had as many
	turnFromMs       int64            // when the turn began that is running (after the deal)
	hourAtMs         int64            // when somebody last spoke of the hour
	alone            int              // the only bot that is still in, or -1
	prevPhase        string
	prevRound        int
	prevUsed         int // item mode: how many items had been used
	// Stats counts delivered cues per seat, for simulations: acts, emojis, chat lines.
	Stats map[int]*[3]int
}

func NewBotDirector() *BotDirector {
	return &BotDirector{
		mood:        make(map[int]botMood),
		lastEmoteAt: make(map[int]int64),
		emotesSent:  make(map[int]int),
		linesSent:   make(map[int]int),
		said:        make(map[int][]string),
		nagged:      make(map[int]bool),
		alone:       -1,
		prevPhase:   "lobby",
		Stats:       make(map[int]*[3]int),
	}
}

// ---------------- Tuning ----------------

// Variables, not constants: arithmetic on them must happen in float64 at run time, as in TypeScript.
var (
	// Before an emoji: this long since anything the bot itself sent, and since anything any bot at the table sent.
	BotEmoteCooldownMs = 9_000.0
	BotTableEmoteGapMs = 2_500.0
	// Spoken lines: this long between two at a table, whoever speaks; an answer, or a word after one's own play, may
	// follow sooner. In the time people listen in: it does not shrink when the rest of a match is played quickly.
	BotLineGapMs      = 9_000.0
	BotLineGapShortMs = 4_500.0
	// The last bot at the table has nobody to take turns with: it may go on after this long.
	BotLineGapAloneMs = 22_000.0
	// Between two remarks about the hour at one table.
	botHourGapMs = 75_000.0
	// A person who plays sooner than this after their turn began was quick (a bot never is).
	BotFastPlayMs = int64(5_000)
	// A stare counts for more than a look.
	botStareFactor = 1.6
	// Less happens over the dice (no cards, no plays to look at): there "slow" and "hour" are likelier by this much.
	botDiceTalk = 1.5
	// After this long without a word, small talk is as likely as its number says: less before that, more after it.
	botQuietMs = 15_000.0
	// Nobody begins with small talk this shortly before a bot moves: the line would run into the hand on the table.
	botBeforeMoveMs = 2_500.0
	// Cues that are this late (a paused room that just resumed) are dropped instead of sent in a burst.
	BotCueStaleMs = int64(1_500)
	// The bot plays at least this long before the turn timer runs out.
	botDeadlineMarginMs = int64(2_500)
)

const (
	BotEmoteCapPerMatch = 14
	BotLineCapPerMatch  = 26
	// A bid for more than one in this many of the dice on the table is a very high one: more than there are on average.
	botHighBid = 3
)

type botEmoteSet struct {
	emoji []string
	lines []string
}

// botEmotes: what a bot may send for each occasion. Emoji come from the quick emoji list.
var botEmotes = map[string]botEmoteSet{
	"nervous":          {[]string{"😅"}, []string{"nervous_1", "nervous_2"}},
	"bait":             {[]string{"😅", "🙏"}, []string{"bait_1", "bait_2"}},
	"play_big":         {[]string{"🔥"}, []string{"play_big_1", "play_big_2"}},
	"right_call":       {[]string{"👀", "🔥"}, []string{"right_call_1", "right_call_2"}},
	"wrong_call":       {[]string{"💀", "😅"}, []string{"wrong_call_1", "wrong_call_2"}},
	"caught":           {[]string{"😅", "🤡"}, []string{"caught_1", "caught_2", "caught_3"}},
	"trapped":          {[]string{"🤡", "☕"}, []string{"trapped_1", "trapped_2", "trapped_3"}},
	"watch_reveal":     {[]string{"👀", "🤡"}, nil},
	"phone_safe_self":  {[]string{"🙏", "☕"}, []string{"phone_safe_1", "phone_safe_2", "phone_safe_3"}},
	"phone_bomb_self":  {[]string{"💀", "💻"}, []string{"phone_self_bomb_1", "phone_self_bomb_2"}},
	"phone_bomb_other": {[]string{"💻", "🙏"}, []string{"phone_other_bomb_1", "phone_other_bomb_2", "phone_other_bomb_3"}},
	"phone_safe_other": {[]string{"👀"}, nil},
	"pressure":         {[]string{"👀", "💀"}, []string{"pressure_1", "pressure_2"}},
	"phone_watch":      {nil, []string{"pressure_2"}},
	"slow":             {[]string{"☕", "👀"}, []string{"turn_slow_1", "turn_slow_2"}},
	"stared":           {[]string{"👀", "😅"}, []string{"stare_back_1", "stare_back_2"}},
	"round_start":      {[]string{"☕", "💻"}, []string{"round_1", "round_2"}},
	"win":              {[]string{"🔥", "☕"}, []string{"win_1", "win_2"}},
	"lose_end":         {[]string{"🙏", "💻"}, nil},
	// What somebody says who has no part in it, about something that everybody at the table saw:
	"see_many":   {nil, []string{"see_many_1", "see_many_2"}},
	"see_same":   {nil, []string{"see_same_1", "see_same_2"}},
	"see_fast":   {nil, []string{"see_fast_1", "see_fast_2"}},
	"bid_high":   {nil, []string{"bid_high_1", "bid_high_2"}},
	"see_item":   {nil, []string{"see_item_1", "see_item_2"}},
	"see_caught": {nil, []string{"see_caught_1", "see_caught_2"}},
	"see_wrong":  {nil, []string{"see_wrong_1", "see_wrong_2"}},
	"see_safe":   {nil, []string{"see_safe_1", "see_safe_2", "see_safe_3"}},
	"hour":       {nil, []string{"hour_1", "hour_2", "hour_3"}},
}

// botLineChance is how likely a line is on each occasion, for somebody who talks as much as most.
// These are moments that everybody at the table sees, so that a line tells nothing. What is said
// after one's own play (nervous, bait, play_big) is not in this list: it depends on what was played,
// and comes as often as ever (see maybeEmote).
var botLineChance = map[string]float64{
	"round_start":      0.3,
	"right_call":       0.62,
	"wrong_call":       0.62,
	"caught":           0.66,
	"trapped":          0.66,
	"phone_safe_self":  0.6,
	"phone_bomb_self":  0.95,
	"phone_bomb_other": 0.5,
	"pressure":         0.3,
	"phone_watch":      0.35,
	"slow":             0.8,
	"stared":           0.55,
	"win":              0.95,
}

// botTalkChance is small talk (maybeTalk), in the order in which it goes first: what just happened at the
// table before the hour, the hour before an answer to a look. How likely each is, for somebody who talks
// as much as most, after a quarter of a minute without a word. None of it depends on a card that is not on
// the table for all to see, nor on what the speaker holds.
var botTalkChance = map[string]float64{
	"see_item":   0.5,
	"see_many":   0.45,
	"see_fast":   0.5,
	"bid_high":   0.5,
	"see_same":   0.4,
	"see_caught": 0.55,
	"see_wrong":  0.55,
	"see_safe":   0.4,
	"slow":       0.6, // a bot that is still thinking after eight seconds or so: longer than most take
	"hour":       0.1,
	"stared":     0.12, // an answer to the look of another bot; a stare counts for more
}

// botTalkOrder is the rank of each of them.
var botTalkOrder = map[string]int{"see_item": 0, "see_many": 1, "see_fast": 2, "bid_high": 3, "see_same": 4, "see_caught": 5, "see_wrong": 6, "see_safe": 7, "slow": 8, "hour": 9, "stared": 10}

// botSpokenTo: somebody has just turned to this bot (a stare, a challenge): it may answer although it was the last to speak.
var botSpokenTo = map[string]bool{"stared": true, "caught": true, "trapped": true}

// botSoon: said at a moment of its own: a shorter pause before it is enough.
var botSoon = map[string]bool{"stared": true, "nervous": true, "bait": true, "play_big": true}

// BotLinesZh is the Chinese text of every line a bot can say, sent as the fallback text of the
// chat message. It must match botLines.zh in shared/i18n.ts (a test checks it).
var BotLinesZh = map[string]string{
	"nervous_1":          "这轮……应该没事吧",
	"nervous_2":          "别老盯着我看啊",
	"bait_1":             "信不信随你",
	"bait_2":             "想查就查呗",
	"play_big_1":         "多出几张，早点下班",
	"play_big_2":         "凑个整，不用谢",
	"right_call_1":       "我就知道",
	"right_call_2":       "演得也太假了",
	"wrong_call_1":       "行吧，算我多嘴",
	"wrong_call_2":       "居然是真的……",
	"caught_1":           "这都被你看出来了",
	"caught_2":           "下次我注意表情",
	"caught_3":           "手滑，手滑",
	"trapped_1":          "查完了，查出什么没？",
	"trapped_2":          "谢谢配合",
	"trapped_3":          "都说了是真的",
	"phone_safe_1":       "呼，不是找我的",
	"phone_safe_2":       "还好还好，只是个通知",
	"phone_safe_3":       "今晚还能准点走",
	"phone_self_bomb_1":  "行，今晚我加班",
	"phone_self_bomb_2":  "你们先走，别等我了",
	"phone_other_bomb_1": "辛苦了，明早见",
	"phone_other_bomb_2": "走的时候记得关灯",
	"phone_other_bomb_3": "夜宵要不要帮你点一份？",
	"pressure_1":         "你手机里没剩几条了吧",
	"pressure_2":         "慢慢点，不着急",
	"turn_slow_1":        "想好了没，我还要赶末班车",
	"turn_slow_2":        "再想下去天都亮了",
	"stare_back_1":       "看我也没用",
	"stare_back_2":       "我脸上写着牌吗",
	"round_1":            "新的一轮，各位手下留情",
	"round_2":            "这轮速战速决吧",
	"see_many_1":         "三张一起，够干脆",
	"see_many_2":         "手里一下空了不少",
	"see_same_1":         "又是一样多，商量好的？",
	"see_same_2":         "跟排队打卡似的",
	"see_fast_1":         "出得这么快，赶着走啊",
	"see_fast_2":         "连水都没来得及喝",
	"bid_high_1":         "再往上就没数了",
	"bid_high_2":         "这数都赶上我工龄了",
	"see_item_1":         "有话好好说，别动家伙",
	"see_item_2":         "这招，员工手册里没写",
	"see_caught_1":       "没事，谁没被抓过",
	"see_caught_2":       "下回藏好点",
	"see_wrong_1":        "冤枉好人了吧",
	"see_wrong_2":        "这锅得自己背了",
	"see_safe_1":         "又躲过一条",
	"see_safe_2":         "不是领导就好",
	"see_safe_3":         "行，接着熬吧",
	"hour_1":             "对面楼又关了一盏灯",
	"hour_2":             "都这个点了，饭还没吃",
	"hour_3":             "再晚就直接上明天的班了",
	"win_1":              "我先下班了，各位辛苦",
	"win_2":              "打卡，走人",
}

// BotLineKeys lists every line key a bot can say.
func BotLineKeys() []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(BotLinesZh))
	for _, set := range botEmotes {
		for _, key := range set.lines {
			if !seen[key] {
				seen[key] = true
				out = append(out, key)
			}
		}
	}
	sort.Strings(out)
	return out
}

// BotEmojis lists every emoji a bot can send.
func BotEmojis() []string {
	seen := make(map[string]bool)
	out := make([]string, 0, 8)
	for _, set := range botEmotes {
		for _, e := range set.emoji {
			if !seen[e] {
				seen[e] = true
				out = append(out, e)
			}
		}
	}
	sort.Strings(out)
	return out
}

// actBaseMs: base length of each act in ms at pace 1.
var actBaseMs = map[string]float64{
	"look_cards":    1_500,
	"sort_cards":    1_800,
	"hover_card":    1_600,
	"look_seat":     1_100,
	"stare":         2_800,
	"avert_gaze":    1_500,
	"look_pile":     1_100,
	"peek_neighbor": 1_800,
	"look_phone":    1_800,
	"phone_hover":   1_300,
	"nod":           900,
	"shake_head":    1_000,
	"shrug":         1_100,
	"smirk":         1_200,
	"fidget":        1_400,
	"wipe_brow":     1_300,
	"gulp":          900,
	"sip_drink":     2_000,
	"lean_in":       1_800,
	"lean_back":     2_200,
	"tap_table":     1_500,
	"sigh":          1_300,
	"laugh":         1_500,
	"slump":         2_500,
	"celebrate":     2_200,
}

// ---------------- Small helpers ----------------

type actOption struct {
	act    string
	w      float64
	target int // -1 for none
}

func when(cond bool, a, b float64) float64 {
	if cond {
		return a
	}
	return b
}

// pickWeighted is the weighted random leaf of the behaviour tree. Always draws exactly one random number.
func pickWeighted(opts []actOption) *actOption {
	total := 0.0
	for i := range opts {
		if opts[i].w > 0 {
			total += opts[i].w
		}
	}
	r := rnd() * total
	if total <= 0 {
		return nil
	}
	acc := 0.0
	var last *actOption
	for i := range opts {
		if opts[i].w <= 0 {
			continue
		}
		acc += opts[i].w
		last = &opts[i]
		if r < acc {
			return last
		}
	}
	return last
}

func seatLevelOf(st *TableState, seat *SeatState) *BotLevelProfile {
	return botLevel(catalog.ParseAiDifficulty(seat.Difficulty, st.AiDifficulty))
}

func isBotSeat(st *TableState, seatIdx int) bool {
	return seatIdx >= 0 && seatIdx < len(st.Seats) && st.Seats[seatIdx].Bot
}

// seatDanger is 0..1: how close the seat is to overtime. Public information.
func seatDanger(st *TableState, seat *SeatState) float64 {
	if st.GameMode == "dice" {
		return clampNum(float64(seat.EnergyDrinks)/2, 0, 1)
	}
	return clampNum(float64(len(seat.CheckedApps))/6, 0, 1)
}

// lastActorSeat is the seat that made the last play or bid of the round, or -1.
func lastActorSeat(st *TableState) int {
	if st.GameMode == "dice" {
		if st.CurrentBid != nil {
			return st.CurrentBid.Seat
		}
		return -1
	}
	if st.LastPlay != nil {
		return st.LastPlay.Seat
	}
	return -1
}

// peekTarget is a neighbour whose hand could be peeked at: the previous player if adjacent, else either side.
func peekTarget(st *TableState, seatIdx int) int {
	n := len(st.Seats)
	if n < 2 {
		return -1
	}
	left := (seatIdx + 1) % n
	right := (seatIdx + n - 1) % n
	ok := func(i int) bool {
		s := &st.Seats[i]
		if !s.Alive || i == seatIdx {
			return false
		}
		if st.GameMode == "dice" {
			return true
		}
		return len(s.Hand) > 0
	}
	prev := lastActorSeat(st)
	if prev >= 0 && prev < n && (prev == left || prev == right) && ok(prev) {
		return prev
	}
	if ok(left) {
		return left
	}
	if ok(right) {
		return right
	}
	return -1
}

func firstOtherAlive(st *TableState, seatIdx int) int {
	for i := range st.Seats {
		if st.Seats[i].Alive && i != seatIdx {
			return i
		}
	}
	return -1
}

// A line under the breath in a long think (a turn) or over the phone before a message is opened: from this far in (ms, by the
// pace), plus up to the spread, and only if the move is at least mutterClearMs after it. As MUTTER_CUE in botBehavior.ts.
var (
	mutterTurn  = [2]float64{3500, 3000}
	mutterPhone = [2]float64{2000, 1200}
)

const mutterClearMs = 1500

// cueFraction is 0 to 1 from three counts, the same as cueFraction in botBehavior.ts. No random number is drawn for it.
func cueFraction(a, b, c int) float64 {
	x := (uint32(a+1) * 0x9e3779b1) ^ (uint32(b+1) * 0x85ebca6b) ^ (uint32(c+1) * 0xc2b2ae35)
	x = (x ^ (x >> 16)) * 0x7feb352d
	x = (x ^ (x >> 15)) * 0x846ca68b
	return float64(x^(x>>16)) / 4294967296.0
}

// pushMutter lays the moment for a line under the breath between startMs and the move at endMs, if there is room for it.
func (dir *BotDirector) pushMutter(seat, round int, startMs, endMs float64, at [2]float64, pace float64) {
	due := startMs + (at[0]+at[1]*cueFraction(round, seat, dir.gen))*pace
	if due <= endMs-mutterClearMs {
		dir.cues = append(dir.cues, BotCue{AtMs: int64(jsRound(due)), Seat: seat, Gen: dir.gen, Kind: CueMutter, TargetSeat: -1})
	}
}

func (dir *BotDirector) pushAct(seat int, atMs float64, act string, target int, durMs float64, intensity float64) {
	dur := int(jsRound(durMs))
	if dur < 200 {
		dur = 200
	}
	if target == seat {
		target = -1 // nobody looks at themselves
	}
	dir.cues = append(dir.cues, BotCue{
		AtMs:       int64(jsRound(atMs)),
		Seat:       seat,
		Gen:        dir.gen,
		Kind:       CueAct,
		Act:        act,
		TargetSeat: target,
		DurMs:      dur,
		Intensity:  jsRound(clampNum(intensity, 0.1, 1)*100) / 100,
	})
}

// tablePace is the pace of the AI seats at this table: faster once no living person is left to play with or wait for,
// or none is connected.
func tablePace(st *TableState) float64 {
	if withoutPeople(st) {
		return BotPace() * WithoutPeoplePace
	}
	return BotPace()
}

// actDurMs is the length of an act in ms, with human variation. Draws one random number.
func actDurMs(act string, lv *BotLevelProfile, pace float64) float64 {
	base := actBaseMs[act]
	// A clumsy peek is long and obvious; a practised one is a flick of the eyes.
	if act == "peek_neighbor" {
		base = 1_000 + 1_800*lv.Leak
	}
	return base * (0.8 + 0.4*rnd()) * pace
}

func showIntensity(lv *BotLevelProfile, display string, staged bool) float64 {
	if display == displayNervous {
		if staged {
			return 0.7
		}
		return 0.45 + 0.5*lv.Leak
	}
	return 0.5
}

// ---------------- Emotes and chat ----------------

// mayTalk tells whether this seat may say something at that time: one speaks at a time, nobody twice
// in a row unless they are spoken to or nobody else is left who could. What is queued counts like what was sent; a queued line that is
// dropped with its moment was never said.
func mayTalk(dir *BotDirector, seatIdx int, at, gapMs float64, spokenTo bool) bool {
	if dir.linesSent[seatIdx] >= BotLineCapPerMatch {
		return false
	}
	gap := gapMs * BotPace()
	// (nor on top of its own emoji, nor shortly before one that is to come)
	if own, ok := dir.lastEmoteAt[seatIdx]; ok && math.Abs(at-float64(own)) < when(float64(own) > at, BotEmoteCooldownMs, BotLineGapShortMs)*BotPace() {
		return false
	}
	lastSeat, lastAt := -1, int64(0)
	if dir.lastLine != nil {
		lastSeat, lastAt = dir.lastLine.seat, dir.lastLine.atMs
		if at-float64(lastAt) < gap {
			return false
		}
	}
	for i := range dir.cues {
		c := &dir.cues[i]
		if c.Kind != CueChat {
			continue
		}
		if math.Abs(at-float64(c.AtMs)) < gap {
			return false
		}
		if float64(c.AtMs) > at && c.Seat == seatIdx {
			return false
		}
		if float64(c.AtMs) < at && (lastSeat < 0 || c.AtMs > lastAt) {
			lastSeat, lastAt = c.Seat, c.AtMs
		}
	}
	return lastSeat != seatIdx || spokenTo || (dir.alone == seatIdx && at-float64(lastAt) >= BotLineGapAloneMs*BotPace())
}

func containsKey(list []string, key string) bool {
	for _, k := range list {
		if k == key {
			return true
		}
	}
	return false
}

// pickLine is one of the lines for this occasion, first those this bot has not said yet.
func pickLine(dir *BotDirector, seatIdx int, lines []string, r float64) string {
	from := make([]string, 0, len(lines))
	for _, key := range lines {
		if !containsKey(dir.said[seatIdx], key) {
			from = append(from, key)
		}
	}
	if len(from) == 0 {
		from = lines
	}
	return from[minInt(len(from)-1, int(math.Floor(r*float64(len(from)))))]
}

// queueLine queues a spoken line.
func queueLine(dir *BotDirector, seatIdx int, at float64, key string) {
	dir.cues = append(dir.cues, BotCue{AtMs: int64(at), Seat: seatIdx, Gen: dir.gen, Kind: CueChat, TargetSeat: -1, LineKey: key})
}

// maybeEmote is maybeSay for a line that comes at the time of the emoji.
func maybeEmote(st *TableState, dir *BotDirector, seatIdx int, event string, atMs float64, baseChance float64) bool {
	return maybeSay(st, dir, seatIdx, event, atMs, baseChance, atMs, 1)
}

// maybeSay maybe queues an emoji or a spoken line for a seat. Always draws three random numbers, so the
// random stream depends neither on cooldowns nor on what is said: however much they talk, the match is
// the same. Returns true when something was queued. baseChance and the level's share of lines say how
// likely an emoji is; a line has its own chance (botLineChance) and its own time (lineAtMs), except after
// a play, where it is the level's share of baseChance.
func maybeSay(st *TableState, dir *BotDirector, seatIdx int, event string, atMs, baseChance, lineAtMs, lineScale float64) bool {
	rChance := rnd()
	rnd() // (kept: the stream of random numbers stays as it was)
	rPick := rnd()
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !st.Seats[seatIdx].Bot {
		return false
	}
	seat := &st.Seats[seatIdx]
	lv := seatLevelOf(st, seat)
	persona := botPersona(seat.CharID)
	set := botEmotes[event]
	chance := baseChance * lv.EmoteRate * (1 + 0.5*persona.Chatty)
	share := 0.0
	if len(set.lines) > 0 {
		share = lv.ChatShare
	}
	talk := chance * share
	if own, ok := botLineChance[event]; ok {
		talk = own * lineScale * (1 + 0.5*persona.Talk)
	}
	if rChance < talk {
		at := jsRound(lineAtMs)
		gap := BotLineGapMs
		if botSoon[event] {
			gap = BotLineGapShortMs
		}
		if !mayTalk(dir, seatIdx, at, gap, botSpokenTo[event]) {
			return false
		}
		queueLine(dir, seatIdx, at, pickLine(dir, seatIdx, set.lines, rPick))
		return true
	}
	if rChance >= talk+chance*(1-share) {
		return false
	}

	pace := tablePace(st)
	at := jsRound(atMs)
	if lastOwn, ok := dir.lastEmoteAt[seatIdx]; ok && at-float64(lastOwn) < BotEmoteCooldownMs*pace {
		return false
	}
	if at-float64(dir.lastTableEmoteAt) < BotTableEmoteGapMs*pace {
		return false
	}
	for i := range dir.cues {
		c := &dir.cues[i]
		if c.Kind == CueChat && math.Abs(at-float64(c.AtMs)) < when(c.Seat == seatIdx, BotEmoteCooldownMs, BotTableEmoteGapMs)*pace {
			return false
		}
	}
	if dir.emotesSent[seatIdx] >= BotEmoteCapPerMatch {
		return false
	}
	idx := minInt(len(set.emoji)-1, int(math.Floor(rPick*float64(len(set.emoji)))))
	dir.cues = append(dir.cues, BotCue{AtMs: int64(at), Seat: seatIdx, Gen: dir.gen, Kind: CueEmoji, TargetSeat: -1, Emoji: set.emoji[idx]})
	dir.lastEmoteAt[seatIdx] = int64(at)
	dir.lastTableEmoteAt = int64(at)
	dir.emotesSent[seatIdx]++
	return true
}

// again is a second number from one that was drawn already, for talk that must not take one from the stream of random numbers.
func again(r float64) float64 {
	x := r * 997
	return x - math.Floor(x)
}

// maybeTalk maybe queues a spoken line, never an emoji, without drawing a random number: r is one of again.
func maybeTalk(st *TableState, dir *BotDirector, seatIdx int, event string, atMs, chance, r float64) bool {
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !st.Seats[seatIdx].Bot || !st.Seats[seatIdx].Alive {
		return false
	}
	at := jsRound(atMs)
	if dir.plan != nil && dir.plan.MovesAtMs > 0 && at > float64(dir.plan.MovesAtMs)-botBeforeMoveMs*BotPace() {
		return false
	}
	quiet := 1.0
	if dir.lastLine != nil {
		quiet = clampNum((at-float64(dir.lastLine.atMs))/(botQuietMs*BotPace()), 0, 6)
	}
	if r >= chance*quiet*(1+0.5*botPersona(st.Seats[seatIdx].CharID).Talk) {
		return false
	}
	if !mayTalk(dir, seatIdx, at, BotLineGapMs, false) {
		return false
	}
	queueLine(dir, seatIdx, at, pickLine(dir, seatIdx, botEmotes[event].lines, again(r)))
	return true
}

// offerTalk: something this bot could say in this moment. Whether it does is settled when all that could be said is known.
func offerTalk(dir *BotDirector, seatIdx int, event string, atMs, r, factor float64) {
	dir.offers = append(dir.offers, talkOffer{seat: seatIdx, event: event, atMs: atMs, chance: botTalkChance[event] * factor, r: r})
}

// settleTalk: one after the other, what matters more first, and among equals in no order that the seats would give.
func settleTalk(st *TableState, dir *BotDirector) {
	offers := dir.offers
	dir.offers = nil
	sort.SliceStable(offers, func(i, j int) bool {
		a, b := botTalkOrder[offers[i].event], botTalkOrder[offers[j].event]
		if a != b {
			return a < b
		}
		return offers[i].r < offers[j].r
	})
	for _, o := range offers {
		if o.event == "hour" && dir.hourAtMs > 0 && o.atMs-float64(dir.hourAtMs) < botHourGapMs*BotPace() {
			continue
		}
		maybeTalk(st, dir, o.seat, o.event, o.atMs, o.chance, o.r)
	}
}

func diceTalk(st *TableState) float64 {
	return when(st.GameMode == "dice", botDiceTalk, 1)
}

// onlookers are the bots that have no part in what just happened, for a remark about it.
func onlookers(st *TableState, parts ...int) []int {
	out := make([]int, 0, len(st.Seats))
	for i := range st.Seats {
		if s := &st.Seats[i]; s.Bot && s.Alive && !s.Away && !containsInt(parts, i) {
			out = append(out, i)
		}
	}
	return out
}

// odds is a number for a seat and a moment, for talk where none was drawn that could be used again.
func odds(nowMs int64, seatIdx int) float64 {
	x := float64(nowMs%10_007+int64(seatIdx)*2_503) * 0.6180339887
	return x - math.Floor(x)
}

// answerLook: a bot that is looked at by another one may say so. Everybody sees the look, so the answer tells nothing.
func answerLook(st *TableState, dir *BotDirector, opt *actOption, atMs, r float64) {
	if opt.target < 0 || (opt.act != "stare" && opt.act != "look_seat") {
		return
	}
	offerTalk(dir, opt.target, "stared", atMs+900*tablePace(st), r, when(opt.act == "stare", botStareFactor, 1))
}

// noteLine: a line goes out. A bot that has said all there is for an occasion begins again.
func noteLine(dir *BotDirector, seat int, atMs int64, key string) {
	dir.lastLine = &botLineSent{seat: seat, atMs: atMs}
	if own, ok := dir.lastEmoteAt[seat]; !ok || atMs > own {
		dir.lastEmoteAt[seat] = atMs
	}
	if atMs > dir.lastTableEmoteAt {
		dir.lastTableEmoteAt = atMs
	}
	dir.linesSent[seat]++
	if strings.HasPrefix(key, "hour_") {
		dir.hourAtMs = atMs
	}
	kin := botKinOf(key)
	all := true
	for _, k := range kin {
		if k != key && !containsKey(dir.said[seat], k) {
			all = false
		}
	}
	if all {
		rest := make([]string, 0, len(dir.said[seat])+1)
		for _, k := range dir.said[seat] {
			if !containsKey(kin, k) {
				rest = append(rest, k)
			}
		}
		dir.said[seat] = append(rest, key)
	} else {
		dir.said[seat] = append(dir.said[seat], key)
	}
}

// botKinOf is the longest list of lines a key belongs to (pressure_2 is also in a list of its own).
func botKinOf(key string) []string {
	var kin []string
	for _, set := range botEmotes {
		if len(set.lines) > len(kin) && containsKey(set.lines, key) {
			kin = set.lines
		}
	}
	return kin
}

// ---------------- Timing ----------------

// sampleThinkMs is the think time in ms for one decision, already scaled by the pace. Always
// draws six random numbers. The time is the floor for that kind of decision plus an extra.
// confidence is 0..1 (marginal decisions take longer); factor stretches the extra and carries
// tells and special cases.
func sampleThinkMs(kind BotThinkKind, lv *BotLevelProfile, persona *BotPersona, confidence, factor, pace float64) int64 {
	return thinkMsOf(drawThink(), kind, lv, persona, confidence, factor, pace, &BotThinkLimits)
}

// drawThink draws the six random numbers of one think time, so that one draw can give it with two factors.
func drawThink() [6]float64 {
	return [6]float64{rnd(), rnd(), rnd(), rnd(), rnd(), rnd()}
}

// limits: BotThinkLimits for the real time, BotLayoutLimits for the clock the acts are laid out on.
func thinkMsOf(draws [6]float64, kind BotThinkKind, lv *BotLevelProfile, persona *BotPersona, confidence, factor, pace float64, limits *[5]ThinkLimit) int64 {
	u1, u2, u3, rSnap, rTank, rCap := draws[0], draws[1], draws[2], draws[3], draws[4], draws[5]
	lim := limits[kind]

	var typical float64
	switch kind {
	case ThinkPlay:
		typical = lv.PlayExtraMs
	case ThinkCall:
		typical = lv.CallExtraMs
	case ThinkPhone:
		typical = lv.PhoneExtraMs
	default:
		typical = lv.TargetExtraMs
	}
	// Mean of three uniforms, squared: a bell with a long right tail whose middle value is 1.
	s := (u1 + u2 + u3) / 3
	spread := 1 + lv.TimeSpread*(4*s*s-1)
	if spread < 0.08 {
		spread = 0.08
	}
	conf := clampNum(confidence, 0, 1)
	hard := 0.8 + 0.6*(1-conf)
	extra := typical * lim.Extra * spread * hard * factor * (1 - 0.3*persona.Tempo)
	if conf >= 0.85 && rSnap < 0.22 {
		extra *= 0.45 // now and then a quick, sure move
	} else if rTank < 0.07 {
		extra *= 1.7 // now and then a long think
	}
	ms := lim.Min + extra
	if ms > lim.Max {
		ms = lim.Max - rCap*(lim.Max-lim.Min)*0.06 // no pile-up on the exact maximum
	}
	return int64(jsRound(ms * pace))
}

// chooseDisplay is what the bot lets show while it makes this move. Always draws two random numbers.
func chooseDisplay(lv *BotLevelProfile, persona *BotPersona, intent BotIntent, danger float64) (string, bool) {
	rStage := rnd()
	rLeak := rnd()
	bluff := isBluffIntent(intent)

	// Chosen tells: show the opposite of the truth when there is something to gain.
	if lv.FalseTell > 0 {
		stageP := clampNum(lv.FalseTell*(1+0.3*persona.Bait), 0, 0.95)
		if intent == IntentTrap && rStage < stageP {
			return displayNervous, true
		}
		if intent == IntentTruth && rStage < stageP*0.3 {
			return displayNervous, true
		}
		if bluff && rStage < stageP {
			return displayCalm, true
		}
	}

	// Real tells: what the bot feels leaks out, less with a steady nerve.
	leakP := clampNum(lv.Leak*(1-0.35*persona.Nerve), 0, 0.97)
	var nervous float64
	if bluff {
		nervous = 0.8 + 0.2*danger
	} else if intent == IntentCallGamble {
		nervous = 0.4 + 0.5*danger
	} else {
		nervous = 0.15 + 0.5*danger
	}
	if rLeak < leakP {
		if nervous >= 0.5 {
			return displayNervous, false
		}
		return displayCalm, false // a good hand shows as ease
	}
	return displayNeutral, false
}

// timingTellFactor is the multiplier on the extra think time that carries the timing tell. laidOut: the old, milder one
// that the acts are laid out on (see TimingTell). The real one: the two low levels take visibly longer over a lie and
// are quick over a true card, the third less so, the top level shows nothing of its own; the two upper levels sometimes
// stage the opposite.
func timingTellFactor(lv *BotLevelProfile, intent BotIntent, display string, staged bool, laidOut bool) float64 {
	if staged {
		if display == displayNervous {
			return 1.5 // staged hesitation
		}
		return 0.7 // staged ease
	}
	if isBluffIntent(intent) {
		if laidOut {
			return 1 + lv.TimingTell
		}
		return 1 + lv.LieSlow
	}
	if intent == IntentTruth || intent == IntentSpecial || intent == IntentTrap {
		if laidOut {
			return 1 - lv.TimingTell*0.25
		}
		return 1 - lv.TruthQuick
	}
	return 1
}

// ---------------- The behaviour tree: which act, when ----------------

type actCtx struct {
	st      *TableState
	seat    *SeatState
	lv      *BotLevelProfile
	persona *BotPersona
	danger  float64
	prev    int // seat that made the last play or bid, if it is someone else; else -1
	next    int // next seat to act after this one, if it is someone else; else -1
	peek    int
	cards   bool
}

func makeActCtx(st *TableState, seatIdx int) *actCtx {
	seat := &st.Seats[seatIdx]
	prevRaw := lastActorSeat(st)
	nextRaw := nextActiveSeat(st, seatIdx)
	prev := -1
	if prevRaw >= 0 && prevRaw < len(st.Seats) && prevRaw != seatIdx && st.Seats[prevRaw].Alive {
		prev = prevRaw
	}
	next := -1
	if nextRaw != seatIdx {
		next = nextRaw
	}
	return &actCtx{
		st:      st,
		seat:    seat,
		lv:      seatLevelOf(st, seat),
		persona: botPersona(seat.CharID),
		danger:  seatDanger(st, seat),
		prev:    prev,
		next:    next,
		peek:    peekTarget(st, seatIdx),
		cards:   st.GameMode != "dice",
	}
}

// pickTurnAct: branch "it is my turn and I am thinking". One act, weighted by what the bot lets show.
func pickTurnAct(c *actCtx, display string) *actOption {
	lv, persona, danger := c.lv, c.persona, c.danger
	watch := c.prev
	if watch < 0 {
		watch = c.next
	}
	if watch < 0 {
		watch = firstOtherAlive(c.st, c.seat.Seat)
	}
	hasWatch := watch >= 0
	stareW := lv.StareRate * (1 + 0.5*persona.Stare)
	peekW := 0.0
	if c.peek >= 0 {
		peekW = lv.PeekRate * (1 + 0.3*persona.Showy)
	}
	cardW := when(c.cards, 1, 0)
	var opts []actOption
	switch display {
	case displayNervous:
		opts = []actOption{
			{"look_cards", 2.5, -1},
			{"sort_cards", 0.8 * cardW, -1},
			{"hover_card", 2.0 * cardW, -1},
			{"fidget", 3.0, -1},
			{"avert_gaze", when(hasWatch, 1.2, 0), watch},
			{"wipe_brow", 0.5 + 1.5*danger, -1},
			{"gulp", 0.8, -1},
			{"sigh", 0.6, -1},
			{"look_phone", 0.5 + danger, -1},
			{"look_pile", 0.6, -1},
			{"look_seat", when(hasWatch, 0.8, 0), watch},
			{"peek_neighbor", 0.5 * peekW, c.peek},
			{"sip_drink", 0.2, -1},
		}
	case displayCalm:
		opts = []actOption{
			{"look_cards", 1.0, -1},
			{"sort_cards", 0.5 * cardW, -1},
			{"look_pile", 1.0, -1},
			{"look_seat", when(hasWatch, 1.5, 0), watch},
			{"stare", when(hasWatch, stareW, 0), watch},
			{"peek_neighbor", 0.8 * peekW, c.peek},
			{"sip_drink", 1.5, -1},
			{"lean_back", 1.4, -1},
			{"lean_in", when(hasWatch, 0.6, 0), watch},
			{"smirk", when(hasWatch, 0.6+0.5*persona.Showy, 0), watch},
			{"nod", 0.4, -1},
			{"look_phone", 0.3, -1},
		}
	default:
		opts = []actOption{
			{"look_cards", 2.2, -1},
			{"sort_cards", 1.0 * cardW, -1},
			{"hover_card", 0.6 * cardW, -1},
			{"look_pile", 1.0, -1},
			{"look_seat", when(hasWatch, 1.2, 0), watch},
			{"stare", when(hasWatch, 0.6*stareW, 0), watch},
			{"peek_neighbor", peekW, c.peek},
			{"fidget", 0.5, -1},
			{"sip_drink", 0.7, -1},
			{"look_phone", 0.4 + 0.6*danger, -1},
			{"lean_back", 0.3, -1},
			{"lean_in", when(hasWatch, 0.4, 0), watch},
			{"wipe_brow", 0.3 * danger, -1},
			{"sigh", 0.2, -1},
		}
	}
	return pickWeighted(opts)
}

// pickAfterPlayAct: branch "I just played and the next player is deciding". What shows on me.
func pickAfterPlayAct(c *actCtx, display string) *actOption {
	lv, persona := c.lv, c.persona
	next := c.next
	hasNext := next >= 0
	stareW := lv.StareRate * (1 + 0.5*persona.Stare)
	var opts []actOption
	switch display {
	case displayNervous:
		opts = []actOption{
			{"avert_gaze", when(hasNext, 3.0, 0), next},
			{"look_cards", 2.0, -1},
			{"fidget", 2.5, -1},
			{"gulp", 1.5, -1},
			{"look_pile", 0.8, -1},
			{"sip_drink", 0.3, -1},
		}
	case displayCalm:
		opts = []actOption{
			{"lean_back", 2.0, -1},
			{"sip_drink", 1.5, -1},
			{"look_seat", when(hasNext, 2.0, 0), next},
			{"smirk", when(hasNext, 0.5+0.5*persona.Showy, 0), next},
			{"nod", 0.6, -1},
			{"stare", when(hasNext, stareW, 0), next},
		}
	default:
		opts = []actOption{
			{"look_seat", when(hasNext, 2.0, 0), next},
			{"look_pile", 1.0, -1},
			{"look_cards", 0.8, -1},
			{"sip_drink", 0.6, -1},
			{"lean_back", 0.5, -1},
		}
	}
	return pickWeighted(opts)
}

// pickIdleAct: branch "someone else is thinking". Idle acts of a bystander. turn is the seat on the clock, or -1.
func pickIdleAct(c *actCtx, turn int) *actOption {
	lv, persona, danger := c.lv, c.persona, c.danger
	hasTurn := turn >= 0
	stareW := lv.StareRate * (1 + 0.5*persona.Stare)
	peekW := 0.0
	if c.peek >= 0 {
		peekW = lv.PeekRate * (1 + 0.3*persona.Showy)
	}
	opts := []actOption{
		{"look_seat", when(hasTurn, 2.5, 0), turn},
		{"look_cards", 1.5, -1},
		{"look_phone", 0.8 + danger, -1},
		{"sip_drink", 1.0, -1},
		{"fidget", 0.6 + 1.5*danger*lv.Leak, -1},
		{"peek_neighbor", 1.2 * peekW, c.peek},
		{"stare", when(hasTurn, stareW, 0), turn},
		{"look_pile", 0.8, -1},
		{"lean_back", 0.7, -1},
	}
	return pickWeighted(opts)
}

// scheduleIdleAct queues one idle act for a bystander bot inside [fromMs, toMs]. Draws a fixed number of randoms.
func scheduleIdleAct(st *TableState, dir *BotDirector, seatIdx, turn int, fromMs, toMs float64) {
	c := makeActCtx(st, seatIdx)
	rAt := rnd()
	opt := pickIdleAct(c, turn)
	durAct := "look_seat"
	if opt != nil {
		durAct = opt.act
	}
	rDur := actDurMs(durAct, c.lv, tablePace(st))
	if opt == nil {
		return
	}
	at := fromMs + rAt*math.Max(0, toMs-fromMs)
	dir.pushAct(seatIdx, at, opt.act, opt.target, rDur, 0.5)
	answerLook(st, dir, opt, at, again(rAt))
	// The neighbour notices a clumsy peek now and then.
	if opt.act == "peek_neighbor" && opt.target >= 0 {
		schedulePeekNotice(st, dir, seatIdx, opt.target, at+rDur*0.5)
	}
}

// schedulePeekNotice: a bot whose hand is being peeked at may look back at the peeker. Draws five random numbers.
func schedulePeekNotice(st *TableState, dir *BotDirector, peeker, victim int, atMs float64) {
	rNotice := rnd()
	rDur := rnd()
	isBot := victim >= 0 && victim < len(st.Seats) && st.Seats[victim].Bot && st.Seats[victim].Alive
	peekerLv := botLevel(1)
	if peeker >= 0 && peeker < len(st.Seats) {
		peekerLv = seatLevelOf(st, &st.Seats[peeker])
	}
	// An obvious peek is noticed more often than a practised one.
	noticed := isBot && rNotice < 0.2+0.5*peekerLv.Leak
	if noticed {
		dir.pushAct(victim, atMs, "look_seat", peeker, actBaseMs["look_seat"]*(0.8+0.4*rDur)*tablePace(st), 0.6)
	}
	maybeSay(st, dir, victim, "stared", atMs+400*tablePace(st), when(noticed, 0.15, 0), atMs+400*tablePace(st), when(noticed, 1, 0))
}

// ---------------- Planning the acting bot ----------------

func turnBudgetMs(st *TableState, now, introMs int64) int64 {
	if st.DeadlineMs <= 0 {
		return 1_000_000_000_000
	}
	b := st.DeadlineMs - now - introMs - botDeadlineMarginMs
	if b < 400 {
		b = 400
	}
	return b
}

// scheduleThinkingActs fills the bot's thinking time with acts. startMs is when it starts thinking, endMs when it moves.
//
// The acts are laid out over laidOutMs (the think time of the old timing tell) and stretched to the real one: the same
// acts, the same random numbers, only further apart over a long think, or closer together and shorter over a quick one.
func scheduleThinkingActs(dir *BotDirector, c *actCtx, display string, staged bool, startMs, endMs, settleChance, laidOutMs float64) {
	pace := tablePace(c.st)
	seatIdx := c.seat.Seat
	intensity := showIntensity(c.lv, display, staged)
	realEnd := endMs
	endMs = startMs + laidOutMs
	k := 1.0
	if laidOutMs > 0 {
		k = (realEnd - startMs) / laidOutMs
	}
	at := func(t float64) float64 { return startMs + (t-startMs)*k }
	short := math.Min(1, k)
	t := startMs + (500+800*rnd())*pace
	lastStart := endMs - 1_000*pace

	// First of all, people look at their own hand.
	rSettle := rnd()
	settleDur := actDurMs("look_cards", c.lv, pace)
	if rSettle < settleChance && t+settleDur < lastStart {
		dir.pushAct(seatIdx, at(t), "look_cards", -1, settleDur*short, 0.5)
		t += settleDur + (300+900*rnd())*pace
	}

	slot := (10_000 / math.Max(0.5, c.lv.ActRate)) * pace
	count := 0
	for count < 7 && t < lastStart {
		opt := pickTurnAct(c, display)
		durAct := "look_cards"
		if opt != nil {
			durAct = opt.act
		}
		dur := actDurMs(durAct, c.lv, pace)
		rGap := rnd()
		gap := slot * (0.45 + 0.9*rGap)
		if opt != nil && t+math.Min(dur, 900*pace) < endMs {
			dir.pushAct(seatIdx, at(t), opt.act, opt.target, math.Min(dur*short, realEnd-at(t)), intensity)
			answerLook(c.st, dir, opt, at(t), again(rGap))
			if opt.act == "peek_neighbor" && opt.target >= 0 {
				schedulePeekNotice(c.st, dir, seatIdx, opt.target, at(t)+dur*short*0.5)
			}
		}
		t += dur*0.6 + gap
		count++
	}
}

// planTurn settles the move of a turn. introMs: the deal is still going on when the turn begins.
func planTurn(st *TableState, dir *BotDirector, seatIdx int, now, introMs int64) {
	c := makeActCtx(st, seatIdx)
	firstOfRound := lastActorSeat(st) < 0
	pace := tablePace(st)

	var move aiMove
	useItem := false
	if st.Items != nil {
		move, useItem = decideAiItem(st, seatIdx)
	}
	if !useItem {
		move = decideAiTurn(st, seatIdx)
	}
	intent := move.intent
	if intent == "" {
		intent = IntentTruth
	}
	confidence := move.confidence
	isCall := move.action == "call_liar" || move.action == "dice_call"
	display, staged := chooseDisplay(c.lv, c.persona, intent, c.danger)

	other := 1.0
	if isCall && intent == IntentCallSure {
		other *= 0.6 // "that cannot be true": said at once
	}
	if !isCall && firstOfRound {
		other *= 1.1 // a fresh hand takes a moment to read
	}
	kind := ThinkPlay
	if isCall {
		kind = ThinkCall
	} else if move.action == "use_item" {
		kind = ThinkItem
	}
	draws := drawThink()
	budget := turnBudgetMs(st, now, introMs)
	think := thinkMsOf(draws, kind, c.lv, c.persona, confidence, timingTellFactor(c.lv, intent, display, staged, !c.cards)*other, pace, &BotThinkLimits)
	if think > budget {
		think = budget
	}
	laidOut := thinkMsOf(draws, kind, c.lv, c.persona, confidence, timingTellFactor(c.lv, intent, display, staged, true)*other, pace, &BotLayoutLimits)
	if laidOut > budget {
		laidOut = budget
	}

	st.BotThinkDelayMs = introMs + think
	dir.plan = &BotPlan{
		Gen:        dir.gen,
		Seat:       seatIdx,
		Kind:       "turn",
		move:       move,
		TargetSeat: -1,
		ThinkMs:    introMs + think,
		MovesAtMs:  now + introMs + think,
		Display:    display,
		Staged:     staged,
	}
	if !isCall && move.action != "use_item" {
		cards := 1
		if move.action == "play_cards" {
			cards = len(move.cardIndices)
		}
		dir.mood[seatIdx] = botMood{round: st.Round, intent: intent, display: display, staged: staged, cards: cards}
	}

	startMs := float64(now + introMs)
	endMs := startMs + float64(think)
	scheduleThinkingActs(dir, c, display, staged, startMs, endMs, when(firstOfRound, 0.9, 0.55), float64(laidOut))
	dir.pushMutter(seatIdx, st.Round, startMs, endMs, mutterTurn, pace)

	// The last thing before the move is the clearest tell of all.
	rLast := rnd()
	lastAt := endMs - (700+300*rLast)*pace
	intensity := showIntensity(c.lv, display, staged)
	if lastAt > startMs+300*pace {
		if isCall {
			if accused := c.prev; accused >= 0 {
				act := "shake_head"
				if c.lv.StareRate >= 0.8 {
					act = "stare"
				} else if display == displayNervous {
					act = "look_seat"
				}
				dir.pushAct(seatIdx, lastAt, act, accused, 900*pace, 0.7)
			}
		} else if display == displayNervous {
			act := "fidget"
			if c.cards {
				act = "hover_card"
			}
			dir.pushAct(seatIdx, lastAt, act, -1, 800*pace, intensity)
		} else if display == displayCalm && c.next >= 0 {
			dir.pushAct(seatIdx, lastAt, "look_seat", c.next, 800*pace, 0.5)
		}
	}
}

func planTarget(st *TableState, dir *BotDirector, seatIdx int, now int64) {
	c := makeActCtx(st, seatIdx)
	pace := tablePace(st)
	target := decideAiTarget(st, seatIdx)
	think := sampleThinkMs(ThinkTarget, c.lv, c.persona, 0.6, 1, pace)
	if budget := turnBudgetMs(st, now, 0); think > budget {
		think = budget
	}
	st.BotThinkDelayMs = think
	dir.plan = &BotPlan{Gen: dir.gen, Seat: seatIdx, Kind: "target", TargetSeat: target, ThinkMs: think, Display: displayCalm}

	// Looks the candidates over one by one, then settles on the pick.
	nowF := float64(now)
	t := nowF + (400+500*rnd())*pace
	endMs := nowF + float64(think)
	for i := range st.Seats {
		if !st.Seats[i].Alive || i == seatIdx {
			continue
		}
		dur := actDurMs("look_seat", c.lv, pace)
		if t+dur < endMs-900*pace {
			dir.pushAct(seatIdx, t, "look_seat", i, dur, 0.5)
			t += dur + 250*pace
		}
	}
	lastAt := endMs - 800*pace
	if lastAt > nowF+300*pace && target != seatIdx {
		act := "look_seat"
		if c.lv.StareRate >= 0.8 {
			act = "stare"
		}
		dir.pushAct(seatIdx, lastAt, act, target, 800*pace, 0.7)
	}
}

func planPhone(st *TableState, dir *BotDirector, seatIdx int, now int64) {
	c := makeActCtx(st, seatIdx)
	pace := tablePace(st)
	app := decideAiPhoneApp(c.seat)
	var save *ItemUse
	if st.Items != nil {
		save = decideAiSave(st, seatIdx)
	}
	// The fewer safe messages are left, the longer the finger hovers.
	draws := drawThink()
	budget := turnBudgetMs(st, now, 0)
	think := thinkMsOf(draws, ThinkPhone, c.lv, c.persona, 0.5, 1+0.9*c.danger, pace, &BotThinkLimits)
	if think > budget {
		think = budget
	}
	// (the acts are laid out on the old clock and pressed into the real time, as on a turn)
	laidOut := thinkMsOf(draws, ThinkPhone, c.lv, c.persona, 0.5, 1+0.9*c.danger, pace, &BotLayoutLimits)
	if laidOut > budget {
		laidOut = budget
	}
	st.BotThinkDelayMs = think
	display, _ := chooseDisplay(c.lv, c.persona, IntentCallGamble, math.Max(c.danger, 0.4))
	dir.plan = &BotPlan{Gen: dir.gen, Seat: seatIdx, Kind: "phone", TargetSeat: -1, App: app, Save: save, ThinkMs: think, Display: display}

	nowF := float64(now)
	realEnd := nowF + float64(think)
	dir.pushMutter(seatIdx, st.Round, nowF, realEnd, mutterPhone, pace)
	endMs := nowF + float64(laidOut)
	k := 1.0
	if laidOut > 0 {
		k = float64(think) / float64(laidOut)
	}
	at := func(t float64) float64 { return nowF + (t-nowF)*k }
	short := math.Min(1, k)
	t := nowF + (350+500*rnd())*pace
	first := actDurMs("look_phone", c.lv, pace)
	dir.pushAct(seatIdx, at(t), "look_phone", -1, math.Min(first*short, math.Max(300*pace, realEnd-at(t))), 0.6)
	t += first + 200*pace
	nervous := display == displayNervous
	count := 0
	for count < 5 && t < endMs-700*pace {
		opts := []actOption{
			{"phone_hover", 3.0, -1},
			{"gulp", when(nervous, 1.5, 0.2), -1},
			{"wipe_brow", when(nervous, 1.0+c.danger, 0.1), -1},
			{"sigh", when(display == displayCalm, 0.2, 0.7), -1},
			{"fidget", when(nervous, 1.2, 0.2), -1},
		}
		opt := pickWeighted(opts)
		durAct := "phone_hover"
		if opt != nil {
			durAct = opt.act
		}
		dur := actDurMs(durAct, c.lv, pace)
		gap := (300 + 900*rnd()) * pace
		if opt != nil {
			dir.pushAct(seatIdx, at(t), opt.act, -1, math.Min(dur*short, realEnd-at(t)), showIntensity(c.lv, display, false))
		}
		t += dur + gap
		count++
	}
}

// ---------------- Reactions to what just happened ----------------

func scheduleRoundOpening(st *TableState, dir *BotDirector, now int64) {
	pace := tablePace(st)
	introF := float64(readingMs(st, RoundIntroMs))
	nowF := float64(now)
	turn := st.TurnSeat
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot || !s.Alive || i == turn {
			continue // the seat on the clock plans its own acts
		}
		lv := seatLevelOf(st, s)
		rAt := rnd()
		dur := actDurMs("look_cards", lv, pace)
		dir.pushAct(i, nowF+introF*0.7+rAt*1_500*pace, "look_cards", -1, dur, 0.5)
		maybeSay(st, dir, i, "round_start", nowF+introF+1_200*pace, when(st.Round > 1, 0.04, 0), nowF+introF+(1_200+2_500*rAt)*pace, 1)
	}
}

// scheduleAfterPlay: after a play, the tells of the seat that played, and what it may say.
func scheduleAfterPlay(st *TableState, dir *BotDirector, actor int, now int64) {
	if actor < 0 || actor >= len(st.Seats) {
		return
	}
	seat := &st.Seats[actor]
	mood, ok := dir.mood[actor]
	if !seat.Bot || !seat.Alive || !ok || mood.round != st.Round {
		return
	}
	pace := tablePace(st)
	nowF := float64(now)
	c := makeActCtx(st, actor)
	intensity := showIntensity(c.lv, mood.display, mood.staged)

	rAt := rnd()
	first := pickAfterPlayAct(c, mood.display)
	firstAct := "look_pile"
	if first != nil {
		firstAct = first.act
	}
	firstDur := actDurMs(firstAct, c.lv, pace)
	at := nowF + (450+900*rAt)*pace
	if first != nil {
		dir.pushAct(actor, at, first.act, first.target, firstDur, intensity)
	}

	rMore := rnd()
	rAt2 := rnd()
	second := pickAfterPlayAct(c, mood.display)
	secondAct := "look_pile"
	if second != nil {
		secondAct = second.act
	}
	secondDur := actDurMs(secondAct, c.lv, pace)
	if second != nil && rMore < 0.55 {
		dir.pushAct(actor, at+firstDur+(1_500+3_000*rAt2)*pace, second.act, second.target, secondDur, intensity)
	}

	// What it says. A weak player blurts out its nerves; a strong one says the same line on a lie and on a true hand.
	sayAt := nowF + (900+600*rAt)*pace
	bluff := isBluffIntent(mood.intent)
	switch {
	case mood.display == displayNervous && !mood.staged:
		maybeEmote(st, dir, actor, "nervous", sayAt, when(bluff, 0.16, 0.05))
	case mood.display == displayNervous && mood.staged:
		maybeEmote(st, dir, actor, "nervous", sayAt, 0.3)
	case mood.cards >= 2 && c.persona.Showy > 0.2:
		maybeEmote(st, dir, actor, "play_big", sayAt, 0.3)
	case c.lv.FalseTell > 0 && (bluff || mood.intent == IntentTrap || mood.intent == IntentTruth):
		maybeEmote(st, dir, actor, "bait", sayAt, when(bluff, 0.16, 0.12))
	default:
		maybeEmote(st, dir, actor, "bait", sayAt, 0)
	}
}

// remarkOnPlay: a play or a bid as everybody saw it. A remark from one that is neither on the clock nor made
// it. By the number of cards, the time it took or the size of the bid alone, whatever the cards are and
// whatever the speaker holds.
func remarkOnPlay(st *TableState, dir *BotDirector, actor int, now int64) {
	dice := st.GameMode == "dice"
	many, alive := 0, 0
	if dice && st.CurrentBid != nil {
		many = st.CurrentBid.Quantity
	} else if !dice && st.LastPlay != nil {
		many = len(st.LastPlay.Cards)
	}
	for i := range st.Seats {
		if st.Seats[i].Alive {
			alive++
		}
	}
	if dir.rowMany == many {
		dir.rowTimes++
	} else {
		dir.rowMany, dir.rowTimes = many, 1
	}
	event := ""
	if dice && many*botHighBid > DiceCount*alive {
		event = "bid_high"
	} else if !dice && many >= MaxPlayCards {
		event = "see_many"
	} else if dir.rowTimes == 3 && st.GameMode != "chaos" {
		event = "see_same" // (one card at a time is the rule there)
	}
	if event != "see_many" && event != "bid_high" && !isBotSeat(st, actor) && now-dir.turnFromMs < BotFastPlayMs {
		event = "see_fast"
	}
	if event == "" {
		return
	}
	for _, i := range onlookers(st, actor, st.TurnSeat) {
		r := odds(now, i)
		offerTalk(dir, i, event, float64(now)+(1_500+1_000*again(r))*tablePace(st), r, 1)
	}
}

// remarkOnItem: something was used on somebody. A remark from one that has no part in it.
func remarkOnItem(st *TableState, dir *BotDirector, event *types.ItemEvent, now int64) {
	if event.Target == nil {
		return
	}
	for _, i := range onlookers(st, append([]int{*event.Target, st.TurnSeat}, event.Seats...)...) {
		r := odds(now, i)
		offerTalk(dir, i, "see_item", float64(now)+(1_500+1_000*again(r))*tablePace(st), r, 1)
	}
}

// scheduleBystanders: idle acts of the bots that are neither on the clock nor fresh from a play. skip is a seat or -1.
func scheduleBystanders(st *TableState, dir *BotDirector, turn, skip int, now, introMs int64) {
	pace := tablePace(st)
	turnIsHuman := !isBotSeat(st, turn)
	nagUsed := false
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot || !s.Alive || i == turn || i == skip {
			continue
		}
		lv := seatLevelOf(st, s)
		persona := botPersona(s.CharID)
		rFirst := rnd()
		rSecond := rnd()
		rNag := rnd()
		base := float64(now + introMs)
		if rFirst < clampNum(0.22*lv.ActRate, 0, 0.9) {
			scheduleIdleAct(st, dir, i, turn, base+1_200*pace, base+6_500*pace)
		}
		if rSecond < 0.35 {
			scheduleIdleAct(st, dir, i, turn, base+6_500*pace, base+12_000*pace)
		}
		// Whoever is still thinking after eight seconds or so may hear about it (a person later, and with a tap, see below).
		if !turnIsHuman {
			offerTalk(dir, i, "slow", base+(7_500+2_000*rFirst)*pace, again(rNag), diceTalk(st))
		}
		offerTalk(dir, i, "hour", base+(4_500+9_000*rNag)*pace, again(rSecond), diceTalk(st))
		// A person who takes forever gets a tap on the table, once, from one coworker.
		if turnIsHuman && !nagUsed && !dir.nagged[i] && rNag < 0.3*(1+0.5*persona.Tempo) {
			nagUsed = true
			dir.nagged[i] = true
			at := base + (21_000+6_000*rNag)*pace
			dir.pushAct(i, at, "tap_table", turn, actBaseMs["tap_table"]*pace, 0.6)
			maybeEmote(st, dir, i, "slow", at+1_500*pace, 0.5)
		}
	}
}

type revealView struct {
	accuser    int
	target     int
	targetLied bool
	punished   []int
}

func containsInt(arr []int, v int) bool {
	for _, x := range arr {
		if x == v {
			return true
		}
	}
	return false
}

func makeRevealView(st *TableState) *revealView {
	if st.Phase == "reveal" && st.Reveal != nil {
		r := st.Reveal
		return &revealView{
			accuser:    r.AccuserSeat,
			target:     r.TargetSeat,
			targetLied: r.WasLie && r.SpecialTrigger == "",
			punished:   r.PunishedSeats,
		}
	}
	if st.Phase == "dice_reveal" && st.DiceReveal != nil {
		r := st.DiceReveal
		return &revealView{
			accuser:    r.CallerSeat,
			target:     r.BidderSeat,
			targetLied: containsInt(r.PunishedSeats, r.BidderSeat) && !containsInt(r.PunishedSeats, r.CallerSeat),
			punished:   r.PunishedSeats,
		}
	}
	return nil
}

// scheduleReveal: the cards are turned over. The caller, the caught or cleared player, and the onlookers react.
func scheduleReveal(st *TableState, dir *BotDirector, now int64) {
	view := makeRevealView(st)
	if view == nil {
		return
	}
	nowF := float64(now)
	accuserPunished := containsInt(view.punished, view.accuser)
	watchSeat := view.target
	if len(view.punished) > 0 {
		watchSeat = view.punished[0]
	}
	// (nothing is said over the hand on the table and the cards turning over, nor over the count of the dice)
	shownMs := int64(2_600)
	if st.Phase == "dice_reveal" {
		shownMs = 4_000
	}
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot {
			continue
		}
		lv := seatLevelOf(st, s)
		rAt := rnd()
		rAct := rnd()
		rDur := actDurMs("look_seat", lv, tablePace(st))
		at := nowF + 500 + 900*rAt
		sayAt := nowF + float64(readingMs(st, shownMs)) + 700*rAt
		if !s.Alive {
			continue
		}
		if i == view.accuser {
			if accuserPunished {
				act := "wipe_brow"
				if rAct < 0.5 {
					act = "slump"
				} else if rAct < 0.8 {
					act = "sigh"
				}
				dir.pushAct(i, at, act, -1, rDur*1.4, 0.4+0.5*lv.Leak)
				maybeSay(st, dir, i, "wrong_call", at+700, 0.45, sayAt, 1)
			} else {
				act := "lean_back"
				if rAct < 0.45 {
					act = "nod"
				} else if rAct < 0.8 {
					act = "smirk"
				}
				dir.pushAct(i, at, act, view.target, rDur, 0.6)
				maybeSay(st, dir, i, "right_call", at+700, 0.4, sayAt, 1)
			}
		} else if i == view.target {
			if view.targetLied {
				var act string
				if lv.Leak >= 0.5 {
					act = "avert_gaze"
					if rAct < 0.6 {
						act = "slump"
					}
				} else {
					act = "sigh"
					if rAct < 0.6 {
						act = "shrug"
					}
				}
				dir.pushAct(i, at, act, view.accuser, rDur*1.3, 0.4+0.5*lv.Leak)
				maybeSay(st, dir, i, "caught", at+700, 0.5, sayAt, 1)
			} else {
				act := "nod"
				if rAct < 0.4 {
					act = "smirk"
				} else if rAct < 0.7 {
					act = "lean_back"
				} else if rAct < 0.9 {
					act = "laugh"
				}
				dir.pushAct(i, at, act, view.accuser, rDur, 0.7)
				maybeSay(st, dir, i, "trapped", at+700, 0.55, sayAt, 1)
			}
		} else if containsInt(view.punished, i) {
			// Dragged in by someone else's card or bid: no looking around, only dread.
			act := "wipe_brow"
			if rAct < 0.5 {
				act = "gulp"
			}
			dir.pushAct(i, at, act, -1, rDur, 0.4+0.5*lv.Leak)
			maybeEmote(st, dir, i, "watch_reveal", at+900, 0)
		} else {
			if rAct < 0.7 {
				act := "look_seat"
				if rAct < 0.08 {
					act = "laugh"
				}
				dir.pushAct(i, at, act, watchSeat, rDur, 0.5)
			}
			maybeEmote(st, dir, i, "watch_reveal", at+900, 0.1)
			if view.targetLied {
				offerTalk(dir, i, "see_caught", sayAt, again(rAt), 1)
			} else if len(view.punished) == 1 && accuserPunished {
				offerTalk(dir, i, "see_wrong", sayAt, again(rAt), 1)
			}
		}
	}
}

// schedulePhoneWatch: someone has to open a message. The others watch, and the bold ones turn the screw.
func schedulePhoneWatch(st *TableState, dir *BotDirector, victim int, now int64) {
	pace := tablePace(st)
	nowF := float64(now)
	victimDanger := 0.0
	if victim >= 0 && victim < len(st.Seats) {
		victimDanger = seatDanger(st, &st.Seats[victim])
	}
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot || !s.Alive || i == victim {
			continue
		}
		lv := seatLevelOf(st, s)
		persona := botPersona(s.CharID)
		rAt := rnd()
		rAct := rnd()
		dur := actDurMs("look_seat", lv, pace)
		at := nowF + (400+1_400*rAt)*pace
		stareP := clampNum(0.25*lv.StareRate*(1+0.5*persona.Stare), 0, 0.8)
		if rAct < stareP {
			dir.pushAct(i, at, "stare", victim, dur*2, 0.7)
		} else if rAct < 0.85 {
			act := "lean_in"
			if rAct < 0.6 {
				act = "look_seat"
			}
			dir.pushAct(i, at, act, victim, dur*1.4, 0.5)
		}
		// Pressure on a player whose phone is running out of safe messages: strong players say it out loud.
		pressure := 0.0
		if victimDanger >= 0.5 {
			pressure = 0.12 + 0.3*lv.FalseTell + 0.1*persona.Showy
		}
		occasion := "phone_watch"
		if victimDanger >= 0.5 {
			occasion = "pressure"
		}
		maybeEmote(st, dir, i, occasion, at+1_200*pace, pressure)
	}
}

func schedulePhoneResult(st *TableState, dir *BotDirector, now int64) {
	res := st.PhoneResult
	if res == nil {
		return
	}
	nowF := float64(now)
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot {
			continue
		}
		lv := seatLevelOf(st, s)
		rAt := rnd()
		rAct := rnd()
		dur := actDurMs("sigh", lv, tablePace(st))
		at := nowF + 450 + 800*rAt
		if i == res.Seat {
			if res.HitBomb {
				dir.pushAct(i, at, "slump", -1, dur*2, 0.9)
				maybeEmote(st, dir, i, "phone_bomb_self", at+800, 0.6)
			} else {
				act := "wipe_brow"
				if rAct < 0.5 {
					act = "sigh"
				} else if rAct < 0.8 {
					act = "lean_back"
				}
				dir.pushAct(i, at, act, -1, dur, 0.4+0.5*lv.Leak)
				maybeEmote(st, dir, i, "phone_safe_self", at+800, 0.45)
			}
			continue
		}
		if !s.Alive {
			continue
		}
		if res.HitBomb {
			if rAct < 0.75 {
				act := "look_seat"
				if rAct < 0.25 {
					act = "laugh"
				} else if rAct < 0.5 {
					act = "nod"
				}
				dir.pushAct(i, at, act, res.Seat, dur, 0.6)
			}
			maybeEmote(st, dir, i, "phone_bomb_other", at+900, 0.3)
		} else {
			if rAct < 0.5 {
				act := "look_cards"
				if rAct < 0.2 {
					act = "shrug"
				}
				dir.pushAct(i, at, act, -1, dur, 0.4)
			}
			maybeEmote(st, dir, i, "phone_safe_other", at+900, 0.06)
			offerTalk(dir, i, "see_safe", at+900, again(rAt), 1)
		}
	}
}

func scheduleMatchEnd(st *TableState, dir *BotDirector, now int64) {
	nowF := float64(now)
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot {
			continue
		}
		lv := seatLevelOf(st, s)
		rAt := rnd()
		dur := actDurMs("celebrate", lv, BotPace())
		at := nowF + 600 + 900*rAt
		if st.WinnerSeat != nil && i == *st.WinnerSeat {
			act := "lean_back"
			if lv.Leak >= 0.5 {
				act = "celebrate"
			}
			dir.pushAct(i, at, act, -1, dur, 0.8)
			maybeEmote(st, dir, i, "win", at+900, 0.8)
		} else {
			maybeEmote(st, dir, i, "lose_end", at+1_400, 0.2)
		}
	}
}

// ---------------- The entry points a room uses ----------------

// itemsUsed is how many items have been used in this match.
func itemsUsed(st *TableState) int {
	if st.Items == nil || st.Items.Event == nil {
		return 0
	}
	return st.Items.Event.N
}

func stateSignature(st *TableState) string {
	play := "-"
	if st.LastPlay != nil {
		play = fmt.Sprintf("%d:%d", st.LastPlay.Seat, len(st.Pile))
	}
	bid := "-"
	if st.CurrentBid != nil {
		bid = fmt.Sprintf("%d:%d:%d", st.CurrentBid.Seat, st.CurrentBid.Quantity, st.CurrentBid.Face)
	}
	punished, chooser := -1, -1
	if st.PunishedSeat != nil {
		punished = *st.PunishedSeat
	}
	if st.ChooserSeat != nil {
		chooser = *st.ChooserSeat
	}
	return fmt.Sprintf("%s|%d|%d|%d|%d|%d|%s|%s|%d", st.Phase, st.Round, st.TurnSeat, st.PhaseEnteredMs, punished, chooser, play, bid, itemsUsed(st))
}

func directorOf(st *TableState) *BotDirector {
	if st.Director == nil {
		st.Director = NewBotDirector()
	}
	return st.Director
}

// DirectorResetMatch forgets everything about the last match. Call on rematch.
func DirectorResetMatch(st *TableState) {
	if st == nil {
		return
	}
	dir := directorOf(st)
	dir.gen++
	dir.cues = dir.cues[:0]
	dir.plan = nil
	dir.mood = make(map[int]botMood)
	dir.lastEmoteAt = make(map[int]int64)
	dir.emotesSent = make(map[int]int)
	dir.lastTableEmoteAt = 0
	dir.lastLine = nil
	dir.linesSent = make(map[int]int)
	dir.said = make(map[int][]string)
	dir.nagged = make(map[int]bool)
	dir.offers = nil
	dir.rowMany, dir.rowTimes = 0, 0
	dir.turnFromMs, dir.hourAtMs = 0, 0
	dir.alone = -1
	dir.sig = ""
	dir.prevPhase, dir.prevRound = "lobby", 0
}

// lastBotIn is the only AI seat that is still in, or -1.
func lastBotIn(st *TableState) int {
	last := -1
	for i := range st.Seats {
		if st.Seats[i].Bot && st.Seats[i].Alive {
			if last >= 0 {
				return -1
			}
			last = i
		}
	}
	return last
}

// DirectorSync must be called after every change of the game state. If the phase, the turn or the
// round moved on, it drops the cues of the old moment, queues the reactions to what just
// happened, and plans the move of the bot that has to act now (setting st.BotThinkDelayMs).
func DirectorSync(st *TableState, now int64) {
	if st == nil {
		return
	}
	dir := directorOf(st)
	sig := stateSignature(st)
	if sig == dir.sig {
		return
	}
	prevPhase, prevRound, prevUsed := dir.prevPhase, dir.prevRound, dir.prevUsed
	dir.sig = sig
	dir.gen++
	dir.cues = dir.cues[:0]
	dir.plan = nil
	dir.offers = nil
	dir.alone = lastBotIn(st)
	dir.prevPhase, dir.prevRound, dir.prevUsed = st.Phase, st.Round, itemsUsed(st)

	switch st.Phase {
	case "playing":
		turn := st.TurnSeat
		newRound := prevPhase != "playing" || prevRound != st.Round
		actor := lastActorSeat(st)
		introMs := int64(0)
		used := itemsUsed(st)
		itemUsed := used > 0 && used != prevUsed && st.Items.Event.Item != "stamp"
		if newRound {
			dir.mood = make(map[int]botMood)
			dir.rowMany, dir.rowTimes = 0, 0
			introMs = readingMs(st, RoundIntroMs)
			scheduleRoundOpening(st, dir, now)
		} else if itemUsed {
			// (somebody used something, and it is still their turn)
			scheduleItemUsed(st, dir, st.Items.Event, now)
			remarkOnItem(st, dir, st.Items.Event, now)
		} else if actor >= 0 && actor != turn {
			scheduleAfterPlay(st, dir, actor, now)
			remarkOnPlay(st, dir, actor, now)
		}
		if newRound || !itemUsed {
			dir.turnFromMs = now + introMs
		}
		if turn >= 0 && turn < len(st.Seats) && st.Seats[turn].Bot && st.Seats[turn].Alive {
			planTurn(st, dir, turn, now, introMs)
		}
		skip := actor
		if newRound {
			skip = -1
		}
		scheduleBystanders(st, dir, turn, skip, now, introMs)
		settleTalk(st, dir)
	case "reveal", "dice_reveal":
		scheduleReveal(st, dir, now)
		settleTalk(st, dir)
	case "choose_target":
		if st.ChooserSeat != nil {
			c := *st.ChooserSeat
			if c >= 0 && c < len(st.Seats) && st.Seats[c].Bot && st.Seats[c].Alive {
				planTarget(st, dir, c, now)
			}
		}
	case "phone_check":
		if st.PunishedSeat != nil {
			v := *st.PunishedSeat
			if v >= 0 && v < len(st.Seats) && st.Seats[v].Bot && st.Seats[v].Alive {
				planPhone(st, dir, v, now)
			}
			// (somebody had the message passed on to them)
			if used := itemsUsed(st); used > 0 && used != prevUsed {
				remarkOnItem(st, dir, st.Items.Event, now)
			}
			settleTalk(st, dir)
			schedulePhoneWatch(st, dir, v, now)
		}
	case "phone_result":
		schedulePhoneResult(st, dir, now)
		settleTalk(st, dir)
	case "item_break":
		scheduleBreak(st, dir, now)
	case "item_shown":
		if st.Items != nil && st.Items.Event != nil {
			scheduleItemUsed(st, dir, st.Items.Event, now)
		}
	case "ended":
		scheduleMatchEnd(st, dir, now)
	}
}

// DirectorNextCueAt is the time of the next queued cue, or 0 when there is none.
func DirectorNextCueAt(st *TableState) int64 {
	if st == nil || st.Director == nil {
		return 0
	}
	next := int64(0)
	for i := range st.Director.cues {
		if at := st.Director.cues[i].AtMs; next == 0 || at < next {
			next = at
		}
	}
	return next
}

// DirectorPopDue removes and returns the cues that are due, oldest first. Cues that are far too late are dropped.
func DirectorPopDue(st *TableState, now int64) []BotCue {
	if st == nil || st.Director == nil || len(st.Director.cues) == 0 {
		return nil
	}
	dir := st.Director
	due := make([]BotCue, 0, 4)
	keep := make([]BotCue, 0, len(dir.cues))
	for _, c := range dir.cues {
		if c.AtMs > now {
			keep = append(keep, c)
			continue
		}
		if c.Gen != dir.gen || c.Seat < 0 || c.Seat >= len(st.Seats) || !st.Seats[c.Seat].Bot {
			continue
		}
		if now-c.AtMs > BotCueStaleMs {
			continue
		}
		due = append(due, c)
	}
	dir.cues = keep
	sort.SliceStable(due, func(i, j int) bool { return due[i].AtMs < due[j].AtMs })
	for _, c := range due {
		stat := dir.Stats[c.Seat]
		if stat == nil {
			stat = &[3]int{}
			dir.Stats[c.Seat] = stat
		}
		switch c.Kind {
		case CueMutter:
		case CueAct:
			stat[0]++
		case CueEmoji:
			stat[1]++
		default:
			stat[2]++
			noteLine(dir, c.Seat, c.AtMs, c.LineKey)
		}
	}
	return due
}

func planFor(st *TableState, seatIdx int, kind string) *BotPlan {
	if st.Director == nil {
		return nil
	}
	p := st.Director.plan
	if p != nil && p.Gen == st.Director.gen && p.Seat == seatIdx && p.Kind == kind {
		return p
	}
	return nil
}

// DirectorPlan returns the plan of the bot that has to act now, or nil. For tests and simulations.
func DirectorPlan(st *TableState) *BotPlan {
	if st == nil || st.Director == nil {
		return nil
	}
	return st.Director.plan
}

// directorTurnMove is the move for a turn: the planned one for a bot that planned it, a fresh decision otherwise.
func directorTurnMove(st *TableState, seatIdx int) aiMove {
	if p := planFor(st, seatIdx, "turn"); p != nil && p.move.action != "" {
		return p.move
	}
	return decideAiTurn(st, seatIdx)
}

func directorTarget(st *TableState, seatIdx int) int {
	if p := planFor(st, seatIdx, "target"); p != nil && p.TargetSeat >= 0 {
		return p.TargetSeat
	}
	return decideAiTarget(st, seatIdx)
}

func directorPhoneApp(st *TableState, seatIdx int) string {
	seat := &st.Seats[seatIdx]
	if p := planFor(st, seatIdx, "phone"); p != nil && p.App != "" {
		opened := false
		for _, a := range seat.CheckedApps {
			if a == p.App {
				opened = true
				break
			}
		}
		if !opened {
			return p.App
		}
	}
	return decideAiPhoneApp(seat)
}

// directorSave is what a bot uses instead of opening the message it has to open, or nil.
func directorSave(st *TableState, seatIdx int) *ItemUse {
	if p := planFor(st, seatIdx, "phone"); p != nil {
		return p.Save
	}
	return nil
}

// DirectorOnStare: a person stares at a bot. It may answer with an emoji or a line (its pose is handled by the pose tree).
func DirectorOnStare(st *TableState, botSeat int, now int64) {
	if st == nil {
		return
	}
	maybeEmote(st, directorOf(st), botSeat, "stared", float64(now)+700*tablePace(st), 0.2)
}

// ---------------- Showing acts on clients that only know poses ----------------

// ActToPose is the pose frame that stands in for an act on a client that only knows pose messages.
func ActToPose(cue BotCue, now int64) (SeatPoseFrame, bool) {
	if cue.Kind != CueAct || cue.Act == "" {
		return SeatPoseFrame{}, false
	}
	seat := cue.Seat
	var tgt *int
	if cue.TargetSeat >= 0 {
		tgt = intPtr(cue.TargetSeat)
	}
	toward := SeatRelativeLookYaw(seat, tgt)
	away := 0.95
	if toward > 0.1 {
		away = -1.0
	} else if toward < -0.1 {
		away = 1.0
	}
	frame := func(yaw, pitch, lean float64, gesture string, lookAt *int) (SeatPoseFrame, bool) {
		return SeatPoseFrame{
			Seat:       seat,
			Yaw:        poseRound3(poseClamp(yaw, PoseYawMin, PoseYawMax)),
			Pitch:      poseRound3(poseClamp(pitch, PosePitchMin, PosePitchMax)),
			Lean:       poseRound3(poseClamp(lean, PoseLeanMin, PoseLeanMax)),
			Gesture:    gesture,
			LookAtSeat: lookAt,
			Ts:         now,
		}, true
	}
	switch cue.Act {
	case "look_cards", "sort_cards", "hover_card":
		return frame(0, -0.42, 0.06, "none", nil)
	case "look_seat":
		return frame(toward, -0.02, 0.08, "none", tgt)
	case "stare":
		return frame(toward, -0.04, 0.38, "stare", tgt)
	case "avert_gaze":
		return frame(away, -0.3, -0.14, "none", nil)
	case "look_pile":
		return frame(0, -0.22, 0.12, "none", nil)
	case "peek_neighbor":
		return frame(toward*1.25, -0.3, 0.42, "none", tgt)
	case "look_phone", "phone_hover":
		return frame(0.18, -0.58, 0.1, "none", nil)
	case "nod":
		return frame(toward, 0.03, 0.12, "nod", tgt)
	case "shake_head":
		return frame(toward, 0, 0.2, "shake", tgt)
	case "shrug":
		return frame(0, -0.05, 0, "shrug", nil)
	case "smirk":
		return frame(toward, 0.04, 0.3, "taunt", tgt)
	case "fidget":
		return frame(0.12, -0.2, -0.06, "none", nil)
	case "wipe_brow", "gulp":
		return frame(0, -0.3, -0.08, "none", nil)
	case "sip_drink":
		return frame(0, 0.12, -0.05, "none", nil)
	case "lean_in":
		return frame(toward, -0.03, 0.4, "none", tgt)
	case "lean_back":
		return frame(0, 0.1, -0.2, "none", nil)
	case "tap_table":
		return frame(toward, -0.05, 0.2, "none", tgt)
	case "sigh":
		return frame(0, -0.3, -0.1, "shrug", nil)
	case "laugh":
		return frame(toward, 0.2, -0.1, "nod", tgt)
	case "slump":
		return frame(0, -0.6, -0.22, "none", nil)
	case "celebrate":
		return frame(0, 0.25, 0.1, "taunt", nil)
	}
	return SeatPoseFrame{}, false
}

// PoseToAct is the act name that describes a pose frame (used for the pose tree's reaction to being stared at).
// The second result is the target seat, or -1.
func PoseToAct(frame SeatPoseFrame) (string, int) {
	target := -1
	if frame.LookAtSeat != nil {
		target = *frame.LookAtSeat
	}
	switch frame.Gesture {
	case "stare":
		return "stare", target
	case "taunt":
		return "smirk", target
	case "nod":
		return "nod", target
	case "shake":
		return "shake_head", target
	case "shrug":
		return "shrug", target
	}
	if target >= 0 {
		return "look_seat", target
	}
	return "avert_gaze", -1
}

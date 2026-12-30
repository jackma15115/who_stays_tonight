package engine

import (
	"math"
	"strconv"
	"strings"
	"sync/atomic"
)

// Tuning tables for the AI opponents: what each of the four levels does, and how each of the
// eight characters tilts it. Nothing here reads game state. The TypeScript twin is
// shared/botPersona.ts; keep the numbers the same in both.

// BotIntent says why a bot made its move. It drives think time and the acts it shows, and is
// never sent to clients.
type BotIntent string

const (
	IntentTruth        BotIntent = "truth"         // honest play, nothing to hide
	IntentBluffForced  BotIntent = "bluff_forced"  // no true card left, has to lie
	IntentBluffPlanned BotIntent = "bluff_planned" // lies on purpose while still holding true cards
	IntentBluffClumsy  BotIntent = "bluff_clumsy"  // careless lie of a weak player
	IntentTrap         BotIntent = "trap"          // honest play dressed up to bait a call
	IntentSpecial      BotIntent = "special"       // DEVIL / MASTER / CHAOS card
	IntentCallSure     BotIntent = "call_sure"
	IntentCallGamble   BotIntent = "call_gamble"
)

func isBluffIntent(intent BotIntent) bool {
	return intent == IntentBluffForced || intent == IntentBluffPlanned || intent == IntentBluffClumsy
}

// BotLevelProfile holds everything that differs between the four AI levels.
type BotLevelProfile struct {
	// Think time, in ms at pace 1. Every decision takes the floor in BotThinkLimits plus an extra
	// that varies like a person's. These are the typical extras.
	PlayExtraMs   float64
	CallExtraMs   float64
	PhoneExtraMs  float64
	TargetExtraMs float64
	TimeSpread    float64 // 1 = ordinary human spread; higher = more uneven
	// TimingTell is the timing tell the acts of a turn are laid out on (as it was before December 2026): the acts, and
	// every random number drawn after them, stay as they were; the time the move really takes only stretches them.
	TimingTell float64
	// LieSlow: how much longer the extra gets when lying (0.95 = 95% longer), the tell people can time. TruthQuick: how
	// much shorter it gets over a true card. Together the mean stays as it was. Both are for laying cards; over the dice
	// the tell stays as it was (TimingTell), as lies are much rarer there.
	LieSlow    float64
	TruthQuick float64

	Leak      float64 // chance that real nervousness or real confidence shows in the acts
	FalseTell float64 // chance to stage a false tell when there is something to gain

	ActRate   float64 // idle acts per 10 seconds of thinking
	PeekRate  float64 // weight of trying to sneak a look at a neighbour's hand
	StareRate float64 // weight of staring at another player

	EmoteRate float64 // multiplier on every emote chance
	ChatShare float64 // share of emotes sent as a chat line instead of an emoji

	PlanBluff    float64 // base chance of a planned bluff when it looks safe
	TrapRate     float64 // base chance of laying two true cards at once to bait a call
	ImpulseBluff float64 // chance of an unplanned lie while holding a true card
	Memory       float64 // how much the bot trusts what it has seen of each player

	// Difficulty: the two knobs, by mode. Tuned so that a 老员工 against three bots of the level wins about
	// 45 / 25 / 15 / 9 of a hundred, in every mode (scripts/test_ai_difficulty.mjs; docs/redesign/ai-behaviour.md,
	// 难度怎么控制). 老员工 is the yardstick: both 0.
	// AsRegular (老油条, 老狐狸): the share of turns played the way a 老员工 plays them (decideAiTurn as level 1), drawn
	// afresh each turn. The higher, the weaker.
	AsRegular map[string]float64
	// Whim (实习生): the chance to call a play (over the dice: a bid) on a whim, whatever the cards or dice say. The
	// higher, the weaker. Only level 0 reads it.
	Whim map[string]float64
}

// noKnob is the difficulty knob left alone: 0 in every mode.
var noKnob = map[string]float64{"classic": 0, "devil": 0, "chaos": 0, "dice": 0, "items": 0}

// BotLevels: 0 实习生, 1 老员工, 2 老油条, 3 老狐狸.
var BotLevels = [4]BotLevelProfile{
	{
		PlayExtraMs: 4_000, CallExtraMs: 5_000, PhoneExtraMs: 4_000, TargetExtraMs: 2_500,
		TimeSpread: 1.4, TimingTell: 0.6, LieSlow: 0.95, TruthQuick: 0.47,
		Leak: 0.85, FalseTell: 0,
		ActRate: 3.0, PeekRate: 0.9, StareRate: 0.25,
		EmoteRate: 1.15, ChatShare: 0.3,
		PlanBluff: 0, TrapRate: 0, ImpulseBluff: 0, Memory: 0,
		AsRegular: noKnob,
		Whim:      map[string]float64{"classic": 0.34, "devil": 0.35, "chaos": 0.58, "dice": 0.07, "items": 0.32},
	},
	{
		PlayExtraMs: 3_500, CallExtraMs: 4_500, PhoneExtraMs: 3_500, TargetExtraMs: 2_200,
		TimeSpread: 1.15, TimingTell: 0.3, LieSlow: 0.55, TruthQuick: 0.26,
		Leak: 0.5, FalseTell: 0,
		ActRate: 2.6, PeekRate: 0.6, StareRate: 0.45,
		EmoteRate: 1.0, ChatShare: 0.4,
		PlanBluff: 0, TrapRate: 0, ImpulseBluff: 0.08, Memory: 0.25,
		AsRegular: noKnob,
		Whim:      noKnob,
	},
	{
		PlayExtraMs: 3_000, CallExtraMs: 4_000, PhoneExtraMs: 3_000, TargetExtraMs: 1_800,
		TimeSpread: 0.95, TimingTell: 0.06, LieSlow: 0.3, TruthQuick: 0.13,
		Leak: 0.15, FalseTell: 0.35,
		ActRate: 2.3, PeekRate: 0.35, StareRate: 0.9,
		EmoteRate: 0.85, ChatShare: 0.5,
		PlanBluff: 0.5, TrapRate: 0.15, ImpulseBluff: 0, Memory: 0.6,
		AsRegular: map[string]float64{"classic": 0.26, "devil": 0.12, "chaos": 0.29, "dice": 0.41, "items": 0.14},
		Whim:      noKnob,
	},
	{
		PlayExtraMs: 2_600, CallExtraMs: 3_500, PhoneExtraMs: 2_500, TargetExtraMs: 1_500,
		TimeSpread: 0.85, TimingTell: 0, LieSlow: 0, TruthQuick: 0,
		Leak: 0.05, FalseTell: 0.6,
		ActRate: 2.1, PeekRate: 0.2, StareRate: 1.1,
		EmoteRate: 0.75, ChatShare: 0.55,
		PlanBluff: 0.9, TrapRate: 0.35, ImpulseBluff: 0, Memory: 1,
		AsRegular: map[string]float64{"classic": 0.19, "devil": 0.18, "chaos": 0.08, "dice": 0.27, "items": 0.115},
		Whim:      noKnob,
	},
}

func botLevel(difficulty int) *BotLevelProfile {
	idx := difficulty
	if idx < 0 {
		idx = 0
	}
	if idx > 3 {
		idx = 3
	}
	return &BotLevels[idx]
}

// ThinkLimit is the floor and the ceiling of one kind of decision, in ms at pace 1.
type ThinkLimit struct {
	Min   float64
	Max   float64
	Extra float64 // the share of a level's typical extra that is used
}

type BotThinkKind int

const (
	ThinkPlay BotThinkKind = iota
	ThinkCall
	ThinkPhone
	ThinkTarget
	ThinkItem
)

// BotThinkLimits: Min is the floor every decision starts from. A bot never lays cards in under
// five seconds. Lowered on 22 December 2026 (from 10 to 28 s for laying cards) so that a match
// takes about 5 to 15 minutes. As BOT_THINK_LIMITS in botPersona.ts.
var BotThinkLimits = [5]ThinkLimit{
	ThinkPlay:   {Min: 5_000, Max: 16_000, Extra: 0.6},
	ThinkCall:   {Min: 2_500, Max: 12_000, Extra: 0.6},
	ThinkPhone:  {Min: 3_000, Max: 11_000, Extra: 0.6},
	ThinkTarget: {Min: 2_000, Max: 7_000, Extra: 0.6},
	ThinkItem:   {Min: 2_500, Max: 8_000, Extra: 0.6},
}

// BotLayoutLimits are the limits as they were before 22 December 2026. The acts of a decision are
// laid out on this clock and then pressed into the real think time, so every random number drawn
// stays as it was: the same seed plays the same moves whatever the limits above.
var BotLayoutLimits = [5]ThinkLimit{
	ThinkPlay:   {Min: 10_000, Max: 28_000, Extra: 1},
	ThinkCall:   {Min: 3_500, Max: 22_000, Extra: 1},
	ThinkPhone:  {Min: 4_500, Max: 20_000, Extra: 1},
	ThinkTarget: {Min: 3_000, Max: 11_000, Extra: 1},
	ThinkItem:   {Min: 4_000, Max: 13_000, Extra: 1},
}

// BotPersona is the tilt of one character. Every field is about -1..1 and moves a level's numbers
// by a few tenths at most, so four bots of one level are not four copies.
type BotPersona struct {
	Bluff  float64 // lies more readily
	Call   float64 // calls more readily
	Tempo  float64 // plays faster (+) or slower (-)
	Chatty float64 // uses emoji more
	Talk   float64 // speaks more: by the person who sits there now (client/src/stage/game/names.ts), not by the old name below
	Nerve  float64 // keeps a straight face (+) or leaks (-)
	Stare  float64 // looks at people more
	Showy  float64 // likes big plays and taunts
	Bait   float64 // likes baiting with false tells
}

var neutralPersona = BotPersona{}

var BotPersonas = map[string]BotPersona{
	"char_m1": {Bluff: 0.6, Call: -0.1, Tempo: 0.2, Chatty: 0, Talk: -0.8, Nerve: 0.5, Stare: 0, Showy: 0, Bait: 0},          // 阿杰
	"char_f1": {Bluff: -0.2, Call: 0.3, Tempo: -0.1, Chatty: -0.7, Talk: -0.1, Nerve: 0.6, Stare: 0.2, Showy: -0.3, Bait: 0}, // 温宁
	"char_m2": {Bluff: 0.3, Call: 0, Tempo: -0.2, Chatty: 0.5, Talk: 0.9, Nerve: 0.3, Stare: 0.3, Showy: 0.8, Bait: 0.2},     // 老周
	"char_m3": {Bluff: -0.1, Call: 0.4, Tempo: 0, Chatty: -0.3, Talk: 0.1, Nerve: 0.2, Stare: 0.9, Showy: 0, Bait: 0},        // 韩默
	"char_m4": {Bluff: 0.1, Call: -0.1, Tempo: 0.3, Chatty: 0.4, Talk: -0.3, Nerve: 0, Stare: 0.1, Showy: 0.3, Bait: 0.8},    // 陆川
	"char_f2": {Bluff: 0.4, Call: -0.2, Tempo: -0.5, Chatty: 0, Talk: 1.0, Nerve: 0.8, Stare: 0.4, Showy: 0.2, Bait: 0.2},    // 沈曼
	"char_f3": {Bluff: -0.4, Call: 0.8, Tempo: 0.1, Chatty: -0.1, Talk: 0.1, Nerve: 0.3, Stare: 0.3, Showy: 0, Bait: 0},      // 唐棠
	"char_f4": {Bluff: 0.2, Call: 0.2, Tempo: 0.4, Chatty: 0.6, Talk: -0.9, Nerve: -0.7, Stare: -0.2, Showy: 0.5, Bait: 0},   // 小夏
}

func botPersona(charID string) *BotPersona {
	if p, ok := BotPersonas[charID]; ok {
		return &p
	}
	return &neutralPersona
}

// Pace: speed factor for everything a bot does on the clock. 1 is the human-like pace of real
// play; 0.2 makes bots five times faster for tests and local work. Set once at server start from
// the AI_PACE environment variable.
const (
	BotPaceMin = 0.02
	BotPaceMax = 3.0
)

var botPaceBits atomic.Uint64

func init() {
	botPaceBits.Store(math.Float64bits(1))
}

// ParseBotPace reads a pace setting; anything empty or invalid means 1.
func ParseBotPace(raw string) float64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 1
	}
	n, err := strconv.ParseFloat(raw, 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) || n <= 0 {
		return 1
	}
	return math.Max(BotPaceMin, math.Min(BotPaceMax, n))
}

func SetBotPace(pace float64) {
	if math.IsNaN(pace) || pace <= 0 {
		pace = 1
	}
	botPaceBits.Store(math.Float64bits(math.Max(BotPaceMin, math.Min(BotPaceMax, pace))))
}

func BotPace() float64 {
	return math.Float64frombits(botPaceBits.Load())
}

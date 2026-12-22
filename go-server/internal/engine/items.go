package engine

import (
	"errors"
	"strings"
	"sync"

	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/types"
)

// The item mode ("items", 道具赛): classic play, and everybody holds a few things to use at set moments. The rules are in
// docs/redesign/item-mode-rules.md. The TypeScript twin is in shared/constants.ts and the item section of
// shared/gameEngine.ts: same order, same numbers, same random draws.

type itemMoment int

const (
	beforeDeal itemMoment = iota
	beforePlay
	withPlay
	beforePhone
)

type itemDef struct {
	id     string
	weight float64 // the chance in percent that one drawn item is this one
	moment itemMoment
}

// itemDefs is in the order of the rules.
var itemDefs = []itemDef{
	{"fruit", 3, beforePlay},
	{"tissue", 6, beforeDeal},
	{"pot", 6, beforePhone},
	{"jammer", 10, beforePhone},
	{"stamp", 10, withPlay},
	{"change", 10, beforePlay},
	{"shredder", 14, beforePlay},
	{"boss_call", 14, beforePlay},
	{"chair", 14, beforePlay},
	{"urge", 13, beforePlay},
}

const (
	// Items are handed out as rounds 1, 4, 7, … begin; nobody keeps more than two.
	ItemRounds  = 3
	ItemHoldMax = 2
	// Time to drop one of three; time for the secret choice before the deal, longer where there is a new item to read.
	ItemDiscardMs  = 15_000
	ItemBreakMs    = 6_000
	ItemBreakNewMs = 9_000
	// How long the table is shown that a message was not opened.
	ItemShownMs = 2_600
)

// ItemTable is the item mode's part of the table. Everything in it but Starter and Fresh is public.
type ItemTable struct {
	TurnDir int
	Urges   int
	Stamped bool
	Passed  []int
	Event   *types.ItemEvent
	Starter int  // who begins once the cards are dealt (-1: anybody)
	Fresh   bool // items were handed out as this round began
	Loser   int  // who lost this round, or -1
}

// ItemUse is what a use of an item comes with, by item.
type ItemUse struct {
	Item       string
	TargetSeat int    // fruit, boss_call, pot: on whom
	Card       string // change: the new true card
	CardIndex  int    // shredder: which card of the hand
}

func itemDefOf(item string) *itemDef {
	for i := range itemDefs {
		if itemDefs[i].id == item {
			return &itemDefs[i]
		}
	}
	return nil
}

func itemIndex(items []string, item string) int {
	for i, one := range items {
		if one == item {
			return i
		}
	}
	return -1
}

func (st *TableState) turnDir() int {
	if st.Items != nil {
		return st.Items.TurnDir
	}
	return 1
}

// seatOn is the seat `step` places on, the way play goes round just now.
func seatOn(st *TableState, fromSeat, step int) int {
	n := len(st.Seats)
	return ((fromSeat+step*st.turnDir())%n + n) % n
}

var (
	fixedMu    sync.Mutex
	fixedDraws []string
	fixedAt    int
)

// FixItemDraws is for local tests only: what the draws give, one after the other and then from the start again
// ("fruit,-,stamp"; "-" is left to chance). Set from the ITEM_DRAWS environment variable; without it nothing changes.
// It returns what it took, for the log.
func FixItemDraws(raw string) string {
	fixedMu.Lock()
	defer fixedMu.Unlock()
	fixedDraws, fixedAt = nil, 0
	for _, one := range strings.Split(raw, ",") {
		one = strings.TrimSpace(one)
		if one == "" {
			continue
		}
		if itemDefOf(one) == nil {
			one = "-"
		}
		fixedDraws = append(fixedDraws, one)
	}
	return strings.Join(fixedDraws, ",")
}

// fixedDraw is the item that a test wants next, or "".
func fixedDraw() string {
	fixedMu.Lock()
	defer fixedMu.Unlock()
	if len(fixedDraws) == 0 {
		return ""
	}
	one := fixedDraws[fixedAt%len(fixedDraws)]
	fixedAt++
	if one == "-" {
		return ""
	}
	return one
}

// drawItem is one item, by the chances of the rules. Draws one random number.
func drawItem() string {
	left := rnd() * 100
	if fixed := fixedDraw(); fixed != "" {
		return fixed
	}
	for i := range itemDefs {
		left -= itemDefs[i].weight
		if left < 0 {
			return itemDefs[i].id
		}
	}
	return itemDefs[len(itemDefs)-1].id
}

// itemWorth is what is worth keeping, the best first: what an AI seat goes by when it has to drop one.
var itemWorth = []string{"pot", "jammer", "tissue", "stamp", "change", "boss_call", "fruit", "urge", "shredder", "chair"}

// decideAiDrop is which of its three items an AI seat drops. Draws two random numbers.
func decideAiDrop(seat *SeatState) int {
	rAny := rnd()
	rWhich := rnd()
	careless := 0.0
	if seat.Difficulty == 0 {
		careless = 1
	} else if seat.Difficulty == 1 {
		careless = 0.4
	}
	if rAny < careless {
		return int(rWhich * float64(len(seat.Items)))
	}
	worst := 0
	for i, item := range seat.Items {
		if itemIndex(itemWorth, item) > itemIndex(itemWorth, seat.Items[worst]) {
			worst = i
		}
	}
	return worst
}

func dropAt(items []string, index int) []string {
	out := make([]string, 0, len(items))
	out = append(out, items[:index]...)
	return append(out, items[index+1:]...)
}

func holdsTooMany(seat *SeatState) bool {
	return seat.Alive && len(seat.Items) > ItemHoldMax
}

func anyHoldsTooMany(st *TableState) bool {
	for i := range st.Seats {
		if holdsTooMany(&st.Seats[i]) {
			return true
		}
	}
	return false
}

func startItemRound(st *TableState, nowMs int64, firstSeat int) {
	first := st.Round == 1 // (a match, or a rematch at the same table)
	var event *types.ItemEvent
	if !first && st.Items != nil {
		event = st.Items.Event
	}
	st.Items = &ItemTable{
		TurnDir: 1,
		Passed:  make([]int, 0),
		Event:   event,
		Starter: firstSeat,
		Fresh:   (st.Round-1)%ItemRounds == 0,
		Loser:   -1,
	}
	for i := range st.Seats {
		s := &st.Seats[i]
		if first || !s.Alive || s.Items == nil {
			s.Items = make([]string, 0)
		}
		s.ItemUsed = ""
		s.Away = false
		s.OnBreak = false
		s.Peek = nil
		s.Hand = make([]string, 0)
		s.HandCount = 0
		s.Dice = make([]int, 0)
		s.RoundPlayed = make([]string, 0)
	}
	if st.Items.Fresh {
		for _, i := range AliveSeatIndices(st) {
			st.Seats[i].Items = append(st.Seats[i].Items, drawItem())
		}
		// (an AI seat drops its third at once, a person is asked)
		for _, i := range AliveSeatIndices(st) {
			if s := &st.Seats[i]; s.Bot && len(s.Items) > ItemHoldMax {
				s.Items = dropAt(s.Items, decideAiDrop(s))
			}
		}
		if anyHoldsTooMany(st) {
			st.Phase = "item_discard"
			markPhaseSchedule(st, nowMs, ItemDiscardMs, 0)
			return
		}
	}
	openBreak(st, nowMs)
}

// ApplyDropItem lets one of three go. The new one is the last of them.
func ApplyDropItem(st *TableState, seatIdx, index int, nowMs int64) error {
	if st.Phase != "item_discard" {
		return errors.New("invalid phase")
	}
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !holdsTooMany(&st.Seats[seatIdx]) {
		return errors.New("nothing to drop")
	}
	seat := &st.Seats[seatIdx]
	if index < 0 || index >= len(seat.Items) {
		return errors.New("no such item")
	}
	seat.Items = dropAt(seat.Items, index)
	if !anyHoldsTooMany(st) {
		openBreak(st, nowMs)
	}
	return nil
}

// openBreak begins the secret choice before the deal. It is there whenever anybody at a table of three or more holds an
// item at all, and always takes its full time: that it is there, and how long it takes, must not say who holds a tissue.
func openBreak(st *TableState, nowMs int64) {
	survivors := AliveSeatIndices(st)
	held := false
	for _, i := range survivors {
		if len(st.Seats[i].Items) > 0 {
			held = true
		}
	}
	if len(survivors) < 3 || !held {
		dealRound(st, nowMs, st.Items.Starter)
		return
	}
	st.Phase = "item_break"
	ms := int64(ItemBreakMs)
	if st.Items.Fresh {
		ms = ItemBreakNewMs
	}
	markPhaseSchedule(st, nowMs, readingMs(st, ms), 0)
}

func ApplyTakeBreak(st *TableState, seatIdx int, on bool) error {
	if st.Phase != "item_break" {
		return errors.New("invalid phase")
	}
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !st.Seats[seatIdx].Alive {
		return errors.New("seat not alive")
	}
	if itemIndex(st.Seats[seatIdx].Items, "tissue") < 0 {
		return errors.New("you do not hold this item")
	}
	st.Seats[seatIdx].OnBreak = on
	return nil
}

// closeBreak: everybody who chose the washroom shows it, all at once; with too few left at the table it was for nothing.
func closeBreak(st *TableState, nowMs int64) {
	survivors := AliveSeatIndices(st)
	going := make([]int, 0, len(survivors))
	for _, i := range survivors {
		if s := &st.Seats[i]; s.OnBreak && itemIndex(s.Items, "tissue") >= 0 {
			going = append(going, i)
		}
	}
	if len(going) > 0 {
		tooFew := len(survivors)-len(going) < 2
		for _, i := range going {
			s := &st.Seats[i]
			s.Items = dropAt(s.Items, itemIndex(s.Items, "tissue"))
			s.ItemUsed = "tissue"
			s.Away = !tooFew
		}
		showItem(st, types.ItemEvent{Item: "tissue", Seats: going, Void: tooFew})
	}
	for i := range st.Seats {
		st.Seats[i].OnBreak = false
	}
	dealRound(st, nowMs, st.Items.Starter)
}

func showItem(st *TableState, event types.ItemEvent) {
	event.N = 1
	if st.Items.Event != nil {
		event.N = st.Items.Event.N + 1
	}
	st.Items.Event = &event
}

// spendItem: the item leaves the hand and lies on the table, for all to see.
func spendItem(st *TableState, seatIdx int, item string, event types.ItemEvent) {
	seat := &st.Seats[seatIdx]
	seat.Items = dropAt(seat.Items, itemIndex(seat.Items, item))
	seat.ItemUsed = item
	event.Item = item
	event.Seats = []int{seatIdx}
	showItem(st, event)
}

// canBeTarget is whether an item can be used on this seat by another one: in the round, and not the user.
func canBeTarget(st *TableState, seatIdx int, item string, target int) bool {
	if target < 0 || target >= len(st.Seats) || target == seatIdx {
		return false
	}
	seat := &st.Seats[target]
	if !seat.Alive || seat.Away {
		return false
	}
	switch item {
	case "fruit":
		return len(seat.Hand) > 0
	case "boss_call":
		return len(seat.CheckedApps) < len(catalog.WorkApps)-2
	case "pot":
		return st.Items == nil || !containsInt(st.Items.Passed, target)
	}
	return false
}

func anyTarget(st *TableState, seatIdx int, item string) bool {
	for i := range st.Seats {
		if canBeTarget(st, seatIdx, item, i) {
			return true
		}
	}
	return false
}

func needsTarget(item string) bool {
	return item == "fruit" || item == "boss_call" || item == "pot"
}

// itemRefusal is why a seat cannot use an item just now, or nil when it can. Says nothing that the seat does not know.
func itemRefusal(st *TableState, seatIdx int, item string) error {
	def := itemDefOf(item)
	if st.GameMode != "items" || st.Items == nil || def == nil {
		return errors.New("no items in this mode")
	}
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !st.Seats[seatIdx].Alive || st.Seats[seatIdx].Away {
		return errors.New("seat not alive")
	}
	seat := &st.Seats[seatIdx]
	if itemIndex(seat.Items, item) < 0 {
		return errors.New("you do not hold this item")
	}
	if seat.ItemUsed != "" {
		return errors.New("one item a round")
	}
	if def.moment == beforeDeal {
		return errors.New("use it before the deal")
	}
	if def.moment == beforePhone {
		if st.Phase != "phone_check" || st.PunishedSeat == nil || *st.PunishedSeat != seatIdx {
			return errors.New("not your phone check")
		}
	} else if st.Phase != "playing" || st.TurnSeat != seatIdx {
		return errors.New("not your turn")
	}
	if needsTarget(item) {
		if anyTarget(st, seatIdx, item) {
			return nil
		}
		return errors.New("nobody to use it on")
	}
	if item == "stamp" {
		// (with nobody left to play on, the rules have the play called at once)
		for i := range st.Seats {
			if i != seatIdx && st.Seats[i].Alive && len(st.Seats[i].Hand) > 0 {
				return nil
			}
		}
		return errors.New("nobody could play on")
	}
	if item == "shredder" && len(seat.Hand) < 2 {
		return errors.New("your last card has to be played")
	}
	return nil
}

// ApplyUseItem uses an item that is not part of a play (ApplyPlay) and not chosen in secret (ApplyTakeBreak).
func ApplyUseItem(st *TableState, seatIdx int, use ItemUse, nowMs int64) error {
	item := use.Item
	if err := itemRefusal(st, seatIdx, item); err != nil {
		return err
	}
	if item == "stamp" {
		return errors.New("use it with a play")
	}
	seat := &st.Seats[seatIdx]
	table := st.Items
	targetSeat := use.TargetSeat
	if needsTarget(item) && !canBeTarget(st, seatIdx, item, targetSeat) {
		return errors.New("not on this one")
	}

	switch item {
	case "jammer":
		// one message less to open
		spendItem(st, seatIdx, item, types.ItemEvent{})
		st.Phase = "item_shown"
		markPhaseSchedule(st, nowMs, readingMs(st, ItemShownMs), 0)
		return nil
	case "pot":
		// somebody else opens this one
		spendItem(st, seatIdx, item, types.ItemEvent{Target: intPtr(targetSeat)})
		table.Passed = append(table.Passed, seatIdx)
		st.PunishedSeat = intPtr(targetSeat)
		markPhaseSchedule(st, nowMs, PhoneCheckTimeoutMs, AiPhoneDelayMs)
		return nil
	case "fruit":
		seat.Peek = &types.ItemPeek{Seat: targetSeat, Cards: cloneStrings(st.Seats[targetSeat].Hand)}
		spendItem(st, seatIdx, item, types.ItemEvent{Target: intPtr(targetSeat)})
	case "boss_call":
		target := &st.Seats[targetSeat]
		safe := make([]string, 0, len(catalog.WorkApps))
		for _, app := range remainingAppsForSeat(target) {
			if app != target.BombApp {
				safe = append(safe, app)
			}
		}
		// (two messages stay unread, whatever happens)
		count := minInt(2, len(safe)-1)
		apps := make([]string, 0, 2)
		for i := 0; i < count; i++ {
			at := rndIntn(len(safe))
			apps = append(apps, safe[at])
			safe = dropAt(safe, at)
		}
		target.CheckedApps = append(target.CheckedApps, apps...)
		spendItem(st, seatIdx, item, types.ItemEvent{Target: intPtr(targetSeat), Apps: apps})
	case "change":
		if itemIndex(TargetCards, use.Card) < 0 || use.Card == st.TargetCard {
			return errors.New("pick another card")
		}
		st.TargetCard = use.Card
		spendItem(st, seatIdx, item, types.ItemEvent{Card: use.Card})
	case "shredder":
		if use.CardIndex < 0 || use.CardIndex >= len(seat.Hand) {
			return errors.New("no such card")
		}
		// (gone, and only its owner knows what it was)
		seat.RoundPlayed = append(seat.RoundPlayed, seat.Hand[use.CardIndex])
		seat.Hand = dropAt(seat.Hand, use.CardIndex)
		seat.HandCount = len(seat.Hand)
		spendItem(st, seatIdx, item, types.ItemEvent{})
	case "chair":
		table.TurnDir = -table.TurnDir
		spendItem(st, seatIdx, item, types.ItemEvent{})
	default:
		table.Urges++
		spendItem(st, seatIdx, item, types.ItemEvent{})
	}
	// the turn goes on, with its full time
	markPhaseSchedule(st, nowMs, TurnTimeoutMs, randomAiThinkDelay())
	return nil
}

// opensOwed is how many messages the loser of this round has to open.
func opensOwed(st *TableState, loser int) int {
	n := 1
	if st.Seats[loser].ItemUsed == "fruit" {
		n = 2
		for i := range st.Seats {
			if !st.Seats[i].Alive {
				n++
			}
		}
	}
	return n + st.Items.Urges
}

// nextOpen: the next message that is owed, or the next round, or the end.
func nextOpen(st *TableState, nowMs int64) {
	survivors := AliveSeatIndices(st)
	for len(survivors) > 1 && len(st.PunishQueue) > 0 {
		next := st.PunishQueue[0]
		st.PunishQueue = st.PunishQueue[1:]
		if next < 0 || next >= len(st.Seats) || !st.Seats[next].Alive {
			continue
		}
		st.PunishedSeat = intPtr(next)
		st.PhoneResult = nil
		st.Items.Passed = make([]int, 0)
		st.Phase = "phone_check"
		markPhaseSchedule(st, nowMs, PhoneCheckTimeoutMs, AiPhoneDelayMs)
		return
	}
	// (whoever lost the round begins the next one, also when somebody else opened the message for them)
	loser := maxInt(0, st.Items.Loser)
	starter := loser
	for step := 0; step < len(st.Seats) && !st.Seats[starter].Alive; step++ {
		starter = (loser + step + 1) % len(st.Seats)
	}
	startNewRoundWithStarter(st, nowMs, starter)
}

// itemPhaseDueMs is when a phase of the item mode is over by itself (0: not one of them). People get the same grace as on
// their turn.
func itemPhaseDueMs(st *TableState) int64 {
	if st.Phase == "item_shown" {
		return st.DeadlineMs
	}
	if st.Phase != "item_discard" && st.Phase != "item_break" {
		return 0
	}
	for i := range st.Seats {
		if s := &st.Seats[i]; s.Alive && !s.Bot && s.Connected {
			return st.DeadlineMs + LatencyGraceMs
		}
	}
	return st.DeadlineMs
}

func advanceItemPhase(st *TableState, nowMs int64) {
	switch st.Phase {
	case "item_discard":
		// (time is up: the new one goes)
		for i := range st.Seats {
			for s := &st.Seats[i]; holdsTooMany(s); {
				s.Items = s.Items[:len(s.Items)-1]
			}
		}
		openBreak(st, nowMs)
	case "item_break":
		closeBreak(st, nowMs)
	case "item_shown":
		nextOpen(st, nowMs)
	}
}

// publicItems is what everybody sees of the items; nil in the other modes.
func publicItems(st *TableState) *types.PublicItems {
	if st.Items == nil {
		return nil
	}
	out := &types.PublicItems{
		Counts:  make([]int, len(st.Seats)),
		Used:    make([]*string, len(st.Seats)),
		Away:    make([]bool, len(st.Seats)),
		TurnDir: st.Items.TurnDir,
		Urges:   st.Items.Urges,
		Stamped: st.Items.Stamped,
		Passed:  cloneInts(st.Items.Passed),
	}
	for i := range st.Seats {
		s := &st.Seats[i]
		out.Counts[i] = len(s.Items)
		if s.ItemUsed != "" {
			out.Used[i] = strPtr(s.ItemUsed)
		}
		out.Away[i] = s.Away
	}
	if st.Items.Event != nil {
		event := *st.Items.Event
		out.Event = &event
	}
	return out
}

// PrivateItemsView is what only this seat is told of the items; nil in the other modes.
func PrivateItemsView(st *TableState, seatIdx int) *types.PrivateItems {
	if st == nil || st.Items == nil || seatIdx < 0 || seatIdx >= len(st.Seats) {
		return nil
	}
	seat := &st.Seats[seatIdx]
	return &types.PrivateItems{Mine: cloneStrings(seat.Items), Peek: seat.Peek, OnBreak: seat.OnBreak}
}

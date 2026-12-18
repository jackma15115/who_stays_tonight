package engine

import (
	"errors"
	"math"
	"math/rand"
	"sort"
	"time"

	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/types"
)

const (
	HandSize              = 5
	ChaosHandSize         = 3
	MaxPlayCards          = 3
	DiceCount             = 5
	DiceMaxDrinks         = 2
	RoundIntroMs          = 3_400
	TurnTimeoutMs         = 48_000
	ChooseTargetWindowMs  = 15_000
	PhoneCheckTimeoutMs   = 28_000
	RevealDelayMs         = 4_200
	PhoneSafeDelayMs      = 3_000
	PhoneBombDelayMs      = 4_300
	DiceRevealDelayMs     = 3_800
	AiThinkMinMs          = 2_500
	AiThinkMaxMs          = 3_700
	AiChooseDelayMs       = 2_800
	AiPhoneDelayMs        = 4_400
	LatencyGraceMs        = 1_200
	ReconnectGraceMs      = 3_500
	InitialConnectGraceMs = 6_000
)

var (
	TargetCards      = []string{"PRD", "DDL", "REPORT"}
	ChaosTargetCards = []string{"PRD", "DDL"}
)

type SeatState struct {
	types.PublicSeat
	Hand             []string
	Dice             []int
	BombApp          string
	CaughtLies       int
	HonestPlays      int
	DisconnectedAtMs int64
}

type LastPlayCards struct {
	Seat  int
	Cards []string
}

type TableState struct {
	RoomID            string
	Code              string
	IsPrivate         bool
	GameMode          string
	AiDifficulty      int
	MasterCallbackURL string
	HostSeat          int
	Phase             string
	Round             int
	TargetCard        string
	TurnSeat          int
	DeadlineMs        int64
	PhaseEnteredMs    int64
	BotThinkDelayMs   int64
	Pile              []string
	LastPlay          *LastPlayCards
	Reveal            *types.RevealInfo
	ChooserSeat       *int
	PunishedSeat      *int
	PunishQueue       []int
	PhoneResult       *types.PhoneResultInfo
	CurrentBid        *types.DiceBid
	DiceReveal        *types.DiceRevealInfo
	WinnerSeat        *int
	RewardCoins       int
	RankDeltaWin      int
	RankDeltaLoss     int
	Seats             []SeatState
}

func intPtr(v int) *int {
	x := v
	return &x
}

func strPtr(v string) *string {
	x := v
	return &x
}

func cloneStrings(src []string) []string {
	if len(src) == 0 {
		return make([]string, 0)
	}
	out := make([]string, len(src))
	copy(out, src)
	return out
}

func cloneInts(src []int) []int {
	if len(src) == 0 {
		return make([]int, 0)
	}
	out := make([]int, len(src))
	copy(out, src)
	return out
}

func shuffleStrings(arr []string) []string {
	out := make([]string, len(arr))
	copy(out, arr)
	for i := len(out) - 1; i > 0; i-- {
		j := rand.Intn(i + 1)
		out[i], out[j] = out[j], out[i]
	}
	return out
}

func shuffleInts(arr []int) []int {
	out := make([]int, len(arr))
	copy(out, arr)
	for i := len(out) - 1; i > 0; i-- {
		j := rand.Intn(i + 1)
		out[i], out[j] = out[j], out[i]
	}
	return out
}

func RandomBombApp() string {
	return catalog.WorkApps[rand.Intn(len(catalog.WorkApps))]
}

func rollDice(n int) []int {
	out := make([]int, n)
	for i := 0; i < n; i++ {
		out[i] = 1 + rand.Intn(6)
	}
	return out
}

func randomAiThinkDelay() int64 {
	return AiThinkMinMs + rand.Int63n(AiThinkMaxMs-AiThinkMinMs)
}

func markPhaseSchedule(st *TableState, nowMs, deadlineOffset, botDelay int64) {
	st.PhaseEnteredMs = nowMs
	st.BotThinkDelayMs = botDelay
	if deadlineOffset > 0 {
		st.DeadlineMs = nowMs + deadlineOffset
	} else {
		st.DeadlineMs = 0
	}
}

func CreateTableState(init types.RoomInit) *TableState {
	gameMode := catalog.ParseGameMode(init.GameMode)
	defaultDiff := catalog.ParseAiDifficulty(init.AiDifficulty, 1)

	seats := make([]SeatState, len(init.Slots))
	for i, sl := range init.Slots {
		var uid *string
		if sl.UserID != nil && *sl.UserID != "" {
			uid = strPtr(*sl.UserID)
		}
		charID := sl.CharID
		if charID == "" {
			charID = "char_m1"
		}
		outfitID := sl.OutfitID
		if outfitID == "" {
			outfitID = "outfit_m1_1"
		}
		seats[i] = SeatState{
			PublicSeat: types.PublicSeat{
				Seat:         i,
				UserID:       uid,
				Name:         sl.Name,
				Bot:          sl.Bot,
				Difficulty:   catalog.ParseAiDifficulty(sl.Difficulty, defaultDiff),
				CharID:       charID,
				OutfitID:     outfitID,
				Alive:        true,
				Connected:    sl.Bot,
				HandCount:    0,
				CheckedApps:  make([]string, 0),
				OvertimeApp:  nil,
				EnergyDrinks: 0,
			},
			Hand:        make([]string, 0),
			Dice:        make([]int, 0),
			BombApp:     RandomBombApp(),
			CaughtLies:  0,
			HonestPlays: 0,
		}
	}

	st := &TableState{
		RoomID:            init.RoomID,
		Code:              init.Code,
		IsPrivate:         init.IsPrivate,
		GameMode:          gameMode,
		AiDifficulty:      defaultDiff,
		MasterCallbackURL: init.MasterCallbackURL,
		HostSeat:          0,
		Phase:             "lobby",
		Round:             0,
		TargetCard:        "PRD",
		TurnSeat:          0,
		DeadlineMs:        0,
		Pile:              make([]string, 0),
		PunishQueue:       make([]int, 0),
		Seats:             seats,
	}

	if !init.IsPrivate && len(seats) == catalog.TableSize {
		StartNewRound(st, time.Now().UnixMilli())
	}
	return st
}

func AliveSeatIndices(st *TableState) []int {
	out := make([]int, 0, len(st.Seats))
	for i := range st.Seats {
		if st.Seats[i].Alive {
			out = append(out, i)
		}
	}
	return out
}

func nextAliveSeat(st *TableState, fromSeat int) int {
	n := len(st.Seats)
	if n == 0 {
		return 0
	}
	for step := 1; step <= n; step++ {
		idx := (fromSeat + step) % n
		if st.Seats[idx].Alive {
			return idx
		}
	}
	return fromSeat
}

func nextActiveSeat(st *TableState, fromSeat int) int {
	n := len(st.Seats)
	if n == 0 {
		return 0
	}
	for step := 1; step <= n; step++ {
		idx := (fromSeat + step) % n
		s := &st.Seats[idx]
		if st.GameMode == "dice" {
			if s.Alive {
				return idx
			}
		} else if s.Alive && len(s.Hand) > 0 {
			return idx
		}
	}
	return fromSeat
}

func buildDeck(mode string) []string {
	if mode == "chaos" {
		deck := make([]string, 0, 12)
		for i := 0; i < 5; i++ {
			deck = append(deck, "PRD", "DDL")
		}
		deck = append(deck, "MASTER", "CHAOS")
		return shuffleStrings(deck)
	}
	deck := make([]string, 0, 20)
	for i := 0; i < 6; i++ {
		deck = append(deck, "PRD", "DDL", "REPORT")
	}
	if mode == "devil" {
		deck = append(deck, "JOKER", "DEVIL")
	} else {
		deck = append(deck, "JOKER", "JOKER")
	}
	return shuffleStrings(deck)
}

func StartNewRound(st *TableState, nowMs int64) {
	startNewRoundWithStarter(st, nowMs, -1)
}

func startNewRoundWithStarter(st *TableState, nowMs int64, firstSeat int) {
	survivors := AliveSeatIndices(st)
	if len(survivors) <= 1 {
		st.Phase = "ended"
		if len(survivors) == 1 {
			st.WinnerSeat = intPtr(survivors[0])
		} else {
			st.WinnerSeat = nil
		}
		st.DeadlineMs = 0
		return
	}

	st.Round++
	st.Pile = make([]string, 0)
	st.LastPlay = nil
	st.Reveal = nil
	st.ChooserSeat = nil
	st.PunishedSeat = nil
	st.PunishQueue = make([]int, 0)
	st.PhoneResult = nil
	st.CurrentBid = nil
	st.DiceReveal = nil
	st.Phase = "playing"

	if st.GameMode == "dice" {
		for i := range st.Seats {
			s := &st.Seats[i]
			s.Hand = make([]string, 0)
			s.HandCount = 0
			if s.Alive {
				s.Dice = rollDice(DiceCount)
			} else {
				s.Dice = make([]int, 0)
			}
		}
	} else {
		targets := TargetCards
		dealN := HandSize
		if st.GameMode == "chaos" {
			targets = ChaosTargetCards
			dealN = ChaosHandSize
		}
		st.TargetCard = targets[rand.Intn(len(targets))]
		shuffled := buildDeck(st.GameMode)
		cursor := 0
		for i := range st.Seats {
			s := &st.Seats[i]
			s.Dice = make([]int, 0)
			if s.Alive {
				end := cursor + dealN
				if end > len(shuffled) {
					end = len(shuffled)
				}
				s.Hand = cloneStrings(shuffled[cursor:end])
				cursor = end
				s.HandCount = len(s.Hand)
			} else {
				s.Hand = make([]string, 0)
				s.HandCount = 0
			}
		}
	}

	if firstSeat >= 0 && firstSeat < len(st.Seats) && st.Seats[firstSeat].Alive {
		st.TurnSeat = firstSeat
	} else {
		st.TurnSeat = survivors[rand.Intn(len(survivors))]
	}
	markPhaseSchedule(st, nowMs, RoundIntroMs+TurnTimeoutMs, RoundIntroMs+randomAiThinkDelay())
}

func isCardTruthful(card, target string) bool {
	return card == target || card == "JOKER"
}

func ApplyPlayCards(st *TableState, seatIdx int, cardIndices []int, nowMs int64) error {
	if st.GameMode == "dice" {
		return errors.New("use dice actions in dice mode")
	}
	if st.Phase != "playing" || st.TurnSeat != seatIdx {
		return errors.New("not your turn")
	}
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !st.Seats[seatIdx].Alive {
		return errors.New("seat not alive")
	}
	seat := &st.Seats[seatIdx]

	maxAllowed := MaxPlayCards
	if st.GameMode == "chaos" {
		maxAllowed = 1
	}

	seen := make(map[int]bool, len(cardIndices))
	unique := make([]int, 0, len(cardIndices))
	for _, idx := range cardIndices {
		if idx >= 0 && idx < len(seat.Hand) && !seen[idx] {
			seen[idx] = true
			unique = append(unique, idx)
		}
	}
	if len(unique) < 1 || len(unique) > maxAllowed {
		if maxAllowed == 1 {
			return errors.New("chaos mode allows 1 card per turn")
		}
		return errors.New("select 1 to 3 cards")
	}

	for _, idx := range unique {
		if seat.Hand[idx] == "DEVIL" && len(unique) > 1 {
			return errors.New("Devil Boss card must be played alone")
		}
	}

	sort.Sort(sort.Reverse(sort.IntSlice(unique)))
	played := make([]string, 0, len(unique))
	for _, idx := range unique {
		c := seat.Hand[idx]
		played = append(played, c)
		seat.Hand = append(seat.Hand[:idx], seat.Hand[idx+1:]...)
	}
	seat.HandCount = len(seat.Hand)
	st.Pile = append(st.Pile, played...)
	st.LastPlay = &LastPlayCards{
		Seat:  seatIdx,
		Cards: played,
	}

	otherWithCards := 0
	for i := range st.Seats {
		if i != seatIdx && st.Seats[i].Alive && len(st.Seats[i].Hand) > 0 {
			otherWithCards++
		}
	}
	if otherWithCards == 0 {
		nextAlive := nextAliveSeat(st, seatIdx)
		return ApplyCallLiar(st, nextAlive, nowMs, true)
	}

	st.TurnSeat = nextActiveSeat(st, seatIdx)
	markPhaseSchedule(st, nowMs, TurnTimeoutMs, randomAiThinkDelay())
	return nil
}

func containsCard(cards []string, target string) bool {
	for _, c := range cards {
		if c == target {
			return true
		}
	}
	return false
}

func ApplyCallLiar(st *TableState, accuserSeat int, nowMs int64, forced bool) error {
	if st.GameMode == "dice" {
		return errors.New("use dice_call in dice mode")
	}
	if st.Phase != "playing" {
		return errors.New("invalid phase")
	}
	if !forced && st.TurnSeat != accuserSeat {
		return errors.New("not your turn")
	}
	if st.LastPlay == nil {
		return errors.New("no previous play to challenge")
	}
	if st.LastPlay.Seat == accuserSeat {
		return errors.New("cannot challenge your own play")
	}

	targetSeat := st.LastPlay.Seat
	played := cloneStrings(st.LastPlay.Cards)

	var specialTrigger string
	punishedSeats := make([]int, 0, len(st.Seats))
	var chooserSeat *int
	wasLie := false
	n := len(st.Seats)

	if containsCard(played, "DEVIL") {
		specialTrigger = "DEVIL"
		wasLie = false
		for step := 0; step < n; step++ {
			idx := (accuserSeat + step) % n
			if idx != targetSeat && st.Seats[idx].Alive {
				punishedSeats = append(punishedSeats, idx)
			}
		}
	} else if containsCard(played, "CHAOS") {
		specialTrigger = "CHAOS"
		wasLie = false
		for step := 0; step < n; step++ {
			idx := (accuserSeat + step) % n
			if st.Seats[idx].Alive {
				punishedSeats = append(punishedSeats, idx)
			}
		}
	} else if containsCard(played, "MASTER") {
		specialTrigger = "MASTER"
		wasLie = false
		chooserSeat = intPtr(targetSeat)
	} else {
		for _, c := range played {
			if !isCardTruthful(c, st.TargetCard) {
				wasLie = true
				break
			}
		}
		if wasLie {
			st.Seats[targetSeat].CaughtLies++
			if st.GameMode == "chaos" {
				chooserSeat = intPtr(accuserSeat)
			} else {
				punishedSeats = append(punishedSeats, targetSeat)
			}
		} else {
			st.Seats[targetSeat].HonestPlays++
			punishedSeats = append(punishedSeats, accuserSeat)
		}
	}

	st.Reveal = &types.RevealInfo{
		AccuserSeat:    accuserSeat,
		TargetSeat:     targetSeat,
		Cards:          played,
		WasLie:         wasLie,
		SpecialTrigger: specialTrigger,
		PunishedSeats:  cloneInts(punishedSeats),
	}
	st.ChooserSeat = chooserSeat
	st.PunishQueue = cloneInts(punishedSeats)
	if len(punishedSeats) > 0 {
		st.PunishedSeat = intPtr(punishedSeats[0])
	} else {
		st.PunishedSeat = nil
	}
	st.Phase = "reveal"
	markPhaseSchedule(st, nowMs, RevealDelayMs, 0)
	return nil
}

func advanceAfterReveal(st *TableState, nowMs int64) {
	if st.Phase != "reveal" {
		return
	}
	if st.ChooserSeat != nil && len(st.PunishQueue) == 0 {
		st.Phase = "choose_target"
		markPhaseSchedule(st, nowMs, ChooseTargetWindowMs, AiChooseDelayMs)
		return
	}
	if len(st.PunishQueue) == 0 {
		StartNewRound(st, nowMs)
		return
	}
	next := st.PunishQueue[0]
	st.PunishQueue = st.PunishQueue[1:]
	st.PunishedSeat = intPtr(next)
	st.Phase = "phone_check"
	markPhaseSchedule(st, nowMs, PhoneCheckTimeoutMs, AiPhoneDelayMs)
}

func ApplyPickTarget(st *TableState, chooserSeat int, targetSeat int, nowMs int64) error {
	if st.Phase != "choose_target" || st.ChooserSeat == nil || *st.ChooserSeat != chooserSeat {
		return errors.New("not choosing target")
	}
	if targetSeat < 0 || targetSeat >= len(st.Seats) || !st.Seats[targetSeat].Alive || targetSeat == chooserSeat {
		return errors.New("pick an alive coworker")
	}
	st.ChooserSeat = nil
	st.PunishedSeat = intPtr(targetSeat)
	st.Phase = "phone_check"
	markPhaseSchedule(st, nowMs, PhoneCheckTimeoutMs, AiPhoneDelayMs)
	return nil
}

func remainingAppsForSeat(seat *SeatState) []string {
	checked := make(map[string]bool, len(seat.CheckedApps))
	for _, a := range seat.CheckedApps {
		checked[a] = true
	}
	out := make([]string, 0, len(catalog.WorkApps))
	for _, a := range catalog.WorkApps {
		if !checked[a] {
			out = append(out, a)
		}
	}
	return out
}

func ApplyPhoneCheck(st *TableState, seatIdx int, app string, nowMs int64) error {
	if st.Phase != "phone_check" || st.PunishedSeat == nil || *st.PunishedSeat != seatIdx {
		return errors.New("not your phone check")
	}
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !st.Seats[seatIdx].Alive {
		return errors.New("seat not alive")
	}
	canonApp, ok := catalog.NormalizeWorkApp(app)
	if !ok {
		return errors.New("invalid work app")
	}
	seat := &st.Seats[seatIdx]
	for _, already := range seat.CheckedApps {
		if already == canonApp {
			return errors.New("app already checked")
		}
	}

	seat.CheckedApps = append(seat.CheckedApps, canonApp)
	hitBomb := canonApp == seat.BombApp
	delay := int64(PhoneSafeDelayMs)
	if hitBomb {
		seat.Alive = false
		seat.OvertimeApp = strPtr(canonApp)
		seat.Hand = make([]string, 0)
		seat.HandCount = 0
		delay = PhoneBombDelayMs
	}

	st.PhoneResult = &types.PhoneResultInfo{
		Seat:    seatIdx,
		App:     canonApp,
		HitBomb: hitBomb,
	}
	st.Phase = "phone_result"
	markPhaseSchedule(st, nowMs, delay, 0)
	return nil
}

func advanceAfterPhoneResult(st *TableState, nowMs int64) {
	if st.Phase != "phone_result" {
		return
	}
	for len(st.PunishQueue) > 0 {
		nextVictim := st.PunishQueue[0]
		st.PunishQueue = st.PunishQueue[1:]
		if nextVictim >= 0 && nextVictim < len(st.Seats) && st.Seats[nextVictim].Alive {
			st.PunishedSeat = intPtr(nextVictim)
			st.PhoneResult = nil
			st.Phase = "phone_check"
			markPhaseSchedule(st, nowMs, PhoneCheckTimeoutMs, AiPhoneDelayMs)
			return
		}
	}

	survivors := AliveSeatIndices(st)
	if len(survivors) <= 1 {
		var winner *int
		if len(survivors) == 1 {
			winner = intPtr(survivors[0])
		} else if len(st.Seats) > 0 {
			fallback := 0
			if st.Reveal != nil {
				fallback = st.Reveal.TargetSeat
			} else if st.PunishedSeat != nil {
				fallback = *st.PunishedSeat
			}
			if fallback < 0 || fallback >= len(st.Seats) {
				fallback = 0
			}
			st.Seats[fallback].Alive = true
			st.Seats[fallback].OvertimeApp = nil
			winner = intPtr(fallback)
		}
		st.Phase = "ended"
		st.WinnerSeat = winner
		st.DeadlineMs = 0
		return
	}

	punished := 0
	if st.PunishedSeat != nil {
		punished = *st.PunishedSeat
	}
	starter := punished
	if starter < 0 || starter >= len(st.Seats) || !st.Seats[starter].Alive {
		starter = nextAliveSeat(st, punished)
	}
	startNewRoundWithStarter(st, nowMs, starter)
}

// ---------------- Liar's Dice ----------------

func IsBidHigher(nextQ, nextF int, cur *types.DiceBid) bool {
	if nextQ < 1 || nextF < 1 || nextF > 6 {
		return false
	}
	if cur == nil {
		return true
	}
	if nextQ > cur.Quantity {
		return true
	}
	if nextQ == cur.Quantity && nextF > cur.Face {
		return true
	}
	return false
}

func ApplyDiceBid(st *TableState, seatIdx int, quantity int, face int, nowMs int64) error {
	if st.GameMode != "dice" || st.Phase != "playing" || st.TurnSeat != seatIdx {
		return errors.New("not your turn")
	}
	if seatIdx < 0 || seatIdx >= len(st.Seats) || !st.Seats[seatIdx].Alive {
		return errors.New("seat not alive")
	}
	totalDice := len(AliveSeatIndices(st)) * DiceCount
	if quantity > totalDice || !IsBidHigher(quantity, face, st.CurrentBid) {
		return errors.New("bid must be higher than current bid")
	}
	st.CurrentBid = &types.DiceBid{
		Seat:     seatIdx,
		Quantity: quantity,
		Face:     face,
	}
	st.TurnSeat = nextActiveSeat(st, seatIdx)
	markPhaseSchedule(st, nowMs, TurnTimeoutMs, randomAiThinkDelay())
	return nil
}

func ApplyDiceCall(st *TableState, callerSeat int, callType string, nowMs int64) error {
	if st.GameMode != "dice" || st.Phase != "playing" || st.TurnSeat != callerSeat {
		return errors.New("not your turn")
	}
	if callerSeat < 0 || callerSeat >= len(st.Seats) || !st.Seats[callerSeat].Alive {
		return errors.New("seat not alive")
	}
	if st.CurrentBid == nil {
		return errors.New("no bid to challenge")
	}

	normalizedType := "liar"
	if callType == "spot_on" {
		normalizedType = "spot_on"
	}

	bid := *st.CurrentBid
	allDice := make(map[int][]int)
	actualCount := 0
	survivors := AliveSeatIndices(st)
	for _, idx := range survivors {
		s := &st.Seats[idx]
		allDice[s.Seat] = cloneInts(s.Dice)
		for _, d := range s.Dice {
			if d == bid.Face || (bid.Face != 1 && d == 1) {
				actualCount++
			}
		}
	}

	punishedSeats := make([]int, 0, len(survivors))
	if normalizedType == "spot_on" {
		if actualCount == bid.Quantity {
			for _, idx := range survivors {
				if idx != callerSeat {
					punishedSeats = append(punishedSeats, idx)
				}
			}
		} else {
			punishedSeats = append(punishedSeats, callerSeat)
		}
	} else {
		if actualCount >= bid.Quantity {
			punishedSeats = append(punishedSeats, callerSeat)
		} else {
			punishedSeats = append(punishedSeats, bid.Seat)
		}
	}

	for _, pIdx := range punishedSeats {
		if pIdx < 0 || pIdx >= len(st.Seats) || !st.Seats[pIdx].Alive {
			continue
		}
		ps := &st.Seats[pIdx]
		ps.EnergyDrinks++
		if ps.EnergyDrinks >= DiceMaxDrinks {
			ps.Alive = false
			ps.OvertimeApp = strPtr("slack")
		}
	}

	st.DiceReveal = &types.DiceRevealInfo{
		CallerSeat:    callerSeat,
		BidderSeat:    bid.Seat,
		CallType:      normalizedType,
		Bid:           bid,
		ActualCount:   actualCount,
		AllDice:       allDice,
		PunishedSeats: punishedSeats,
	}
	st.Phase = "dice_reveal"
	markPhaseSchedule(st, nowMs, DiceRevealDelayMs, 0)
	return nil
}

func advanceAfterDiceReveal(st *TableState, nowMs int64) {
	if st.Phase != "dice_reveal" {
		return
	}
	survivors := AliveSeatIndices(st)
	if len(survivors) <= 1 {
		st.Phase = "ended"
		if len(survivors) == 1 {
			st.WinnerSeat = intPtr(survivors[0])
		} else {
			st.WinnerSeat = nil
		}
		st.DeadlineMs = 0
		return
	}

	starter := survivors[0]
	if st.DiceReveal != nil {
		for _, pIdx := range st.DiceReveal.PunishedSeats {
			if pIdx >= 0 && pIdx < len(st.Seats) && st.Seats[pIdx].Alive {
				starter = pIdx
				break
			}
		}
	}
	startNewRoundWithStarter(st, nowMs, starter)
}

// ---------------- Combinatorial Probability Helpers for AI ----------------

func binomPmf(n, k int, p float64) float64 {
	if k < 0 || k > n {
		return 0
	}
	if n == 0 {
		if k == 0 {
			return 1
		}
		return 0
	}
	coeff := 1.0
	kk := k
	if n-k < kk {
		kk = n - k
	}
	for i := 1; i <= kk; i++ {
		coeff = (coeff * float64(n-kk+i)) / float64(i)
	}
	return coeff * math.Pow(p, float64(k)) * math.Pow(1-p, float64(n-k))
}

func binomProbGe(n, k int, p float64) float64 {
	if k <= 0 {
		return 1
	}
	if k > n {
		return 0
	}
	sum := 0.0
	for i := k; i <= n; i++ {
		sum += binomPmf(n, i, p)
	}
	if sum > 1 {
		return 1
	}
	return sum
}

func hypergeomAllTruth(unknownTotal, remTruth, k int) float64 {
	if k <= 0 {
		return 1
	}
	if k > remTruth || k > unknownTotal || unknownTotal <= 0 {
		return 0
	}
	prob := 1.0
	for i := 0; i < k; i++ {
		prob *= float64(remTruth-i) / float64(unknownTotal-i)
	}
	return prob
}

func countMatchingDice(dice []int, face int, includeWildOnes bool) int {
	c := 0
	for _, d := range dice {
		if d == face || (includeWildOnes && face != 1 && d == 1) {
			c++
		}
	}
	return c
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

// ---------------- 4-Difficulty Calibrated AI ----------------

type aiMove struct {
	action      string // "call_liar" | "play_cards" | "dice_bid" | "dice_call"
	cardIndices []int
	quantity    int
	face        int
	callType    string
}

func decideDiceAiTurn(st *TableState, seat *SeatState, diff int) aiMove {
	survivors := AliveSeatIndices(st)
	aliveN := len(survivors)
	totalDice := aliveN * DiceCount
	unknownDice := maxInt(0, (aliveN-1)*DiceCount)
	cur := st.CurrentBid

	var counts [7]int
	for _, d := range seat.Dice {
		if d >= 1 && d <= 6 {
			counts[d]++
		}
	}
	bestWildFace := 2
	for f := 2; f <= 6; f++ {
		if counts[f] >= counts[bestWildFace] {
			bestWildFace = f
		}
	}

	// Difficulty 0: Clueless Intern
	if diff == 0 {
		if cur == nil {
			randFace := 1 + rand.Intn(6)
			randQ := minInt(totalDice, 1+rand.Intn(maxInt(1, minInt(4, totalDice))))
			return aiMove{action: "dice_bid", quantity: randQ, face: randFace}
		}
		if cur.Quantity >= totalDice {
			return aiMove{action: "dice_call", callType: "liar"}
		}
		if rand.Float64() < 0.14 {
			return aiMove{action: "dice_call", callType: "spot_on"}
		}
		useWild := rand.Float64() < 0.3
		naiveMy := countMatchingDice(seat.Dice, cur.Face, useWild)
		naiveExp := float64(naiveMy) + float64(unknownDice)*0.22
		if rand.Float64() < 0.28 || (float64(cur.Quantity) > naiveExp+2.2 && rand.Float64() < 0.55) {
			return aiMove{action: "dice_call", callType: "liar"}
		}
		if cur.Face < 6 && rand.Float64() < 0.5 {
			return aiMove{action: "dice_bid", quantity: cur.Quantity, face: cur.Face + 1}
		}
		nextF := 1 + rand.Intn(6)
		return aiMove{action: "dice_bid", quantity: minInt(totalDice, cur.Quantity+1), face: nextF}
	}

	// Difficulty 1: Office Regular
	if diff == 1 {
		if cur == nil {
			pickedFace := bestWildFace
			if rand.Float64() >= 0.78 {
				pickedFace = 2 + rand.Intn(5)
			}
			myCount := counts[pickedFace] + counts[1]
			bump := 0
			if rand.Float64() < 0.35 {
				bump = 1
			}
			startQ := maxInt(1, minInt(totalDice, myCount+bump))
			return aiMove{action: "dice_bid", quantity: startQ, face: pickedFace}
		}
		if cur.Quantity >= totalDice {
			return aiMove{action: "dice_call", callType: "liar"}
		}
		myMatches := countMatchingDice(seat.Dice, cur.Face, true)
		p := 1.0 / 3.0
		if cur.Face == 1 {
			p = 1.0 / 6.0
		}
		expected := float64(myMatches) + float64(unknownDice)*p
		overbid := float64(cur.Quantity) - expected
		if math.Abs(overbid) < 0.25 && rand.Float64() < 0.05 {
			return aiMove{action: "dice_call", callType: "spot_on"}
		}
		callProb := 0.035
		if overbid > 1.5 {
			callProb = 0.82
		} else if overbid > 0.65 {
			callProb = 0.45
		} else if overbid > 0 {
			callProb = 0.14
		}
		if rand.Float64() < callProb {
			return aiMove{action: "dice_call", callType: "liar"}
		}
		nextFace := 2
		nextQ := minInt(totalDice, cur.Quantity+1)
		if cur.Face < 6 {
			nextFace = cur.Face + 1
			nextQ = cur.Quantity
		} else if rand.Float64() < 0.25 {
			nextFace = 1
		}
		return aiMove{action: "dice_bid", quantity: nextQ, face: nextFace}
	}

	// Difficulty 2: Senior Lead
	if diff == 2 {
		myBest := counts[bestWildFace] + counts[1]
		if cur == nil {
			q2 := maxInt(1, minInt(totalDice, int(math.Floor(float64(myBest)+float64(unknownDice)*0.16))))
			return aiMove{action: "dice_bid", quantity: q2, face: bestWildFace}
		}
		if cur.Quantity >= totalDice {
			return aiMove{action: "dice_call", callType: "liar"}
		}
		myMatches := countMatchingDice(seat.Dice, cur.Face, true)
		p := 1.0 / 3.0
		if cur.Face == 1 {
			p = 1.0 / 6.0
		}
		expected := float64(myMatches) + float64(unknownDice)*p
		overbid := float64(cur.Quantity) - expected

		if aliveN >= 3 && seat.EnergyDrinks == 0 && math.Abs(overbid) < 0.18 && overbid >= 0 && rand.Float64() < 0.1 {
			return aiMove{action: "dice_call", callType: "spot_on"}
		}

		raiseQ := minInt(totalDice, cur.Quantity+1)
		raiseF := bestWildFace
		bestMargin := (float64(counts[bestWildFace]+counts[1]) + float64(unknownDice)/3.0) - float64(raiseQ)
		if rand.Float64() < 0.62 {
			for f := cur.Face + 1; f <= 6; f++ {
				margin := (float64(counts[f]+counts[1]) + float64(unknownDice)/3.0) - float64(cur.Quantity)
				if margin > bestMargin {
					bestMargin = margin
					raiseQ = cur.Quantity
					raiseF = f
				}
			}
		} else if cur.Face < 6 {
			raiseQ = cur.Quantity
			raiseF = cur.Face + 1
		}

		callProb := 0.012
		if overbid > 1.25 {
			callProb = 0.88
		} else if overbid > 0.55 {
			callProb = 0.52
		} else if overbid > 0.1 {
			callProb = 0.14
		}
		if rand.Float64() < callProb {
			return aiMove{action: "dice_call", callType: "liar"}
		}
		return aiMove{action: "dice_bid", quantity: raiseQ, face: raiseF}
	}

	// Difficulty 3: Ruthless Director
	if cur == nil {
		myBest := counts[bestWildFace] + counts[1]
		optimalQ := maxInt(1, myBest)
		for q := maxInt(1, myBest); q <= totalDice; q++ {
			pTrue := binomProbGe(unknownDice, q-myBest, 1.0/3.0)
			if pTrue >= 0.86 {
				optimalQ = q
			} else {
				break
			}
		}
		return aiMove{action: "dice_bid", quantity: optimalQ, face: bestWildFace}
	}

	pCur := 1.0 / 3.0
	if cur.Face == 1 {
		pCur = 1.0 / 6.0
	}
	myCurMatches := countMatchingDice(seat.Dice, cur.Face, true)
	pCurTrue := binomProbGe(unknownDice, cur.Quantity-myCurMatches, pCur)
	pCurExact := binomPmf(unknownDice, cur.Quantity-myCurMatches, pCur)
	winLiarProb := 1.0 - pCurTrue

	if cur.Quantity >= totalDice {
		if pCurExact > winLiarProb && pCurExact >= 0.45 {
			return aiMove{action: "dice_call", callType: "spot_on"}
		}
		return aiMove{action: "dice_call", callType: "liar"}
	}

	bestQ := cur.Quantity + 1
	bestF := 2
	if cur.Face < 6 {
		bestQ = cur.Quantity
		bestF = cur.Face + 1
	}
	bestRaiseProb := -1.0

	maxSearchQ := minInt(totalDice, cur.Quantity+2)
	for q := cur.Quantity; q <= maxSearchQ; q++ {
		for f := 1; f <= 6; f++ {
			if !IsBidHigher(q, f, cur) {
				continue
			}
			myM := countMatchingDice(seat.Dice, f, true)
			pf := 1.0 / 3.0
			if f == 1 {
				pf = 1.0 / 6.0
			}
			pTrue := binomProbGe(unknownDice, q-myM, pf)
			if pTrue >= 0.86 && bestRaiseProb >= 0.86 {
				if q > bestQ || (q == bestQ && pTrue >= bestRaiseProb) {
					bestRaiseProb = pTrue
					bestQ = q
					bestF = f
				}
			} else if pTrue > bestRaiseProb+1e-6 {
				bestRaiseProb = pTrue
				bestQ = q
				bestF = f
			}
		}
	}

	estChallengeProb := 0.76
	if bestRaiseProb >= 0.65 {
		estChallengeProb = 0.18
	} else if bestRaiseProb >= 0.38 {
		estChallengeProb = 0.50
	}
	effectiveRaiseSurvival := 1.0 - estChallengeProb*(1.0-bestRaiseProb)

	mult := 0.04
	if seat.EnergyDrinks == 0 {
		mult = 0.22
	}
	spotOnScore := pCurExact * (1.0 + float64(aliveN-1)*mult)
	if spotOnScore > math.Max(winLiarProb, effectiveRaiseSurvival) && pCurExact >= 0.4 {
		return aiMove{action: "dice_call", callType: "spot_on"}
	}

	killBonus := 0.0
	if cur.Seat >= 0 && cur.Seat < len(st.Seats) && st.Seats[cur.Seat].EnergyDrinks >= DiceMaxDrinks-1 {
		killBonus = 0.03
	}
	if winLiarProb+killBonus >= effectiveRaiseSurvival {
		return aiMove{action: "dice_call", callType: "liar"}
	}
	return aiMove{action: "dice_bid", quantity: bestQ, face: bestF}
}

func decideAiTurn(st *TableState, seatIdx int) aiMove {
	seat := &st.Seats[seatIdx]
	diff := catalog.ParseAiDifficulty(seat.Difficulty, st.AiDifficulty)

	if st.GameMode == "dice" {
		return decideDiceAiTurn(st, seat, diff)
	}

	target := st.TargetCard
	maxN := MaxPlayCards
	if st.GameMode == "chaos" {
		maxN = 1
	}

	truthIdx := make([]int, 0, len(seat.Hand))
	lieIdx := make([]int, 0, len(seat.Hand))
	devilIdx := -1
	masterIdx := -1
	chaosIdx := -1

	for i, c := range seat.Hand {
		switch {
		case c == "DEVIL":
			devilIdx = i
		case c == "MASTER":
			masterIdx = i
		case c == "CHAOS":
			chaosIdx = i
		case isCardTruthful(c, target):
			truthIdx = append(truthIdx, i)
		default:
			lieIdx = append(lieIdx, i)
		}
	}

	survivors := AliveSeatIndices(st)
	aliveN := len(survivors)
	otherAliveWithCards := 0
	for _, sIdx := range survivors {
		if sIdx != seatIdx && len(st.Seats[sIdx].Hand) > 0 {
			otherAliveWithCards++
		}
	}

	// Difficulty 0: Clueless Intern
	if diff == 0 {
		if st.LastPlay != nil {
			opponentEmptied := len(st.Seats[st.LastPlay.Seat].Hand) == 0
			playedCount := len(st.LastPlay.Cards)
			basePanic := 0.34
			if st.GameMode == "chaos" {
				basePanic = 0.48
			} else if st.GameMode == "devil" {
				basePanic = 0.40
			}
			naiveCallProb := basePanic
			if opponentEmptied || playedCount >= 3 {
				naiveCallProb = 0.42
			}
			if rand.Float64() < naiveCallProb {
				return aiMove{action: "call_liar"}
			}
		}
		if st.GameMode == "chaos" {
			if len(lieIdx) > 0 && rand.Float64() < 0.72 {
				return aiMove{action: "play_cards", cardIndices: []int{lieIdx[0]}}
			}
			if len(truthIdx) > 0 {
				return aiMove{action: "play_cards", cardIndices: []int{truthIdx[0]}}
			}
			return aiMove{action: "play_cards", cardIndices: []int{0}}
		}
		if devilIdx >= 0 && (len(seat.Hand) == 1 || rand.Float64() < 0.12) {
			return aiMove{action: "play_cards", cardIndices: []int{devilIdx}}
		}
		nonDevil := make([]int, 0, len(seat.Hand))
		for i := range seat.Hand {
			if i != devilIdx {
				nonDevil = append(nonDevil, i)
			}
		}
		if len(nonDevil) > 0 && rand.Float64() < 0.6 {
			shuffled := shuffleInts(nonDevil)
			want := 1
			if rand.Float64() < 0.55 {
				want = 2
			}
			cnt := minInt(maxN, minInt(len(shuffled), want))
			return aiMove{action: "play_cards", cardIndices: shuffled[:cnt]}
		}
		if len(truthIdx) > 0 {
			want := 1
			if len(truthIdx) >= 2 && rand.Float64() < 0.7 {
				want = 2
			}
			dump := minInt(maxN, minInt(len(truthIdx), want))
			return aiMove{action: "play_cards", cardIndices: truthIdx[:dump]}
		}
		if len(lieIdx) > 0 {
			want := 1
			if len(lieIdx) >= 2 && rand.Float64() < 0.6 {
				want = 2
			}
			lieCnt := minInt(maxN, minInt(len(lieIdx), want))
			return aiMove{action: "play_cards", cardIndices: lieIdx[:lieCnt]}
		}
		return aiMove{action: "play_cards", cardIndices: []int{0}}
	}

	// Difficulty 1: Office Regular
	if diff == 1 {
		if st.LastPlay != nil {
			prevSeat := &st.Seats[st.LastPlay.Seat]
			playedCount := len(st.LastPlay.Cards)
			opponentEmptied := len(prevSeat.Hand) == 0
			liarProb := 0.14 + float64(playedCount-1)*0.16 + float64(len(truthIdx))*0.055
			if st.GameMode == "devil" && playedCount == 1 {
				liarProb += 0.08
			}
			if opponentEmptied {
				liarProb += 0.34
			}
			liarProb = math.Max(0.09, math.Min(0.86, liarProb))
			if rand.Float64() < liarProb {
				return aiMove{action: "call_liar"}
			}
		}
		if devilIdx >= 0 && (len(seat.Hand) == 1 || (len(st.Pile) <= 2 && rand.Float64() < 0.82) || rand.Float64() < 0.25) {
			return aiMove{action: "play_cards", cardIndices: []int{devilIdx}}
		}
		if masterIdx >= 0 && rand.Float64() < 0.38 {
			return aiMove{action: "play_cards", cardIndices: []int{masterIdx}}
		}
		if chaosIdx >= 0 && rand.Float64() < 0.30 {
			return aiMove{action: "play_cards", cardIndices: []int{chaosIdx}}
		}
		if len(truthIdx) > 0 {
			want := 1
			if len(truthIdx) >= 2 && rand.Float64() < 0.35 {
				want = 2
			}
			cnt := minInt(maxN, minInt(len(truthIdx), want))
			return aiMove{action: "play_cards", cardIndices: truthIdx[:cnt]}
		}
		if len(lieIdx) > 0 {
			want := 1
			if maxN > 1 && len(lieIdx) >= 2 && rand.Float64() < 0.24 {
				want = 2
			}
			lieCnt := minInt(maxN, minInt(len(lieIdx), want))
			return aiMove{action: "play_cards", cardIndices: lieIdx[:lieCnt]}
		}
		return aiMove{action: "play_cards", cardIndices: []int{0}}
	}

	// Combinatorial state for Difficulty 2 & 3
	deckTotal := 20
	totalTruthInDeck := 8
	if st.GameMode == "chaos" {
		deckTotal = 12
		totalTruthInDeck = 5
	} else if st.GameMode == "devil" {
		totalTruthInDeck = 7
	}
	unknownCards := maxInt(1, deckTotal-len(seat.Hand))
	remTruth := maxInt(0, totalTruthInDeck-len(truthIdx))
	hasSafeCard := len(truthIdx) > 0 || devilIdx >= 0 || masterIdx >= 0
	myRemainingApps := maxInt(1, len(catalog.WorkApps)-len(seat.CheckedApps))
	myDeathRisk := 1.0 / float64(myRemainingApps)

	// Difficulty 2: Senior Lead (calibrated ~1.7x Regular, leaving clear headroom for Director)
	if diff == 2 {
		if st.LastPlay != nil {
			prevSeat := &st.Seats[st.LastPlay.Seat]
			playedCount := len(st.LastPlay.Cards)
			opponentEmptied := len(prevSeat.Hand) == 0

			endgameRate := 0.14
			if st.GameMode == "devil" {
				endgameRate = 0.40
			}
			spotsEndgame := otherAliveWithCards == 0 && rand.Float64() < endgameRate
			if spotsEndgame && !hasSafeCard && chaosIdx < 0 {
				return aiMove{action: "call_liar"}
			}
			if !(spotsEndgame && hasSafeCard) {
				pAllTruth := hypergeomAllTruth(unknownCards, remTruth, playedCount)
				prevHandBefore := len(prevSeat.Hand) + playedCount
				selectionBoost := 1.0 + 0.1*float64(prevHandBefore-playedCount)
				if playedCount == 1 {
					selectionBoost = 1.0 + 0.28*float64(minInt(4, prevHandBefore-1))
				}
				estTruth := math.Min(0.95, pAllTruth*selectionBoost)
				pLie := 1.0 - estTruth
				if opponentEmptied && playedCount >= 2 {
					pLie = math.Min(0.95, pLie+0.16)
				}
				pLie += float64(prevSeat.CaughtLies)*0.045 - float64(prevSeat.HonestPlays)*0.02

				if st.GameMode == "devil" && playedCount == 1 && devilIdx < 0 {
					if hasSafeCard {
						pLie *= 0.32
					} else {
						pLie *= 0.52
					}
				}
				if st.GameMode == "chaos" && (masterIdx < 0 || chaosIdx < 0) {
					if hasSafeCard {
						pLie *= 0.75
					} else {
						pLie *= 0.85
					}
				}

				thresh := 0.53
				if hasSafeCard && aliveN >= 3 {
					thresh = 0.60
				}
				if pLie+(rand.Float64()-0.5)*0.30 >= thresh {
					return aiMove{action: "call_liar"}
				}
			}
		}

		if devilIdx >= 0 {
			if len(seat.Hand) == 2 && len(truthIdx) == 1 && rand.Float64() < 0.75 {
				return aiMove{action: "play_cards", cardIndices: []int{truthIdx[0]}}
			}
			if len(truthIdx) == 0 || len(seat.Hand) == 1 || (len(st.Pile) >= 3 && rand.Float64() < 0.7) {
				return aiMove{action: "play_cards", cardIndices: []int{devilIdx}}
			}
		}
		if masterIdx >= 0 && (len(truthIdx) == 0 || len(seat.Hand) == 1 || rand.Float64() < 0.58) {
			return aiMove{action: "play_cards", cardIndices: []int{masterIdx}}
		}
		if len(truthIdx) > 0 {
			want := 1
			if len(truthIdx) >= 2 && rand.Float64() < 0.22 {
				want = 2
			}
			cnt := minInt(maxN, minInt(len(truthIdx), want))
			return aiMove{action: "play_cards", cardIndices: truthIdx[:cnt]}
		}
		if chaosIdx >= 0 {
			return aiMove{action: "play_cards", cardIndices: []int{chaosIdx}}
		}
		if len(lieIdx) > 0 {
			want := 1
			if maxN > 1 && len(lieIdx) >= 2 && rand.Float64() < 0.12 {
				want = 2
			}
			lieCnt := minInt(maxN, minInt(len(lieIdx), want))
			return aiMove{action: "play_cards", cardIndices: lieIdx[:lieCnt]}
		}
		return aiMove{action: "play_cards", cardIndices: []int{0}}
	}

	// Difficulty 3: Ruthless Director
	if st.LastPlay != nil {
		prevSeat := &st.Seats[st.LastPlay.Seat]
		playedCount := len(st.LastPlay.Cards)
		opponentEmptied := len(prevSeat.Hand) == 0

		if otherAliveWithCards == 0 {
			if hasSafeCard {
				// Fall through to play guaranteed-win truth / DEVIL / MASTER
			} else if chaosIdx >= 0 {
				pT := hypergeomAllTruth(unknownCards, remTruth, playedCount)
				if pT < 0.32 && myDeathRisk > 0.34 {
					return aiMove{action: "call_liar"}
				}
			} else {
				return aiMove{action: "call_liar"}
			}
		} else {
			pAllTruth := hypergeomAllTruth(unknownCards, remTruth, playedCount)
			unseenDevil := 0
			if st.GameMode == "devil" && playedCount == 1 && devilIdx < 0 {
				unseenDevil = 1
			}
			unseenMaster := 0
			if st.GameMode == "chaos" && masterIdx < 0 {
				unseenMaster = 1
			}
			unseenChaos := 0
			if st.GameMode == "chaos" && chaosIdx < 0 {
				unseenChaos = 1
			}

			if pAllTruth == 0 && unseenDevil == 0 && unseenMaster == 0 && unseenChaos == 0 {
				return aiMove{action: "call_liar"}
			}

			prevHandBefore := len(prevSeat.Hand) + playedCount
			pHadEnoughTruth := 0.0
			if remTruth >= playedCount {
				if playedCount == 1 {
					nonTruthPool := maxInt(0, unknownCards-remTruth)
					pHadEnoughTruth = 1.0 - hypergeomAllTruth(unknownCards, nonTruthPool, minInt(prevHandBefore, unknownCards))
				} else {
					pHadEnoughTruth = math.Min(0.95, pAllTruth*(1.0+0.25*float64(prevHandBefore-playedCount)))
				}
			}

			honestMult := 0.92
			if playedCount >= 3 {
				honestMult = 0.62
			} else if playedCount == 2 {
				honestMult = 0.78
			}
			pHonestPlay := pHadEnoughTruth * honestMult
			if opponentEmptied && prevHandBefore >= 2 {
				pHonestPlay *= 0.76
			}

			repShift := float64(prevSeat.CaughtLies)*0.08 - float64(prevSeat.HonestPlays)*0.035
			pCatchableLie := math.Max(0, math.Min(1, 1.0-pHonestPlay+repShift))

			if unseenDevil > 0 {
				pDevilTrap := math.Min(0.35, (1.0/float64(unknownCards))*1.9)
				pCatchableLie -= pDevilTrap * (1.15 + myDeathRisk*0.6)
			}
			if unseenMaster > 0 || unseenChaos > 0 {
				trapCount := float64(unseenMaster) + float64(unseenChaos)*0.85
				pChaosTrap := math.Min(0.45, (trapCount/float64(unknownCards))*1.45)
				pCatchableLie -= pChaosTrap * (0.9 + myDeathRisk*0.4)
			}

			threshold := 0.56
			if hasSafeCard && aliveN >= 3 {
				threshold = 0.68 + myDeathRisk*0.16
			} else if !hasSafeCard && chaosIdx < 0 {
				threshold = 0.47 + myDeathRisk*0.08
			} else if aliveN == 2 {
				threshold = 0.52 + myDeathRisk*0.08
			}

			if pCatchableLie >= threshold {
				return aiMove{action: "call_liar"}
			}
		}
	}

	if devilIdx >= 0 {
		if otherAliveWithCards == 0 || len(seat.Hand) == 1 || len(truthIdx) == 0 {
			return aiMove{action: "play_cards", cardIndices: []int{devilIdx}}
		}
		if len(seat.Hand) == 2 && len(truthIdx) == 1 {
			return aiMove{action: "play_cards", cardIndices: []int{truthIdx[0]}}
		}
		if len(st.Pile) >= 2 || rand.Float64() < 0.72 {
			return aiMove{action: "play_cards", cardIndices: []int{devilIdx}}
		}
	}

	if masterIdx >= 0 {
		if otherAliveWithCards == 0 || len(seat.Hand) == 1 || len(truthIdx) == 0 {
			return aiMove{action: "play_cards", cardIndices: []int{masterIdx}}
		}
		if len(seat.Hand) == 2 && len(truthIdx) == 1 {
			return aiMove{action: "play_cards", cardIndices: []int{truthIdx[0]}}
		}
		return aiMove{action: "play_cards", cardIndices: []int{masterIdx}}
	}

	if chaosIdx >= 0 {
		maxOppChecked := 0
		for _, sIdx := range survivors {
			if sIdx != seatIdx && len(st.Seats[sIdx].CheckedApps) > maxOppChecked {
				maxOppChecked = len(st.Seats[sIdx].CheckedApps)
			}
		}
		if len(truthIdx) == 0 || (len(seat.CheckedApps) <= 1 && maxOppChecked >= 4) {
			return aiMove{action: "play_cards", cardIndices: []int{chaosIdx}}
		}
	}

	if len(truthIdx) > 0 {
		onlyTruthsLeft := len(lieIdx) == 0 && devilIdx < 0 && masterIdx < 0 && chaosIdx < 0
		if onlyTruthsLeft {
			exitCount := minInt(maxN, len(truthIdx))
			if len(truthIdx) == 4 && maxN == 3 {
				exitCount = 2
			}
			return aiMove{action: "play_cards", cardIndices: truthIdx[:exitCount]}
		}
		return aiMove{action: "play_cards", cardIndices: []int{truthIdx[0]}}
	}

	if len(lieIdx) > 0 {
		return aiMove{action: "play_cards", cardIndices: []int{lieIdx[0]}}
	}
	return aiMove{action: "play_cards", cardIndices: []int{0}}
}

func decideAiTarget(st *TableState, chooserSeat int) int {
	diff := st.AiDifficulty
	if chooserSeat >= 0 && chooserSeat < len(st.Seats) {
		diff = catalog.ParseAiDifficulty(st.Seats[chooserSeat].Difficulty, st.AiDifficulty)
	}
	cands := make([]int, 0, len(st.Seats))
	for i := range st.Seats {
		if i != chooserSeat && st.Seats[i].Alive {
			cands = append(cands, i)
		}
	}
	if len(cands) == 0 {
		return chooserSeat
	}

	if diff == 0 {
		return cands[rand.Intn(len(cands))]
	}
	if diff == 1 && rand.Float64() < 0.55 {
		return cands[rand.Intn(len(cands))]
	}
	if diff == 2 {
		shuffled := shuffleInts(cands)
		sort.SliceStable(shuffled, func(i, j int) bool {
			return len(st.Seats[shuffled[i]].CheckedApps) > len(st.Seats[shuffled[j]].CheckedApps)
		})
		return shuffled[0]
	}

	sort.SliceStable(cands, func(i, j int) bool {
		a := &st.Seats[cands[i]]
		b := &st.Seats[cands[j]]
		if len(b.CheckedApps) != len(a.CheckedApps) {
			return len(b.CheckedApps) > len(a.CheckedApps)
		}
		threatA := (a.HonestPlays-a.CaughtLies)*2 + len(a.Hand)
		threatB := (b.HonestPlays-b.CaughtLies)*2 + len(b.Hand)
		return threatB > threatA
	})
	return cands[0]
}

func decideAiPhoneApp(seat *SeatState) string {
	left := remainingAppsForSeat(seat)
	if len(left) == 0 {
		return catalog.WorkApps[0]
	}
	return left[rand.Intn(len(left))]
}

func executeAutoTurn(st *TableState, seatIdx int, nowMs int64) {
	mv := decideAiTurn(st, seatIdx)
	var err error
	switch mv.action {
	case "call_liar":
		err = ApplyCallLiar(st, seatIdx, nowMs, false)
	case "play_cards":
		err = ApplyPlayCards(st, seatIdx, mv.cardIndices, nowMs)
	case "dice_bid":
		err = ApplyDiceBid(st, seatIdx, mv.quantity, mv.face, nowMs)
	case "dice_call":
		err = ApplyDiceCall(st, seatIdx, mv.callType, nowMs)
	default:
		err = errors.New("unknown action")
	}

	if err != nil {
		if st.GameMode == "dice" {
			if st.CurrentBid != nil {
				_ = ApplyDiceCall(st, seatIdx, "liar", nowMs)
			} else {
				_ = ApplyDiceBid(st, seatIdx, 1, 2, nowMs)
			}
		} else {
			if seatIdx >= 0 && seatIdx < len(st.Seats) && len(st.Seats[seatIdx].Hand) > 0 {
				_ = ApplyPlayCards(st, seatIdx, []int{0}, nowMs)
			} else if st.LastPlay != nil {
				_ = ApplyCallLiar(st, seatIdx, nowMs, true)
			} else {
				StartNewRound(st, nowMs)
			}
		}
	}
}

func EffectiveActionDeadlineMs(st *TableState, actor *SeatState) int64 {
	if st == nil || st.DeadlineMs <= 0 {
		return 0
	}
	if actor == nil || actor.Bot {
		return st.DeadlineMs
	}
	if actor.Connected {
		return st.DeadlineMs + LatencyGraceMs
	}
	return disconnectedHumanDueMs(st, actor)
}

func disconnectedHumanDueMs(st *TableState, actor *SeatState) int64 {
	if st == nil {
		return 0
	}
	if actor != nil && actor.DisconnectedAtMs > 0 {
		graceDue := actor.DisconnectedAtMs + ReconnectGraceMs
		maxDue := st.DeadlineMs + LatencyGraceMs
		if st.DeadlineMs > 0 && maxDue < graceDue {
			return maxDue
		}
		return graceDue
	}
	if st.PhaseEnteredMs > 0 {
		initDue := st.PhaseEnteredMs + InitialConnectGraceMs
		if st.DeadlineMs > 0 && st.DeadlineMs < initDue {
			return st.DeadlineMs
		}
		return initDue
	}
	return st.DeadlineMs
}

func AdvancePhaseIfDue(st *TableState, nowMs int64) bool {
	if st == nil || st.Phase == "lobby" || st.Phase == "ended" {
		return false
	}

	switch st.Phase {
	case "reveal":
		if nowMs >= st.DeadlineMs {
			advanceAfterReveal(st, nowMs)
			return true
		}
	case "phone_result":
		if nowMs >= st.DeadlineMs {
			advanceAfterPhoneResult(st, nowMs)
			return true
		}
	case "dice_reveal":
		if nowMs >= st.DeadlineMs {
			advanceAfterDiceReveal(st, nowMs)
			return true
		}
	case "playing":
		if st.TurnSeat < 0 || st.TurnSeat >= len(st.Seats) || !st.Seats[st.TurnSeat].Alive {
			StartNewRound(st, nowMs)
			return true
		}
		active := &st.Seats[st.TurnSeat]
		if !active.Bot && active.Connected && st.DeadlineMs > 0 && nowMs >= EffectiveActionDeadlineMs(st, active) {
			executeAutoTurn(st, active.Seat, nowMs)
			return true
		}
	case "choose_target":
		if st.ChooserSeat == nil || *st.ChooserSeat < 0 || *st.ChooserSeat >= len(st.Seats) || !st.Seats[*st.ChooserSeat].Alive {
			StartNewRound(st, nowMs)
			return true
		}
		c := &st.Seats[*st.ChooserSeat]
		if !c.Bot && c.Connected && st.DeadlineMs > 0 && nowMs >= EffectiveActionDeadlineMs(st, c) {
			target := decideAiTarget(st, c.Seat)
			if err := ApplyPickTarget(st, c.Seat, target, nowMs); err != nil {
				StartNewRound(st, nowMs)
			}
			return true
		}
	case "phone_check":
		if st.PunishedSeat == nil || *st.PunishedSeat < 0 || *st.PunishedSeat >= len(st.Seats) || !st.Seats[*st.PunishedSeat].Alive {
			StartNewRound(st, nowMs)
			return true
		}
		p := &st.Seats[*st.PunishedSeat]
		if !p.Bot && p.Connected && st.DeadlineMs > 0 && nowMs >= EffectiveActionDeadlineMs(st, p) {
			app := decideAiPhoneApp(p)
			if err := ApplyPhoneCheck(st, p.Seat, app, nowMs); err != nil {
				StartNewRound(st, nowMs)
			}
			return true
		}
	}
	return false
}

func StepBotIfDue(st *TableState, nowMs int64) bool {
	if st == nil || st.Phase == "lobby" || st.Phase == "ended" {
		return false
	}

	botDueAt := st.PhaseEnteredMs + st.BotThinkDelayMs

	switch st.Phase {
	case "playing":
		if st.TurnSeat < 0 || st.TurnSeat >= len(st.Seats) || !st.Seats[st.TurnSeat].Alive {
			StartNewRound(st, nowMs)
			return true
		}
		active := &st.Seats[st.TurnSeat]
		isDue := false
		if active.Bot {
			isDue = nowMs >= botDueAt || (st.DeadlineMs > 0 && nowMs >= st.DeadlineMs)
		} else if !active.Connected {
			due := disconnectedHumanDueMs(st, active)
			isDue = due > 0 && nowMs >= due
		}
		if isDue {
			executeAutoTurn(st, active.Seat, nowMs)
			return true
		}
	case "choose_target":
		if st.ChooserSeat == nil {
			return false
		}
		idx := *st.ChooserSeat
		if idx < 0 || idx >= len(st.Seats) || !st.Seats[idx].Alive {
			StartNewRound(st, nowMs)
			return true
		}
		c := &st.Seats[idx]
		isDue := false
		if c.Bot {
			isDue = nowMs >= botDueAt || (st.DeadlineMs > 0 && nowMs >= st.DeadlineMs)
		} else if !c.Connected {
			due := disconnectedHumanDueMs(st, c)
			isDue = due > 0 && nowMs >= due
		}
		if isDue {
			target := decideAiTarget(st, c.Seat)
			if err := ApplyPickTarget(st, c.Seat, target, nowMs); err != nil {
				StartNewRound(st, nowMs)
			}
			return true
		}
	case "phone_check":
		if st.PunishedSeat == nil {
			return false
		}
		idx := *st.PunishedSeat
		if idx < 0 || idx >= len(st.Seats) || !st.Seats[idx].Alive {
			StartNewRound(st, nowMs)
			return true
		}
		p := &st.Seats[idx]
		isDue := false
		if p.Bot {
			isDue = nowMs >= botDueAt || (st.DeadlineMs > 0 && nowMs >= st.DeadlineMs)
		} else if !p.Connected {
			due := disconnectedHumanDueMs(st, p)
			isDue = due > 0 && nowMs >= due
		}
		if isDue {
			app := decideAiPhoneApp(p)
			if err := ApplyPhoneCheck(st, p.Seat, app, nowMs); err != nil {
				StartNewRound(st, nowMs)
			}
			return true
		}
	}
	return false
}

func NextWakeupMs(st *TableState, nowMs int64) int64 {
	if st == nil || st.Phase == "lobby" || st.Phase == "ended" {
		return 0
	}

	target := st.DeadlineMs
	if target <= 0 {
		target = nowMs + 1000
	}
	botDueAt := st.PhaseEnteredMs + st.BotThinkDelayMs
	if botDueAt <= 0 {
		botDueAt = nowMs + AiThinkMinMs
	}

	applyActorWakeup := func(a *SeatState) (int64, bool) {
		if !a.Alive {
			return nowMs, true
		}
		if a.Bot {
			if botDueAt < target {
				return botDueAt, false
			}
			return target, false
		}
		if a.Connected {
			eff := EffectiveActionDeadlineMs(st, a)
			if eff > 0 {
				return eff, false
			}
			return target, false
		}
		due := disconnectedHumanDueMs(st, a)
		if due > 0 {
			return due, false
		}
		return target, false
	}

	switch st.Phase {
	case "playing":
		if st.TurnSeat >= 0 && st.TurnSeat < len(st.Seats) {
			next, immediate := applyActorWakeup(&st.Seats[st.TurnSeat])
			if immediate {
				return next
			}
			target = next
		}
	case "choose_target":
		if st.ChooserSeat != nil && *st.ChooserSeat >= 0 && *st.ChooserSeat < len(st.Seats) {
			next, immediate := applyActorWakeup(&st.Seats[*st.ChooserSeat])
			if immediate {
				return next
			}
			target = next
		}
	case "phone_check":
		if st.PunishedSeat != nil && *st.PunishedSeat >= 0 && *st.PunishedSeat < len(st.Seats) {
			next, immediate := applyActorWakeup(&st.Seats[*st.PunishedSeat])
			if immediate {
				return next
			}
			target = next
		}
	}

	return target
}

func ToPublicState(st *TableState) types.PublicGameState {
	pubSeats := make([]types.PublicSeat, len(st.Seats))
	for i := range st.Seats {
		s := &st.Seats[i]
		var uid *string
		if s.UserID != nil {
			uid = strPtr(*s.UserID)
		}
		var ot *string
		if s.OvertimeApp != nil {
			ot = strPtr(*s.OvertimeApp)
		}
		pubSeats[i] = types.PublicSeat{
			Seat:         s.Seat,
			UserID:       uid,
			Name:         s.Name,
			Bot:          s.Bot,
			Difficulty:   s.Difficulty,
			CharID:       s.CharID,
			OutfitID:     s.OutfitID,
			Alive:        s.Alive,
			Connected:    s.Connected,
			HandCount:    len(s.Hand),
			CheckedApps:  cloneStrings(s.CheckedApps),
			OvertimeApp:  ot,
			EnergyDrinks: s.EnergyDrinks,
		}
	}

	var lastPlay *types.LastPlayInfo
	if st.LastPlay != nil {
		lastPlay = &types.LastPlayInfo{
			Seat:  st.LastPlay.Seat,
			Count: len(st.LastPlay.Cards),
		}
	}

	var reveal *types.RevealInfo
	if st.Reveal != nil {
		reveal = &types.RevealInfo{
			AccuserSeat:    st.Reveal.AccuserSeat,
			TargetSeat:     st.Reveal.TargetSeat,
			Cards:          cloneStrings(st.Reveal.Cards),
			WasLie:         st.Reveal.WasLie,
			SpecialTrigger: st.Reveal.SpecialTrigger,
			PunishedSeats:  cloneInts(st.Reveal.PunishedSeats),
		}
	}

	var chooser *int
	if st.ChooserSeat != nil {
		chooser = intPtr(*st.ChooserSeat)
	}
	var punished *int
	if st.PunishedSeat != nil {
		punished = intPtr(*st.PunishedSeat)
	}
	var winner *int
	if st.WinnerSeat != nil {
		winner = intPtr(*st.WinnerSeat)
	}

	var phoneRes *types.PhoneResultInfo
	if st.PhoneResult != nil {
		cp := *st.PhoneResult
		phoneRes = &cp
	}

	var curBid *types.DiceBid
	if st.CurrentBid != nil {
		cp := *st.CurrentBid
		curBid = &cp
	}

	var diceRev *types.DiceRevealInfo
	if st.DiceReveal != nil {
		diceCopy := make(map[int][]int, len(st.DiceReveal.AllDice))
		for k, v := range st.DiceReveal.AllDice {
			diceCopy[k] = cloneInts(v)
		}
		diceRev = &types.DiceRevealInfo{
			CallerSeat:    st.DiceReveal.CallerSeat,
			BidderSeat:    st.DiceReveal.BidderSeat,
			CallType:      st.DiceReveal.CallType,
			Bid:           st.DiceReveal.Bid,
			ActualCount:   st.DiceReveal.ActualCount,
			AllDice:       diceCopy,
			PunishedSeats: cloneInts(st.DiceReveal.PunishedSeats),
		}
	}

	return types.PublicGameState{
		RoomID:        st.RoomID,
		Code:          st.Code,
		IsPrivate:     st.IsPrivate,
		GameMode:      st.GameMode,
		HostSeat:      st.HostSeat,
		Phase:         st.Phase,
		Round:         st.Round,
		TargetCard:    st.TargetCard,
		TurnSeat:      st.TurnSeat,
		DeadlineMs:    st.DeadlineMs,
		PileCount:     len(st.Pile),
		LastPlay:      lastPlay,
		Reveal:        reveal,
		ChooserSeat:   chooser,
		PunishedSeat:  punished,
		PunishQueue:   cloneInts(st.PunishQueue),
		PhoneResult:   phoneRes,
		CurrentBid:    curBid,
		DiceReveal:    diceRev,
		WinnerSeat:    winner,
		RewardCoins:   st.RewardCoins,
		RankDeltaWin:  st.RankDeltaWin,
		RankDeltaLoss: st.RankDeltaLoss,
		Seats:         pubSeats,
	}
}

func PersonalView(st *TableState, viewerSeat int) (hand []string, dice []int) {
	if st == nil || viewerSeat < 0 || viewerSeat >= len(st.Seats) {
		return make([]string, 0), make([]int, 0)
	}
	return cloneStrings(st.Seats[viewerSeat].Hand), cloneInts(st.Seats[viewerSeat].Dice)
}

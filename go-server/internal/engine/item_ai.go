package engine

import (
	"math"

	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/types"
)

// How AI seats use their items. By level: 实习生 uses what it has at random and on anybody; 老员工 has the right idea but a
// poor judgement; 老油条 judges well; 老狐狸 judges coldly and keeps what saves it for when it needs saving.
//
// Reads only what a player in that seat knows: its own items, hand and cards laid, and what is public (how many items and
// cards the others hold, their opened messages, how they have played). The TypeScript twin is shared/itemAi.ts: same
// numbers, same order of random draws.

// Variables, not constants: arithmetic on them must happen in float64 at run time, as in TypeScript.
var (
	// Chance to give in and use something, whatever it is worth (level 0).
	carelessUse = 0.4
	// From this worth on (0..1) an item is used, and how far a level's judgement is off, by level.
	itemUseFrom  = [4]float64{0, 0.5, 0.5, 0.5}
	itemMisjudge = [4]float64{0, 0.7, 0.25, 0}
	itemKeep     = 0.2
)

// pickAt is the index of the list a random number falls on.
func pickAt(n int, r float64) int {
	return minInt(n-1, int(math.Floor(r*float64(n))))
}

func targetsOf(st *TableState, seatIdx int, item string) []*SeatState {
	out := make([]*SeatState, 0, len(st.Seats))
	for i := range st.Seats {
		if canBeTarget(st, seatIdx, item, i) {
			out = append(out, &st.Seats[i])
		}
	}
	return out
}

// closest is one of the seats with the most opened messages, the ones closest to overtime; r picks among a tie (never
// the first seat by number).
func closest(list []*SeatState, r float64) *SeatState {
	most := -1
	for _, s := range list {
		if len(s.CheckedApps) > most {
			most = len(s.CheckedApps)
		}
	}
	tied := make([]*SeatState, 0, len(list))
	for _, s := range list {
		if len(s.CheckedApps) == most {
			tied = append(tied, s)
		}
	}
	return tied[pickAt(len(tied), r)]
}

func useMove(use ItemUse, confidence float64) aiMove {
	return aiMove{action: "use_item", use: use, intent: IntentSpecial, confidence: confidence}
}

// judgeItem is what an item is worth on this turn (0..1), and how it would be used.
func judgeItem(st *TableState, seat *SeatState, item string) (float64, aiMove) {
	target := st.TargetCard
	lies := make([]int, 0, len(seat.Hand))
	for i, card := range seat.Hand {
		if !isCardTruthful(card, target) {
			lies = append(lies, i)
		}
	}
	truths := len(seat.Hand) - len(lies)
	risk := seatDeathRisk(seat)

	switch item {
	case "change":
		// the card the hand has the most of
		card := TargetCards[0]
		if target == TargetCards[0] {
			card = TargetCards[1]
		}
		most := -1
		for _, one := range TargetCards {
			if one == target {
				continue
			}
			fits := 0
			for _, c := range seat.Hand {
				if isCardTruthful(c, one) {
					fits++
				}
			}
			if fits > most {
				most = fits
				card = one
			}
		}
		gain := most - truths
		worth := 0.0
		if gain > 0 {
			if truths == 0 {
				worth = 0.55 + 0.08*float64(most)
			} else {
				worth = 0.2 + 0.15*float64(gain)
			}
		}
		return worth, useMove(ItemUse{Item: item, Card: card}, 0.6)
	case "shredder":
		if len(lies) == 0 {
			return 0, useMove(ItemUse{Item: item, CardIndex: 0}, 0.6)
		}
		worth := 0.35
		if truths > 0 && len(lies) == 1 {
			worth = 0.7
		} else if truths == 0 {
			worth = 0.52
		}
		return worth, useMove(ItemUse{Item: item, CardIndex: lies[0]}, 0.6)
	case "stamp":
		// whatever has to go without being looked at
		cards := []int{0}
		intent := IntentTruth
		worth := 0.05
		if len(lies) > 0 {
			cards = append([]int(nil), lies[:minInt(len(lies), MaxPlayCards)]...)
			intent = IntentBluffPlanned
			if truths == 0 {
				worth = 0.7 + 0.05*float64(len(cards))
			} else if len(cards) >= 2 {
				worth = 0.55
			} else {
				worth = 0.3
			}
		}
		return worth, aiMove{action: "play_cards", cardIndices: cards, stamp: true, intent: intent, confidence: 0.8}
	case "chair":
		// the one before is asked next: worth it to get away from somebody who calls everything
		next := nextActiveSeat(st, seat.Seat)
		st.Items.TurnDir = -st.Items.TurnDir
		other := nextActiveSeat(st, seat.Seat)
		st.Items.TurnDir = -st.Items.TurnDir
		if next == other || next == seat.Seat {
			return 0, useMove(ItemUse{Item: item}, 0.6)
		}
		gain := observedCallRate(&st.Seats[next]) - observedCallRate(&st.Seats[other])
		return when(truths == 0, 0.42, 0.2) + gain*1.2, useMove(ItemUse{Item: item}, 0.6)
	case "boss_call":
		on := closest(targetsOf(st, seat.Seat, item), rnd())
		left := float64(len(catalog.WorkApps) - len(on.CheckedApps))
		return 0.33 + 1.4*(1/math.Max(2, left-2)-1/left), useMove(ItemUse{Item: item, TargetSeat: on.Seat}, 0.6)
	case "urge":
		// worth it for somebody who will not be the one
		theirs := 0.0
		others := 0
		for i := range st.Seats {
			if s := &st.Seats[i]; s.Alive && !s.Away && i != seat.Seat {
				theirs += seatDeathRisk(s)
				others++
			}
		}
		theirs /= float64(maxInt(1, others))
		worth := 0.15
		if truths >= 2 {
			worth = 0.4 + 0.08*float64(truths)
		}
		return worth + 0.8*(theirs-risk), useMove(ItemUse{Item: item}, 0.6)
	}
	// fruit: the hand of whoever plays right after, by one who can afford to lose no round
	list := targetsOf(st, seat.Seat, item)
	next := nextActiveSeat(st, seat.Seat)
	on := list[0]
	for _, s := range list {
		if s.Seat == next {
			on = s
			break
		}
	}
	out := len(st.Seats) - len(AliveSeatIndices(st))
	worth := 0.1
	if truths >= 2 {
		worth = 0.45 + 0.07*float64(truths)
	}
	return worth - risk*(1+0.5*float64(out)) + 0.1, useMove(ItemUse{Item: item, TargetSeat: on.Seat}, 0.6)
}

// decideAiItem is what an AI seat does with its items on its turn, before anything else; false: nothing.
func decideAiItem(st *TableState, seatIdx int) (aiMove, bool) {
	seat := &st.Seats[seatIdx]
	usable := make([]string, 0, len(seat.Items))
	for _, item := range seat.Items {
		moment := itemDefOf(item).moment
		if (moment == beforePlay || moment == withPlay) && itemRefusal(st, seatIdx, item) == nil {
			usable = append(usable, item)
		}
	}
	if len(usable) == 0 {
		return aiMove{}, false
	}

	if seat.Difficulty == 0 {
		rUse, rItem, rHow := rnd(), rnd(), rnd()
		if rUse >= carelessUse {
			return aiMove{}, false
		}
		item := usable[pickAt(len(usable), rItem)]
		if item == "stamp" {
			return aiMove{action: "play_cards", cardIndices: []int{pickAt(len(seat.Hand), rHow)}, stamp: true, intent: IntentBluffClumsy, confidence: 0.3}, true
		}
		use := ItemUse{Item: item}
		switch item {
		case "change":
			cards := make([]string, 0, len(TargetCards))
			for _, card := range TargetCards {
				if card != st.TargetCard {
					cards = append(cards, card)
				}
			}
			use.Card = cards[pickAt(len(cards), rHow)]
		case "shredder":
			use.CardIndex = pickAt(len(seat.Hand), rHow)
		case "fruit", "boss_call":
			list := targetsOf(st, seatIdx, item)
			use.TargetSeat = list[pickAt(len(list), rHow)].Seat
		}
		return useMove(use, 0.3), true
	}

	found := false
	bestWorth := 0.0
	var best aiMove
	for _, item := range usable {
		worth, move := judgeItem(st, seat, item)
		worth += (rnd() - 0.5) * itemMisjudge[seat.Difficulty]
		if !found || worth > bestWorth {
			found, bestWorth, best = true, worth, move
		}
	}
	// (one item a round: whoever holds something against a message, and is close to overtime, does not spend it lightly)
	saves := itemIndex(seat.Items, "jammer") >= 0 || itemIndex(seat.Items, "pot") >= 0
	from := itemUseFrom[seat.Difficulty]
	if seat.Difficulty == 3 && saves && seatDeathRisk(seat) >= 0.2 {
		from += itemKeep
	}
	return best, bestWorth >= from
}

// decideAiSave is what an AI seat does about the message it has to open; nil: it opens it.
func decideAiSave(st *TableState, seatIdx int) *ItemUse {
	seat := &st.Seats[seatIdx]
	jammer := itemRefusal(st, seatIdx, "jammer") == nil
	pot := itemRefusal(st, seatIdx, "pot") == nil
	if !jammer && !pot {
		return nil
	}
	rUse, rWhich, rWho := rnd(), rnd(), rnd()
	on := targetsOf(st, seatIdx, "pot")
	risk := seatDeathRisk(seat)
	if seat.Difficulty <= 1 {
		if rUse >= when(seat.Difficulty == 0, 0.35, 0.3+risk) {
			return nil
		}
		if jammer && (!pot || rWhich < 0.5) {
			return &ItemUse{Item: "jammer"}
		}
		return &ItemUse{Item: "pot", TargetSeat: on[pickAt(len(on), rWho)].Seat}
	}
	// a hand full of items as the next ones are handed out is wasted; several messages in a row are worse than one
	full := len(seat.Items) >= ItemHoldMax && st.Round%ItemRounds == 0
	several := containsInt(st.PunishQueue, seatIdx)
	now := false
	switch {
	case seat.Difficulty == 3:
		now = risk >= 0.2 || full || several
	case risk >= 0.2:
		now = rUse < 0.85
	case full || several:
		now = rUse < 0.6
	default:
		now = rUse < 0.25
	}
	if !now {
		return nil
	}
	if pot {
		if victim := closest(on, rWho); !jammer || seatDeathRisk(victim) >= 0.25 {
			return &ItemUse{Item: "pot", TargetSeat: victim.Seat}
		}
	}
	return &ItemUse{Item: "jammer"}
}

// decideAiBreak is the secret choice of an AI seat, if it holds a tissue. Draws one random number.
func decideAiBreak(st *TableState, seatIdx int) bool {
	seat := &st.Seats[seatIdx]
	r := rnd()
	risk := seatDeathRisk(seat)
	switch seat.Difficulty {
	case 0:
		return r < 0.3
	case 1:
		return r < 0.25+risk
	case 2:
		return r < when(risk >= 0.2, 0.75, 0.2)
	}
	return risk >= 0.25 || r < when(risk >= 0.2, 0.6, 0.08)
}

// ---------------- What people do around it ----------------

// scheduleBreak, before the deal: whoever holds a tissue makes up their mind (nobody is told), and people look at each other.
func scheduleBreak(st *TableState, dir *BotDirector, now int64) {
	pace := tablePace(st)
	for i := range st.Seats {
		if s := &st.Seats[i]; s.Bot && s.Alive {
			// (decided by all alike: nothing that follows may differ by who really has one)
			goes := decideAiBreak(st, i)
			s.OnBreak = goes && itemIndex(s.Items, "tissue") >= 0
		}
	}
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot || !s.Alive {
			continue
		}
		lv := botLevel(s.Difficulty)
		rAct := rnd()
		rAt := rnd()
		rWho := rnd()
		dur := actDurMs("look_seat", lv, pace)
		others := make([]int, 0, len(st.Seats))
		for _, o := range AliveSeatIndices(st) {
			if o != i {
				others = append(others, o)
			}
		}
		at := float64(now) + (700+3_000*rAt)*pace
		if rAct < 0.4 {
			dir.pushAct(i, at, "look_seat", others[pickAt(len(others), rWho)], dur, 0.5)
		} else if rAct < 0.55 {
			dir.pushAct(i, at, "fidget", -1, dur, 0.4)
		}
	}
}

// scheduleItemUsed, something was used: everybody looks at who did it, and whom it was used on looks up, or at their phone.
func scheduleItemUsed(st *TableState, dir *BotDirector, event *types.ItemEvent, now int64) {
	pace := tablePace(st)
	user := event.Seats[0]
	for i := range st.Seats {
		s := &st.Seats[i]
		if !s.Bot || !s.Alive {
			continue
		}
		lv := botLevel(s.Difficulty)
		rAct := rnd()
		rAt := rnd()
		dur := actDurMs("look_seat", lv, pace)
		at := float64(now) + (300+900*rAt)*pace
		switch {
		case i == user:
			if event.Item == "jammer" {
				dir.pushAct(i, at, "lean_back", -1, dur, 0.5)
			}
		case event.Target != nil && i == *event.Target:
			if event.Item == "boss_call" {
				dir.pushAct(i, at, "look_phone", -1, dur*1.4, 0.7)
			} else {
				dir.pushAct(i, at, "stare", user, dur*1.4, 0.7)
			}
		case rAct < 0.8:
			dir.pushAct(i, at, "look_seat", user, dur, 0.5)
		}
	}
}

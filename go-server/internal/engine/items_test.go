package engine

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/types"
)

// The rules of the item mode. The cases in testdata/item_cases.json are played by scripts/test_item_mode.mjs too; they are
// written by scripts/write_item_cases.mjs. That both backends play whole matches alike is TestBotGoldenTrace.

type itemCaseTable struct {
	Hands  [4][]string `json:"hands"`
	Items  [4][]string `json:"items"`
	Opened [4]int      `json:"opened"`
	Bomb   [4]int      `json:"bomb"`
	Out    []int       `json:"out"`
	Bots   []int       `json:"bots"`
	Target string      `json:"target"`
	Turn   int         `json:"turn"`
	Round  int         `json:"round"`
}

type itemCaseStep struct {
	Do     string      `json:"do"`
	Seat   int         `json:"seat"`
	Item   string      `json:"item"`
	Target any         `json:"target"` // a seat for "use", a card for "deal"
	Card   string      `json:"card"`
	Index  *int        `json:"index"`
	Cards  []int       `json:"cards"`
	Stamp  bool        `json:"stamp"`
	App    int         `json:"app"`
	On     bool        `json:"on"`
	First  int         `json:"first"`
	Times  int         `json:"times"`
	Hands  [4][]string `json:"hands"`
	Error  string      `json:"error"`
}

func itemCaseState(c itemCaseTable) *TableState {
	st := newSimTable("items", [4]int{3, 3, 3, 3}, [4]string{"char_m1", "char_f1", "char_m2", "char_m3"}, simStartMs, 0, 1, 2, 3)
	st.Items = &ItemTable{TurnDir: 1, Passed: make([]int, 0), Starter: -1, Loser: -1}
	st.Phase = "playing"
	st.Round = c.Round
	st.TurnSeat = c.Turn
	st.TargetCard = c.Target
	markPhaseSchedule(st, simStartMs, TurnTimeoutMs, 0)
	for i := range st.Seats {
		s := &st.Seats[i]
		s.Bot = containsInt(c.Bots, i)
		s.Connected = true
		s.Alive = !containsInt(c.Out, i)
		s.Hand = make([]string, 0)
		if s.Alive {
			s.Hand = cloneStrings(c.Hands[i])
		}
		s.HandCount = len(s.Hand)
		s.Items = cloneStrings(c.Items[i])
		s.CheckedApps = cloneStrings(catalog.WorkApps[:c.Opened[i]])
		s.BombApp = catalog.WorkApps[c.Bomb[i]]
	}
	return st
}

func itemCaseAct(st *TableState, step itemCaseStep, now int64) error {
	index := -1
	if step.Index != nil {
		index = *step.Index
	}
	switch step.Do {
	case "use":
		target := -1
		if n, ok := step.Target.(float64); ok {
			target = int(n)
		}
		return ApplyUseItem(st, step.Seat, ItemUse{Item: step.Item, TargetSeat: target, Card: step.Card, CardIndex: index}, now)
	case "play":
		return ApplyPlay(st, step.Seat, step.Cards, step.Stamp, now)
	case "call":
		return ApplyCallLiar(st, step.Seat, now, false)
	case "open":
		return ApplyPhoneCheck(st, step.Seat, catalog.WorkApps[step.App], now)
	case "drop":
		return ApplyDropItem(st, step.Seat, index, now)
	case "break":
		return ApplyTakeBreak(st, step.Seat, step.On)
	case "round":
		startNewRoundWithStarter(st, now, step.First)
	case "deal":
		for i := range st.Seats {
			st.Seats[i].Hand = cloneStrings(step.Hands[i])
			st.Seats[i].HandCount = len(step.Hands[i])
		}
		st.TargetCard, _ = step.Target.(string)
	case "on":
		for i := 0; i < step.Times; i++ {
			switch st.Phase {
			case "reveal":
				advanceAfterReveal(st, now)
			case "phone_result":
				advanceAfterPhoneResult(st, now)
			default:
				advanceItemPhase(st, now)
			}
		}
	default:
		return fmt.Errorf("unknown step %q", step.Do)
	}
	return nil
}

// itemCaseSeen is what a case can look at, by name.
func itemCaseSeen(st *TableState, key string, want any) any {
	pub := ToPublicState(st)
	by := func(of func(i int, s *SeatState) any) any {
		out := make([]any, len(st.Seats))
		for i := range st.Seats {
			out[i] = of(i, &st.Seats[i])
		}
		return out
	}
	switch key {
	case "phase":
		return pub.Phase
	case "round":
		return pub.Round
	case "turn":
		return pub.TurnSeat
	case "target":
		return pub.TargetCard
	case "pile":
		return pub.PileCount
	case "winner":
		return pub.WinnerSeat
	case "left":
		return st.DeadlineMs - st.PhaseEnteredMs
	case "punished":
		return pub.PunishedSeat
	case "queue":
		return pub.PunishQueue
	case "counts":
		return pub.Items.Counts
	case "used":
		return pub.Items.Used
	case "away":
		return pub.Items.Away
	case "turnDir":
		return pub.Items.TurnDir
	case "urges":
		return pub.Items.Urges
	case "stamped":
		return pub.Items.Stamped
	case "passed":
		return pub.Items.Passed
	case "alive":
		return by(func(_ int, s *SeatState) any { return s.Alive })
	case "opened":
		return by(func(_ int, s *SeatState) any { return len(s.CheckedApps) })
	case "handCounts":
		return by(func(i int, _ *SeatState) any { return pub.Seats[i].HandCount })
	case "hands":
		return by(func(_ int, s *SeatState) any { return s.Hand })
	case "lastPlay":
		return pub.LastPlay
	case "lie":
		return pub.Reveal.WasLie
	case "revealTarget":
		return pub.Reveal.Target
	case "loser":
		return pub.Reveal.PunishedSeats[0]
	case "onBreak":
		return by(func(i int, _ *SeatState) any { return PrivateItemsView(st, i).OnBreak })
	case "peek":
		return by(func(i int, _ *SeatState) any {
			if p := PrivateItemsView(st, i).Peek; p != nil {
				return p.Cards
			}
			return nil
		})
	case "peekSeat":
		for i := range st.Seats {
			if st.Seats[i].Peek != nil {
				return st.Seats[i].Peek.Seat
			}
		}
		return nil
	case "firstItems":
		wanted, _ := want.([]any)
		return by(func(i int, s *SeatState) any {
			if wanted[i] == nil {
				return nil
			}
			return s.Items[0]
		})
	case "items0":
		return st.Seats[0].Items
	case "bombUnread":
		for i := range st.Seats {
			if itemIndex(st.Seats[i].CheckedApps, st.Seats[i].BombApp) >= 0 {
				return false
			}
		}
		return true
	case "event":
		if pub.Items.Event == nil {
			return nil
		}
		raw, _ := json.Marshal(pub.Items.Event)
		var event map[string]any
		_ = json.Unmarshal(raw, &event)
		delete(event, "n")
		if apps, ok := event["apps"].([]any); ok {
			event["apps"] = len(apps)
		}
		return event
	}
	return fmt.Sprintf("(this test does not know %q)", key)
}

// asJSON brings a value to the form a case file has.
func asJSON(t *testing.T, v any) any {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestItemCases(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "item_cases.json"))
	if err != nil {
		t.Fatalf("%v (write it with: node scripts/write_item_cases.mjs)", err)
	}
	var file struct {
		Cases []struct {
			Item  string            `json:"item"`
			Name  string            `json:"name"`
			Table itemCaseTable     `json:"table"`
			Steps []json.RawMessage `json:"steps"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.Cases) < 40 {
		t.Fatalf("only %d cases", len(file.Cases))
	}
	for _, c := range file.Cases {
		t.Run(c.Item+": "+c.Name, func(t *testing.T) {
			st := itemCaseState(c.Table)
			now := simStartMs
			for n, rawStep := range c.Steps {
				at := fmt.Sprintf("step %d (%.90s)", n+1, rawStep)
				var look map[string]any
				if err := json.Unmarshal(rawStep, &look); err != nil {
					t.Fatal(err)
				}
				if look["do"] == "see" {
					delete(look, "do")
					for key, want := range look {
						if got := asJSON(t, itemCaseSeen(st, key, want)); !reflect.DeepEqual(got, want) {
							t.Fatalf("%s: %s is %v, not %v", at, key, got, want)
						}
					}
					continue
				}
				var step itemCaseStep
				if err := json.Unmarshal(rawStep, &step); err != nil {
					t.Fatal(err)
				}
				now += 1000
				before := cloneTable(st)
				err := itemCaseAct(st, step, now)
				if step.Error == "" {
					if err != nil {
						t.Fatalf("%s: refused: %v", at, err)
					}
					continue
				}
				if err == nil || err.Error() != step.Error {
					t.Fatalf("%s: got %v, not the refusal %q", at, err, step.Error)
				}
				before.Director, st.Director = nil, nil
				if !reflect.DeepEqual(before, cloneTable(st)) {
					t.Fatalf("%s: a refusal changed something", at)
				}
			}
		})
	}
}

func TestItemChances(t *testing.T) {
	want := map[string]float64{"fruit": 3, "tissue": 6, "pot": 6, "jammer": 10, "stamp": 10, "change": 10, "shredder": 14, "boss_call": 14, "chair": 14, "urge": 13}
	sum := 0.0
	for _, def := range itemDefs {
		sum += def.weight
		if want[def.id] != def.weight {
			t.Errorf("%s: %v %%, not %v", def.id, def.weight, want[def.id])
		}
	}
	if len(itemDefs) != len(want) || sum != 100 {
		t.Fatalf("%d items, %v %% in all", len(itemDefs), sum)
	}
	got := map[string]int{}
	const n = 200_000
	withSeed(77, 1, func() {
		for i := 0; i < n; i++ {
			got[drawItem()]++
		}
	})
	for id, weight := range want {
		if share := float64(got[id]) / n * 100; share < weight-0.35 || share > weight+0.35 {
			t.Errorf("%s: %.2f %% instead of %v %%", id, share, weight)
		}
	}
}

// The draws can be fixed for a local test, and are left to chance again without it.
func TestFixItemDraws(t *testing.T) {
	defer FixItemDraws("")
	if took := FixItemDraws(" fruit, nonsense ,stamp,"); took != "fruit,-,stamp" {
		t.Fatalf("took %q", took)
	}
	for i := 0; i < 9; i++ {
		got := drawItem()
		if i%3 == 0 && got != "fruit" || i%3 == 2 && got != "stamp" {
			t.Errorf("draw %d: %s", i, got)
		}
	}
	if took := FixItemDraws(""); took != "" || fixedDraw() != "" {
		t.Fatalf("still fixed: %q", took)
	}
}

// Nothing a seat is told depends on what it must not know: in every step of many matches the secrets of the others are
// replaced by something else, and what the room sends to the seat has to stay the same to the byte.
func TestItemSecretsStaySecret(t *testing.T) {
	told := func(st *TableState, seat int) string {
		hand, dice := PersonalView(st, seat)
		raw, err := json.Marshal(map[string]any{"state": ToPublicState(st), "myHand": hand, "myDice": dice, "myItems": PrivateItemsView(st, seat)})
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	rand := Mulberry32(99)
	steps, peeks := 0, 0
	for m := 0; m < 60; m++ {
		withSeed(uint32(7000+m), 1, func() {
			runSimMatch(t, "items", [4]int{m % 4, (m + 1) % 4, (m + 2) % 4, (m + 3) % 4}, [4]string{"char_m1", "char_f1", "char_m2", "char_m3"}, simHooks{
				afterSync: func(st *TableState, _ int64) {
					steps++
					for i := range st.Seats {
						if st.Seats[i].Peek != nil {
							peeks++
						}
					}
					for viewer := range st.Seats {
						other := cloneTable(st)
						var shown *types.RevealInfo
						if st.Phase == "reveal" {
							shown = other.Reveal // (everybody sees these cards)
						}
						scrambleHidden(other, viewer, rand)
						if shown != nil {
							other.Reveal = shown
						}
						for i := range other.Seats {
							if i != viewer {
								other.Seats[i].OnBreak = rand() < 0.5
								if other.Seats[i].Peek == nil {
									other.Seats[i].Peek = &types.ItemPeek{Seat: viewer, Cards: []string{"PRD"}}
								}
							}
						}
						if a, b := told(st, viewer), told(other, viewer); a != b {
							t.Fatalf("match %d, %s, seat %d is told a secret:\n  %s\n  %s", m, st.Phase, viewer, a, b)
						}
					}
				},
			})
		})
	}
	if steps < 3_000 || peeks < 20 {
		t.Fatalf("too few steps: %d, with a hand seen: %d", steps, peeks)
	}
}

// The room's own clock (AdvancePhaseIfDue, StepBotIfDue, NextWakeupMs) brings matches with items to their end.
func TestItemMatchOnTheRoomClock(t *testing.T) {
	for m := 0; m < 40; m++ {
		withSeed(uint32(400+m), 1, func() {
			st := newSimTable("items", [4]int{0, 1, 2, 3}, [4]string{"char_m1", "char_f1", "char_m2", "char_m3"}, simStartMs, []int{0, 1, 2, 3}[m%4:min(4, m%4+m%2)]...)
			for i := range st.Seats {
				st.Seats[i].Connected = true
			}
			now := simStartMs
			DirectorSync(st, now)
			for guard := 0; st.Phase != "ended"; guard++ {
				if guard > 20_000 {
					t.Fatalf("match %d hangs in %s, round %d", m, st.Phase, st.Round)
				}
				next := NextWakeupMs(st, now)
				if next < now {
					next = now
				}
				now = next
				if !AdvancePhaseIfDue(st, now) {
					StepBotIfDue(st, now)
				}
				DirectorSync(st, now)
			}
			if st.WinnerSeat == nil {
				t.Fatalf("match %d has no winner", m)
			}
		})
	}
}

package engine

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"testing"

	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/types"
)

// Tests for the AI seats' human-like layer (bot_behavior.go) and the bot decisions behind it.
// Whole matches are played between four bots on a virtual clock, the way a room drives them.
//
// The TypeScript twin of these tests is scripts/test_bot_behaviour.mjs. Both sides are checked
// against the same trace file, testdata/bot_golden.json, written by
//
//	node scripts/test_bot_behaviour.mjs --write-golden

var simChars = []string{"char_m1", "char_f1", "char_m2", "char_m3", "char_m4", "char_f2", "char_f3", "char_f4"}

const simStartMs = int64(1_700_000_000_000)

type simMove struct {
	now      int64
	seat     int
	level    int
	move     aiMove
	isCall   bool
	lie      bool
	thinkMs  int64
	deadline int64
	plan     *BotPlan
}

type simPick struct {
	now      int64
	seat     int
	level    int
	target   int
	app      string
	thinkMs  int64
	deadline int64
	opened   int
}

type simHooks struct {
	onMove     func(simMove)
	onTarget   func(simPick)
	onPhone    func(simPick)
	onSave     func(now int64, seat int, use ItemUse)
	onCue      func(now int64, cue BotCue)
	onEnd      func(now int64, winner *int)
	beforeSync func(st *TableState, now int64)
	afterSync  func(st *TableState, now int64)
}

func newSimTable(mode string, levels [4]int, chars [4]string, startMs int64, people ...int) *TableState {
	slots := make([]types.RoomSlotInit, 4)
	for i := range slots {
		slots[i] = types.RoomSlotInit{Name: fmt.Sprintf("Bot%d", i), Bot: true, Difficulty: levels[i], CharID: chars[i], OutfitID: "outfit_m1_1"}
	}
	for _, k := range people {
		slots[k].Bot = false
		slots[k].UserID = strPtr(fmt.Sprintf("u%d", k))
	}
	// Private, so that the table does not start by itself on the wall clock.
	st := CreateTableState(types.RoomInit{RoomID: "sim", IsPrivate: true, GameMode: mode, AiDifficulty: levels[0], Slots: slots})
	st.IsPrivate = false
	for _, k := range people {
		st.Seats[k].Connected = true
	}
	StartNewRound(st, startMs)
	return st
}

// simDue is when the room would wake up for the game itself: the acting bot's move, or the end of the phase.
func simDue(st *TableState) int64 {
	actor := -1
	switch {
	case st.Phase == "playing" && st.TurnSeat >= 0 && st.TurnSeat < len(st.Seats):
		actor = st.TurnSeat
	case st.Phase == "choose_target" && st.ChooserSeat != nil:
		actor = *st.ChooserSeat
	case st.Phase == "phone_check" && st.PunishedSeat != nil:
		actor = *st.PunishedSeat
	}
	if actor < 0 {
		if due := itemPhaseDueMs(st); due > 0 {
			return due
		}
		return st.DeadlineMs
	}
	if !st.Seats[actor].Bot {
		// (a person of these matches does what a bot would, as their time runs out)
		return st.DeadlineMs + LatencyGraceMs
	}
	if st.DeadlineMs <= 0 || st.PhaseEnteredMs <= 0 {
		return 0
	}
	due := st.PhaseEnteredMs + st.BotThinkDelayMs
	if st.DeadlineMs < due {
		return st.DeadlineMs
	}
	return due
}

func max64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}

// runSimMatch plays one match between four bots. It mirrors runMatch in scripts/sim_ai_behaviour.mjs
// call for call, so that one seed gives the same match in both languages.
func runSimMatch(t testing.TB, mode string, levels [4]int, chars [4]string, hooks simHooks, people ...int) *TableState {
	t.Helper()
	now := simStartMs
	st := newSimTable(mode, levels, chars, now, people...)

	// (the first turn after a deal starts with the deal itself)
	dealt, last := false, ""
	sync := func() {
		at := fmt.Sprint(st.Phase, st.Round)
		dealt = st.Phase == "playing" && at != last
		last = at
		if hooks.beforeSync != nil {
			hooks.beforeSync(st, now)
		}
		DirectorSync(st, now)
		if hooks.afterSync != nil {
			hooks.afterSync(st, now)
		}
	}
	flush := func() {
		for _, cue := range DirectorPopDue(st, now) {
			if hooks.onCue != nil {
				hooks.onCue(now, cue)
			}
		}
	}

	sync()
	for guard := 0; st.Phase != "ended"; guard++ {
		if guard > 400_000 {
			t.Fatalf("match did not end")
		}
		due := simDue(st)
		if cueAt := DirectorNextCueAt(st); cueAt > 0 && cueAt <= due {
			now = max64(now, cueAt)
			flush()
			continue
		}
		now = max64(now, due)

		switch st.Phase {
		case "playing":
			i := st.TurnSeat
			seat := &st.Seats[i]
			if !seat.Alive {
				StartNewRound(st, now)
				break
			}
			move := directorTurnMove(st, i)
			ev := simMove{now: now, seat: i, level: seat.Difficulty, move: move, deadline: st.DeadlineMs, plan: DirectorPlan(st)}
			ev.thinkMs = now - st.PhaseEnteredMs
			if dealt {
				ev.thinkMs -= RoundIntroMs
			}
			var err error
			switch move.action {
			case "call_liar":
				ev.isCall = true
				err = ApplyCallLiar(st, i, now, false)
			case "play_cards":
				for _, k := range move.cardIndices {
					c := seat.Hand[k]
					if c == "DEVIL" || c == "MASTER" || c == "CHAOS" {
						ev.lie = false
						break
					}
					if !isCardTruthful(c, st.TargetCard) {
						ev.lie = true
					}
				}
				err = ApplyPlay(st, i, move.cardIndices, move.stamp, now)
			case "use_item":
				err = ApplyUseItem(st, i, move.use, now)
			case "dice_bid":
				err = ApplyDiceBid(st, i, move.quantity, move.face, now)
			default:
				ev.isCall = true
				err = ApplyDiceCall(st, i, move.callType, now)
			}
			if err != nil {
				t.Fatalf("bot move rejected: %v %+v", err, move)
			}
			if hooks.onMove != nil {
				hooks.onMove(ev)
			}
		case "reveal":
			advanceAfterReveal(st, now)
		case "choose_target":
			c := *st.ChooserSeat
			target := directorTarget(st, c)
			if hooks.onTarget != nil {
				hooks.onTarget(simPick{now: now, seat: c, level: st.Seats[c].Difficulty, target: target, thinkMs: now - st.PhaseEnteredMs, deadline: st.DeadlineMs})
			}
			if err := ApplyPickTarget(st, c, target, now); err != nil {
				t.Fatalf("target rejected: %v", err)
			}
		case "phone_check":
			p := *st.PunishedSeat
			if save := directorSave(st, p); save != nil && st.Seats[p].Bot {
				if hooks.onSave != nil {
					hooks.onSave(now, p, *save)
				}
				if err := ApplyUseItem(st, p, *save, now); err != nil {
					t.Fatalf("item rejected: %v", err)
				}
				break
			}
			app := directorPhoneApp(st, p)
			if hooks.onPhone != nil {
				hooks.onPhone(simPick{now: now, seat: p, level: st.Seats[p].Difficulty, app: app, thinkMs: now - st.PhaseEnteredMs, deadline: st.DeadlineMs, opened: len(st.Seats[p].CheckedApps)})
			}
			if err := ApplyPhoneCheck(st, p, app, now); err != nil {
				t.Fatalf("phone rejected: %v", err)
			}
		case "phone_result":
			advanceAfterPhoneResult(st, now)
		case "dice_reveal":
			advanceAfterDiceReveal(st, now)
		default:
			advanceItemPhase(st, now)
		}
		sync()
	}

	// The match is over: let the last reactions play out.
	for tail := 0; tail < 1000; tail++ {
		cueAt := DirectorNextCueAt(st)
		if cueAt <= 0 {
			break
		}
		now = max64(now, cueAt)
		flush()
	}
	if hooks.onEnd != nil {
		hooks.onEnd(now, st.WinnerSeat)
	}
	return st
}

// withSeed runs fn with a seeded random source and the given pace, then restores both.
func withSeed(seed uint32, pace float64, fn func()) {
	old := BotPace()
	SetBotPace(pace)
	SetRng(Mulberry32(seed))
	defer func() {
		SetRng(nil)
		SetBotPace(old)
	}()
	fn()
}

// ---------------- The trace both backends must produce ----------------

func useText(use ItemUse) string {
	return fmt.Sprintf("%s/%d/%s/%d", use.Item, use.TargetSeat, use.Card, use.CardIndex)
}

// tableDigest is the whole table in one line, secrets included: both backends have to agree on all of it after every step.
func tableDigest(st *TableState) string {
	by := func(of func(s *SeatState) string) string {
		parts := make([]string, len(st.Seats))
		for i := range st.Seats {
			parts[i] = of(&st.Seats[i])
		}
		return strings.Join(parts, "|")
	}
	flag := func(on bool) string {
		if on {
			return "1"
		}
		return "0"
	}
	ints := func(list []int) string {
		parts := make([]string, len(list))
		for i, n := range list {
			parts[i] = strconv.Itoa(n)
		}
		return strings.Join(parts, ",")
	}
	punished := -1
	if st.PunishedSeat != nil {
		punished = *st.PunishedSeat
	}
	event := "e="
	if e := st.Items.Event; e != nil {
		target := -1
		if e.Target != nil {
			target = *e.Target
		}
		event = fmt.Sprintf("e=%d %s %s %d %s %s %s", e.N, e.Item, ints(e.Seats), target, e.Card, strings.Join(e.Apps, ","), flag(e.Void))
	}
	return strings.Join([]string{
		fmt.Sprintf("S %s r%d t%d %s", st.Phase, st.Round, st.TurnSeat, st.TargetCard),
		"h=" + by(func(s *SeatState) string { return strings.Join(s.Hand, ",") }),
		"i=" + by(func(s *SeatState) string { return strings.Join(s.Items, ",") }),
		"u=" + by(func(s *SeatState) string { return s.ItemUsed }),
		"a=" + by(func(s *SeatState) string { return strings.Join(s.CheckedApps, ",") }),
		"w=" + by(func(s *SeatState) string { return flag(s.Away) }),
		"b=" + by(func(s *SeatState) string { return flag(s.OnBreak) }),
		"k=" + by(func(s *SeatState) string {
			if s.Peek == nil {
				return ""
			}
			return fmt.Sprintf("%d:%s", s.Peek.Seat, strings.Join(s.Peek.Cards, ","))
		}),
		fmt.Sprintf("d%d g%d x%s p=%s", st.Items.TurnDir, st.Items.Urges, flag(st.Items.Stamped), ints(st.Items.Passed)),
		fmt.Sprintf("q=%s n=%d", ints(st.PunishQueue), punished),
		event,
		fmt.Sprintf("until %d", st.DeadlineMs-st.PhaseEnteredMs),
	}, " ")
}

func traceMatch(t testing.TB, mode string, seed uint32, levels [4]int, chars [4]string, pace float64, people ...int) []string {
	var lines []string
	withSeed(seed, pace, func() {
		runSimMatch(t, mode, levels, chars, simHooks{
			afterSync: func(st *TableState, _ int64) {
				if st.Items != nil && st.Phase != "ended" {
					lines = append(lines, tableDigest(st))
				}
			},
			onSave: func(now int64, seat int, use ItemUse) {
				lines = append(lines, fmt.Sprintf("U %d s%d %s", now-simStartMs, seat, useText(use)))
			},
			onMove: func(ev simMove) {
				m := ev.move
				detail := ""
				switch m.action {
				case "play_cards":
					parts := make([]string, len(m.cardIndices))
					for i, k := range m.cardIndices {
						parts[i] = strconv.Itoa(k)
					}
					detail = strings.Join(parts, ",")
					if m.stamp {
						detail += "!"
					}
				case "use_item":
					detail = useText(m.use)
				case "dice_bid":
					detail = fmt.Sprintf("%dx%d", m.quantity, m.face)
				case "dice_call":
					detail = m.callType
				}
				lines = append(lines, fmt.Sprintf("M %d s%d %s %s i=%s c=%d", ev.now-simStartMs, ev.seat, m.action, detail, m.intent, int64(jsRound(m.confidence*1000))))
			},
			onTarget: func(ev simPick) {
				lines = append(lines, fmt.Sprintf("T %d s%d %d", ev.now-simStartMs, ev.seat, ev.target))
			},
			onPhone: func(ev simPick) {
				lines = append(lines, fmt.Sprintf("P %d s%d %s", ev.now-simStartMs, ev.seat, ev.app))
			},
			onCue: func(now int64, c BotCue) {
				ts := now - simStartMs
				switch c.Kind {
				case CueAct:
					lines = append(lines, fmt.Sprintf("C %d s%d %s %d %d %d", ts, c.Seat, c.Act, c.TargetSeat, c.DurMs, int64(jsRound(c.Intensity*100))))
				case CueEmoji:
					lines = append(lines, fmt.Sprintf("E %d s%d %s", ts, c.Seat, c.Emoji))
				case CueMutter:
					lines = append(lines, fmt.Sprintf("M %d s%d", ts, c.Seat))
				default:
					lines = append(lines, fmt.Sprintf("L %d s%d %s", ts, c.Seat, c.LineKey))
				}
			},
			onEnd: func(now int64, winner *int) {
				w := "null"
				if winner != nil {
					w = strconv.Itoa(*winner)
				}
				lines = append(lines, fmt.Sprintf("W %d %s", now-simStartMs, w))
			},
		}, people...)
	})
	return lines
}

func traceHash(lines []string) string {
	sum := sha256.Sum256([]byte(strings.Join(lines, "\n")))
	return hex.EncodeToString(sum[:])
}

// Operands of the check below. Package variables, so that the compiler cannot fold the expression.
var fuseX, fuseY, fuseZ = 0.1, 10.0, -1.0

// fusesMulAdd reports whether this build computes x*y+z in one step with a single rounding. Go may
// do that on some processors; JavaScript never does. The results then differ in the last bit, and
// a seeded match can part ways with the TypeScript one. Play is not affected, only this comparison.
func fusesMulAdd() bool {
	return fuseX*fuseY+fuseZ != 0
}

func TestBotGoldenTrace(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("testdata", "bot_golden.json"))
	if err != nil {
		t.Fatalf("read golden trace: %v (write it with: node scripts/test_bot_behaviour.mjs --write-golden)", err)
	}
	var golden struct {
		Cases []struct {
			Mode   string    `json:"mode"`
			Seed   uint32    `json:"seed"`
			Levels [4]int    `json:"levels"`
			Chars  [4]string `json:"chars"`
			Pace   float64   `json:"pace"`
			People []int     `json:"people"`
			Lines  int       `json:"lines"`
			Sha256 string    `json:"sha256"`
			Head   []string  `json:"head"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &golden); err != nil {
		t.Fatalf("parse golden trace: %v", err)
	}
	if len(golden.Cases) < 8 {
		t.Fatalf("golden trace has only %d matches", len(golden.Cases))
	}
	if fusesMulAdd() {
		t.Skip("this build fuses multiply-add, so its floating point differs from JavaScript in the last bit; the cross-language trace is only compared on builds that do not (for example amd64 with the default GOAMD64)")
	}
	dumpDir := os.Getenv("BOT_TRACE_DUMP")
	for _, c := range golden.Cases {
		name := fmt.Sprintf("%s seed %d", c.Mode, c.Seed)
		lines := traceMatch(t, c.Mode, c.Seed, c.Levels, c.Chars, c.Pace, c.People...)
		if dumpDir != "" {
			_ = os.MkdirAll(dumpDir, 0o755)
			_ = os.WriteFile(filepath.Join(dumpDir, fmt.Sprintf("go_%s_%d.txt", c.Mode, c.Seed)), []byte(strings.Join(lines, "\n")+"\n"), 0o644)
		}
		for i, want := range c.Head {
			if i >= len(lines) {
				t.Fatalf("%s: trace ends after %d lines, the TypeScript one goes on with %q", name, len(lines), want)
			}
			if lines[i] != want {
				t.Fatalf("%s: line %d differs from the TypeScript backend\n  go: %s\n  ts: %s", name, i+1, lines[i], want)
			}
		}
		if len(lines) != c.Lines {
			t.Errorf("%s: %d trace lines, the TypeScript backend has %d", name, len(lines), c.Lines)
			continue
		}
		if got := traceHash(lines); got != c.Sha256 {
			t.Errorf("%s: trace differs from the TypeScript backend after the first %d lines (set BOT_TRACE_DUMP=<dir> here and --dump <dir> there, then diff)", name, len(c.Head))
		}
	}
}

func TestBotSeededMatchesRepeat(t *testing.T) {
	levels := [4]int{0, 1, 2, 3}
	chars := [4]string{"char_m1", "char_f1", "char_m2", "char_m3"}
	for _, mode := range []string{"classic", "devil", "chaos", "dice"} {
		a := traceMatch(t, mode, 5, levels, chars, 1)
		b := traceMatch(t, mode, 5, levels, chars, 1)
		c := traceMatch(t, mode, 6, levels, chars, 1)
		if traceHash(a) != traceHash(b) {
			t.Errorf("%s: two runs with seed 5 differ", mode)
		}
		if traceHash(a) == traceHash(c) {
			t.Errorf("%s: seeds 5 and 6 gave the same match", mode)
		}
		if len(a) < 50 {
			t.Errorf("%s: trace too short (%d lines)", mode, len(a))
		}
	}
}

// ---------------- Many matches, collected ----------------

type simCue struct {
	BotCue
	level int
}

type simData struct {
	moves     []simMove
	phones    []simPick
	targets   []simPick
	cues      []simCue
	emoteGaps []int64
	emoteMax  int
	lineGaps  []int64
	twice     int // somebody spoke twice in a row without being spoken to
	matches   int
}

func collectSim(t testing.TB, pace float64, matchesPerMode int, firstSeed uint32) *simData {
	out := &simData{}
	seed := firstSeed
	for _, mode := range []string{"classic", "devil", "chaos", "dice"} {
		for m := 0; m < matchesPerMode; m++ {
			seed++
			levels := [4]int{0, 1, 2, 3}
			if m%3 == 0 {
				levels = [4]int{3, 3, 3, 3}
			} else {
				for i := 0; i < 4; i++ {
					levels[i] = (i + m) % 4
				}
			}
			var chars [4]string
			for i := range chars {
				chars[i] = simChars[(i*3+m)%len(simChars)]
			}
			lastEmote := map[int]int64{}
			emoteCount := map[int]int{}
			var lastLine *BotCue
			withSeed(seed, pace, func() {
				runSimMatch(t, mode, levels, chars, simHooks{
					onMove:   func(ev simMove) { out.moves = append(out.moves, ev) },
					onTarget: func(ev simPick) { out.targets = append(out.targets, ev) },
					onPhone:  func(ev simPick) { out.phones = append(out.phones, ev) },
					onCue: func(now int64, c BotCue) {
						out.cues = append(out.cues, simCue{BotCue: c, level: levels[c.Seat]})
						if c.Kind == CueAct || c.Kind == CueMutter {
							return
						}
						if c.Kind == CueChat {
							if lastLine != nil {
								out.lineGaps = append(out.lineGaps, c.AtMs-lastLine.AtMs)
								addressed := strings.HasPrefix(c.LineKey, "stare_back") || strings.HasPrefix(c.LineKey, "caught") || strings.HasPrefix(c.LineKey, "trapped")
								// (the last one left may follow on its own earlier line: there is nobody else)
								last := (strings.HasPrefix(c.LineKey, "win_") || strings.HasPrefix(c.LineKey, "phone_other_bomb") || strings.HasPrefix(c.LineKey, "right_call")) && float64(c.AtMs-lastLine.AtMs) >= BotLineGapAloneMs*pace
								if lastLine.Seat == c.Seat && !addressed && !last {
									out.twice++
								}
							}
							said := c
							lastLine = &said
							lastEmote[c.Seat] = c.AtMs
							return
						}
						if last, ok := lastEmote[c.Seat]; ok {
							out.emoteGaps = append(out.emoteGaps, c.AtMs-last)
						}
						lastEmote[c.Seat] = c.AtMs
						emoteCount[c.Seat]++
						if emoteCount[c.Seat] > out.emoteMax {
							out.emoteMax = emoteCount[c.Seat]
						}
					},
				})
			})
			out.matches++
		}
	}
	return out
}

func minMax(vals []int64) (int64, int64) {
	lo, hi := vals[0], vals[0]
	for _, v := range vals {
		if v < lo {
			lo = v
		}
		if v > hi {
			hi = v
		}
	}
	return lo, hi
}

func median64(vals []int64) int64 {
	if len(vals) == 0 {
		return 0
	}
	s := append([]int64(nil), vals...)
	sort.Slice(s, func(i, j int) bool { return s[i] < s[j] })
	return s[len(s)/2]
}

func TestBotThinkTimesStayInRange(t *testing.T) {
	for _, pace := range []float64{1, 0.2} {
		data := collectSim(t, pace, 24, 1000)
		var plays, calls, phones, targets, slack []int64
		for _, m := range data.moves {
			if m.isCall {
				calls = append(calls, m.thinkMs)
			} else {
				plays = append(plays, m.thinkMs)
			}
			slack = append(slack, m.deadline-m.now)
		}
		for _, p := range data.phones {
			phones = append(phones, p.thinkMs)
			slack = append(slack, p.deadline-p.now)
		}
		for _, p := range data.targets {
			targets = append(targets, p.thinkMs)
			slack = append(slack, p.deadline-p.now)
		}
		if len(plays) < 1000 || len(calls) < 200 || len(phones) < 200 || len(targets) < 5 {
			t.Fatalf("pace %v: too few samples: %d plays, %d calls, %d phones, %d picks", pace, len(plays), len(calls), len(phones), len(targets))
		}
		check := func(name string, vals []int64, kind BotThinkKind) {
			lim := BotThinkLimits[kind]
			lo, hi := minMax(vals)
			if float64(lo) < lim.Min*pace-1 {
				t.Errorf("pace %v: fastest %s took %d ms, under the minimum of %.0f", pace, name, lo, lim.Min*pace)
			}
			if float64(hi) > lim.Max*pace+1 {
				t.Errorf("pace %v: slowest %s took %d ms, over the maximum of %.0f", pace, name, hi, lim.Max*pace)
			}
		}
		check("play", plays, ThinkPlay)
		check("call", calls, ThinkCall)
		check("phone", phones, ThinkPhone)
		check("pick", targets, ThinkTarget)
		if pace == 1 {
			if lo, _ := minMax(plays); lo < 5_000 {
				t.Errorf("a bot laid cards after %d ms; laying cards takes five seconds or more", lo)
			}
		}
		if lo, _ := minMax(slack); lo < 2_000 {
			t.Errorf("pace %v: a bot moved only %d ms before the turn timer ran out", pace, lo)
		}

		// Low levels think visibly longer over a lie; the top level does not.
		gap := func(level int) int64 {
			var lies, truths []int64
			for _, m := range data.moves {
				if m.level != level || m.move.action != "play_cards" {
					continue
				}
				if m.lie {
					lies = append(lies, m.thinkMs)
				} else {
					truths = append(truths, m.thinkMs)
				}
			}
			return median64(lies) - median64(truths)
		}
		if g0, g3 := gap(0), gap(3); float64(g0) < 1_200*pace || g0 <= g3 || float64(g3) > 1_000*pace {
			t.Errorf("pace %v: lie-minus-truth think time is %d ms at level 0 and %d ms at level 3; want a clear gap at 0 and none at 3", pace, g0, g3)
		}
	}
}

func TestBotCuesUseTheFixedVocabulary(t *testing.T) {
	data := collectSim(t, 1, 24, 5000)
	acts := map[string]bool{}
	for _, a := range SeatActs {
		acts[a] = true
	}
	needsTarget := map[string]bool{"look_seat": true, "stare": true, "peek_neighbor": true, "lean_in": true, "tap_table": true, "smirk": true}
	seen := map[string]bool{}
	if len(data.cues) < 5_000 {
		t.Fatalf("too few cues: %d", len(data.cues))
	}
	for _, c := range data.cues {
		switch c.Kind {
		case CueAct:
			if !acts[c.Act] {
				t.Fatalf("unknown act %q", c.Act)
			}
			seen[c.Act] = true
			if c.TargetSeat < -1 || c.TargetSeat > 3 || c.TargetSeat == c.Seat {
				t.Fatalf("act %s of seat %d has target %d", c.Act, c.Seat, c.TargetSeat)
			}
			if needsTarget[c.Act] && c.TargetSeat < 0 {
				t.Fatalf("act %s without a target", c.Act)
			}
			if c.DurMs < 200 || c.DurMs > 8_000 {
				t.Fatalf("act %s lasts %d ms", c.Act, c.DurMs)
			}
			if c.Intensity < 0.1 || c.Intensity > 1 {
				t.Fatalf("act %s has intensity %v", c.Act, c.Intensity)
			}
			if _, ok := ActToPose(c.BotCue, 1); !ok {
				t.Fatalf("no pose for act %s", c.Act)
			}
		case CueEmoji:
			if !catalog.IsValidQuickEmoji(c.Emoji) {
				t.Fatalf("emoji %q is not one a player can send", c.Emoji)
			}
		case CueChat:
			if BotLinesZh[c.LineKey] == "" {
				t.Fatalf("no text for line %q", c.LineKey)
			}
		case CueMutter:
			if c.Act != "" || c.Emoji != "" || c.LineKey != "" {
				t.Fatalf("a mutter cue that carries more: %+v", c.BotCue)
			}
		default:
			t.Fatalf("unknown cue kind %q", c.Kind)
		}
	}
	for _, a := range SeatActs {
		if a == "tap_table" {
			continue // only aimed at a slow person, and there is none in these matches
		}
		if !seen[a] {
			t.Errorf("act %s never happened", a)
		}
	}
	for _, e := range BotEmojis() {
		if !catalog.IsValidQuickEmoji(e) {
			t.Errorf("bot emoji %q is not a quick emoji", e)
		}
	}

	// Emotes are not spam.
	if len(data.emoteGaps) < 100 {
		t.Fatalf("too few emote pairs: %d", len(data.emoteGaps))
	}
	if lo, _ := minMax(data.emoteGaps); float64(lo) < BotEmoteCooldownMs {
		t.Errorf("a bot sent two emotes %d ms apart; the pause is %v ms", lo, BotEmoteCooldownMs)
	}
	if data.emoteMax > BotEmoteCapPerMatch {
		t.Errorf("a bot sent %d emotes in one match; the cap is %d", data.emoteMax, BotEmoteCapPerMatch)
	}
	// They talk: one at a time, and nobody twice in a row unless spoken to.
	if lo, _ := minMax(data.lineGaps); float64(lo) < BotLineGapShortMs {
		t.Errorf("two lines %d ms apart; the pause is %v ms", lo, BotLineGapShortMs)
	}
	if data.twice > 0 {
		t.Errorf("somebody spoke twice in a row %d times without being spoken to", data.twice)
	}
	if perMatch := len(data.lineGaps) / data.matches; perMatch < 10 {
		t.Errorf("only %d lines per match", perMatch)
	}

	// Acts follow the level: weak players peek, strong ones stare; only the two top levels stage tells.
	rate := func(level int, act string) float64 {
		total, n := 0, 0
		for _, c := range data.cues {
			if c.Kind != CueAct || c.level != level {
				continue
			}
			total++
			if c.Act == act {
				n++
			}
		}
		return float64(n) / float64(maxInt(1, total))
	}
	if rate(0, "peek_neighbor") <= rate(3, "peek_neighbor")*2 {
		t.Errorf("peeks: level 0 %.4f, level 3 %.4f", rate(0, "peek_neighbor"), rate(3, "peek_neighbor"))
	}
	if rate(3, "stare") <= rate(0, "stare")*3 {
		t.Errorf("stares: level 0 %.4f, level 3 %.4f", rate(0, "stare"), rate(3, "stare"))
	}
	staged := [4]int{}
	planned := [4]int{}
	for _, m := range data.moves {
		if m.plan != nil && m.plan.Staged {
			staged[m.level]++
		}
		if m.move.intent == IntentBluffPlanned || m.move.intent == IntentTrap {
			planned[m.level]++
		}
	}
	if staged[0] != 0 || staged[1] != 0 || staged[2] == 0 || staged[3] == 0 {
		t.Errorf("staged tells by level: %v; want none at 0 and 1, some at 2 and 3", staged)
	}
	if planned[0] != 0 || planned[1] != 0 || planned[3] < 20 {
		t.Errorf("planned bluffs and traps by level: %v; want none at 0 and 1, many at 3", planned)
	}
}

// ---------------- Hidden information ----------------

func cloneTable(st *TableState) *TableState {
	cp := *st
	cp.Pile = cloneStrings(st.Pile)
	cp.PunishQueue = cloneInts(st.PunishQueue)
	if st.LastPlay != nil {
		cp.LastPlay = &LastPlayCards{Seat: st.LastPlay.Seat, Cards: cloneStrings(st.LastPlay.Cards), Target: st.LastPlay.Target}
	}
	if st.Reveal != nil {
		r := *st.Reveal
		r.Cards = cloneStrings(r.Cards)
		r.PunishedSeats = cloneInts(r.PunishedSeats)
		cp.Reveal = &r
	}
	if st.ChooserSeat != nil {
		cp.ChooserSeat = intPtr(*st.ChooserSeat)
	}
	if st.PunishedSeat != nil {
		cp.PunishedSeat = intPtr(*st.PunishedSeat)
	}
	if st.PhoneResult != nil {
		r := *st.PhoneResult
		cp.PhoneResult = &r
	}
	if st.CurrentBid != nil {
		b := *st.CurrentBid
		cp.CurrentBid = &b
	}
	if st.DiceReveal != nil {
		r := *st.DiceReveal
		r.PunishedSeats = cloneInts(r.PunishedSeats)
		cp.DiceReveal = &r
	}
	if st.WinnerSeat != nil {
		cp.WinnerSeat = intPtr(*st.WinnerSeat)
	}
	if st.Items != nil {
		items := *st.Items
		items.Passed = cloneInts(items.Passed)
		cp.Items = &items
	}
	cp.Seats = make([]SeatState, len(st.Seats))
	for i := range st.Seats {
		s := st.Seats[i]
		s.Hand = cloneStrings(s.Hand)
		s.Dice = cloneInts(s.Dice)
		s.CheckedApps = cloneStrings(s.CheckedApps)
		s.RoundPlayed = cloneStrings(s.RoundPlayed)
		s.Items = cloneStrings(s.Items)
		if s.Peek != nil {
			s.Peek = &types.ItemPeek{Seat: s.Peek.Seat, Cards: cloneStrings(s.Peek.Cards)}
		}
		cp.Seats[i] = s
	}
	if d := st.Director; d != nil {
		nd := *d
		nd.cues = append([]BotCue(nil), d.cues...)
		if d.plan != nil {
			p := *d.plan
			nd.plan = &p
		}
		nd.mood = map[int]botMood{}
		for k, v := range d.mood {
			nd.mood[k] = v
		}
		nd.lastEmoteAt = map[int]int64{}
		for k, v := range d.lastEmoteAt {
			nd.lastEmoteAt[k] = v
		}
		nd.emotesSent = map[int]int{}
		for k, v := range d.emotesSent {
			nd.emotesSent[k] = v
		}
		nd.linesSent = map[int]int{}
		for k, v := range d.linesSent {
			nd.linesSent[k] = v
		}
		nd.said = map[int][]string{}
		for k, v := range d.said {
			nd.said[k] = append([]string(nil), v...)
		}
		nd.nagged = map[int]bool{}
		for k, v := range d.nagged {
			nd.nagged[k] = v
		}
		nd.Stats = map[int]*[3]int{}
		cp.Director = &nd
	}
	return &cp
}

// scrambleHidden replaces everything the acting bot cannot see by something else of the same shape:
// the other players' hands and dice, the face-down pile, the cards of the last play, and which
// message means overtime (nobody knows that, not even the owner of the phone).
func scrambleHidden(st *TableState, actor int, rand Rng) {
	cards := []string{"PRD", "DDL", "REPORT", "JOKER"}
	switch st.GameMode {
	case "chaos":
		cards = []string{"PRD", "DDL", "MASTER", "CHAOS"}
	case "devil":
		cards = []string{"PRD", "DDL", "REPORT", "JOKER", "DEVIL"}
	}
	pick := func() string { return cards[int(rand()*float64(len(cards)))] }
	for i := range st.Seats {
		s := &st.Seats[i]
		s.BombApp = catalog.WorkApps[int(rand()*float64(len(catalog.WorkApps)))]
		if i == actor {
			continue
		}
		for k := range s.Hand {
			s.Hand[k] = pick()
		}
		for k := range s.Dice {
			s.Dice[k] = 1 + int(rand()*6)
		}
		for k := range s.RoundPlayed {
			s.RoundPlayed[k] = pick()
		}
		for k := range s.Items {
			s.Items[k] = itemDefs[int(rand()*float64(len(itemDefs)))].id
		}
		if s.Peek != nil {
			for k := range s.Peek.Cards {
				s.Peek.Cards[k] = pick()
			}
		}
	}
	for k := range st.Pile {
		st.Pile[k] = pick()
	}
	if st.LastPlay != nil && st.LastPlay.Seat != actor {
		for k := range st.LastPlay.Cards {
			st.LastPlay.Cards[k] = pick()
		}
	}
}

func actingBotSeat(st *TableState) int {
	switch st.Phase {
	case "playing":
		return st.TurnSeat
	case "choose_target":
		if st.ChooserSeat != nil {
			return *st.ChooserSeat
		}
	case "phone_check":
		if st.PunishedSeat != nil {
			return *st.PunishedSeat
		}
	}
	return -1
}

type syncOutcome struct {
	Plan  *BotPlan
	Cues  []BotCue
	Think int64
}

func outcomeOf(st *TableState) syncOutcome {
	out := syncOutcome{Cues: append([]BotCue(nil), st.Director.cues...), Think: st.BotThinkDelayMs}
	if st.Director.plan != nil {
		p := *st.Director.plan
		p.move.cardIndices = append([]int(nil), p.move.cardIndices...)
		out.Plan = &p
	}
	return out
}

// A bot must decide and act the same whatever the cards it cannot see. Before every planning
// step the table is copied, the hidden cards of the copy are replaced by others, and both are
// planned with the same random numbers: the move, the think time and every cue must be equal.
func TestBotActsDoNotDependOnHiddenCards(t *testing.T) {
	scrambleRand := Mulberry32(424242)
	checks, failures := 0, 0
	seed := uint32(9000)
	for _, mode := range []string{"classic", "devil", "chaos", "dice", "items"} {
		for m := 0; m < 10; m++ {
			seed++
			levels := [4]int{(m) % 4, (m + 1) % 4, (m + 2) % 4, (m + 3) % 4}
			if m%2 == 0 {
				levels = [4]int{3, 3, 3, 3}
			}
			chars := [4]string{simChars[m%8], simChars[(m+3)%8], simChars[(m+5)%8], simChars[(m+6)%8]}
			syncSeed := seed * 31
			var shadow syncOutcome
			withSeed(seed, 1, func() {
				runSimMatch(t, mode, levels, chars, simHooks{
					beforeSync: func(st *TableState, now int64) {
						cp := cloneTable(st)
						scrambleHidden(cp, actingBotSeat(cp), scrambleRand)
						syncSeed++
						SetRng(Mulberry32(syncSeed))
						DirectorSync(cp, now)
						shadow = outcomeOf(cp)
						SetRng(Mulberry32(syncSeed))
					},
					afterSync: func(st *TableState, now int64) {
						checks++
						real := outcomeOf(st)
						if !reflect.DeepEqual(shadow, real) && failures < 3 {
							failures++
							t.Errorf("%s, phase %s, seat %d: the plan changed when hidden cards changed\n  with the real cards: %+v\n  with other cards:    %+v", mode, st.Phase, actingBotSeat(st), real.Plan, shadow.Plan)
						}
						SetRng(Mulberry32(syncSeed*7 + 3))
					},
				})
			})
		}
	}
	if checks < 2_000 {
		t.Fatalf("too few checks: %d", checks)
	}
}

func TestBotMemoryCountsOnlyWhatEveryoneSaw(t *testing.T) {
	var st *TableState
	withSeed(77, 1, func() {
		st = runSimMatch(t, "classic", [4]int{0, 1, 2, 3}, [4]string{"char_m1", "char_f1", "char_m2", "char_m3"}, simHooks{})
	})
	calls := 0
	for i := range st.Seats {
		s := &st.Seats[i]
		if s.CallsMade > s.CallOpps {
			t.Errorf("seat %d made %d calls out of %d chances", i, s.CallsMade, s.CallOpps)
		}
		calls += s.CallsMade
		if r := observedCallRate(s); r <= 0 || r >= 1 {
			t.Errorf("seat %d: observed call rate %v", i, r)
		}
	}
	if calls < 4 {
		t.Errorf("only %d calls were counted in a whole match", calls)
	}
}

// ---------------- Tables that must match the TypeScript side ----------------

func TestBotLinesMatchSharedI18n(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "shared", "i18n.ts"))
	if err != nil {
		t.Skipf("shared/i18n.ts is not next to the Go server here: %v", err)
	}
	src := string(raw)
	start := strings.Index(src, "botLines: {")
	if start < 0 {
		t.Fatalf("no botLines in shared/i18n.ts")
	}
	end := strings.Index(src[start:], "} as Record<string, string>")
	if end < 0 {
		t.Fatalf("botLines block in shared/i18n.ts has no end")
	}
	block := src[start : start+end]
	re := regexp.MustCompile(`(?m)^\s*([a-z0-9_]+):\s*'((?:[^'\\]|\\.)*)',?\s*$`)
	zh := map[string]string{}
	for _, m := range re.FindAllStringSubmatch(block, -1) {
		zh[m[1]] = m[2]
	}
	if len(zh) < 30 {
		t.Fatalf("parsed only %d lines from shared/i18n.ts", len(zh))
	}
	if !reflect.DeepEqual(zh, BotLinesZh) {
		for k, v := range zh {
			if BotLinesZh[k] != v {
				t.Errorf("line %s: shared/i18n.ts has %q, Go has %q", k, v, BotLinesZh[k])
			}
		}
		for k := range BotLinesZh {
			if _, ok := zh[k]; !ok {
				t.Errorf("line %s exists in Go and not in shared/i18n.ts", k)
			}
		}
	}
	keys := BotLineKeys()
	if len(keys) != len(BotLinesZh) {
		t.Errorf("%d line keys are used, %d have a text", len(keys), len(BotLinesZh))
	}
	for _, k := range keys {
		if BotLinesZh[k] == "" {
			t.Errorf("line %s is used and has no text", k)
		}
	}
}

func TestSeatActsMatchSharedProtocol(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "shared", "protocol.ts"))
	if err != nil {
		t.Skipf("shared/protocol.ts is not next to the Go server here: %v", err)
	}
	src := string(raw)
	start := strings.Index(src, "export const SEAT_ACTS = [")
	if start < 0 {
		t.Fatalf("no SEAT_ACTS in shared/protocol.ts")
	}
	end := strings.Index(src[start:], "] as const")
	if end < 0 {
		t.Fatalf("SEAT_ACTS in shared/protocol.ts has no end")
	}
	var names []string
	for _, m := range regexp.MustCompile(`'([a-z_]+)'`).FindAllStringSubmatch(src[start:start+end], -1) {
		names = append(names, m[1])
	}
	if !reflect.DeepEqual(names, SeatActs) {
		t.Errorf("act names differ\n  shared/protocol.ts: %v\n  Go:                 %v", names, SeatActs)
	}
	for _, a := range SeatActs {
		if _, ok := actBaseMs[a]; !ok {
			t.Errorf("act %s has no base length", a)
		}
	}
}

func TestActToPoseCoversEveryAct(t *testing.T) {
	for _, act := range SeatActs {
		f, ok := ActToPose(BotCue{Seat: 1, Kind: CueAct, Act: act, TargetSeat: 2, DurMs: 1000, Intensity: 0.5}, 123)
		if !ok {
			t.Errorf("no pose for act %s", act)
			continue
		}
		if f.Yaw < PoseYawMin || f.Yaw > PoseYawMax || f.Pitch < PosePitchMin || f.Pitch > PosePitchMax || f.Lean < PoseLeanMin || f.Lean > PoseLeanMax {
			t.Errorf("pose for %s is out of range: %+v", act, f)
		}
		if f.Seat != 1 || f.Ts != 123 {
			t.Errorf("pose for %s has seat %d, ts %d", act, f.Seat, f.Ts)
		}
	}
	peek, _ := ActToPose(BotCue{Seat: 0, Kind: CueAct, Act: "peek_neighbor", TargetSeat: 1}, 1)
	if peek.LookAtSeat == nil || *peek.LookAtSeat != 1 || peek.Lean < 0.3 {
		t.Errorf("a peek leans toward the neighbour: %+v", peek)
	}
	if _, ok := ActToPose(BotCue{Seat: 0, Kind: CueEmoji, Emoji: "🔥"}, 1); ok {
		t.Errorf("an emoji has no pose")
	}
	if act, target := PoseToAct(SeatPoseFrame{Seat: 2, Gesture: "stare", LookAtSeat: intPtr(0)}); act != "stare" || target != 0 {
		t.Errorf("PoseToAct(stare at 0) = %s, %d", act, target)
	}
	if act, target := PoseToAct(SeatPoseFrame{Seat: 2, Gesture: "none"}); act != "avert_gaze" || target != -1 {
		t.Errorf("PoseToAct(looking away) = %s, %d", act, target)
	}
}

// Once the last person is out the rest is fast-forwarded: the AI seats by WithoutPeoplePace, what has to be read by
// WithoutPeopleReading. The person's own last moment is shown at full length, and nothing changes while anyone is still in.
func TestRestIsQuickWithoutPeople(t *testing.T) {
	near := func(what string, got int64, want float64) {
		t.Helper()
		if math.Abs(float64(got)-want) > 2 {
			t.Errorf("%s: %d ms instead of %.0f", what, got, want)
		}
	}
	lost, quickMoves := 0, 0
	for _, mode := range []string{"classic", "devil", "chaos", "dice"} {
		for m := 0; m < 25; m++ {
			for _, people := range [][]int{{0}, {0, 2}} {
				levels := [4]int{0, 2, m % 4, 3}
				over, phaseAt := false, int64(0)
				withSeed(uint32(5000+m), 1, func() {
					runSimMatch(t, mode, levels, [4]string{"char_m1", "char_f1", "char_m2", "char_m3"}, simHooks{
						beforeSync: func(st *TableState, now int64) {
							if st.PhaseEnteredMs == phaseAt {
								return
							}
							phaseAt = st.PhaseEnteredMs
							alive := false
							for _, k := range people {
								alive = alive || st.Seats[k].Alive
							}
							own := !alive && !over
							if own {
								lost++
							}
							over = !alive
							read := 1.0
							if over && !own {
								read = WithoutPeopleReading
							}
							length := st.DeadlineMs - now
							switch st.Phase {
							case "reveal":
								near(mode+" reveal", length, RevealDelayMs*read)
							case "dice_reveal":
								near(mode+" count", length, DiceRevealDelayMs*read)
							case "phone_result":
								if st.PhoneResult.HitBomb {
									near(mode+" phone", length, PhoneBombDelayMs*read)
								} else {
									near(mode+" phone", length, PhoneSafeDelayMs*read)
								}
							case "playing":
								if st.LastPlay == nil && st.CurrentBid == nil {
									near(mode+" deal", length, RoundIntroMs*read+TurnTimeoutMs)
								}
							}
						},
						onMove: func(ev simMove) {
							if containsInt(people, ev.seat) || ev.isCall {
								return
							}
							lim, share := BotThinkLimits[ThinkPlay], 1.0
							if over {
								share = WithoutPeoplePace
								quickMoves++
							}
							// (thinkMs takes the whole deal off the first move of a round, of which only WithoutPeopleReading is there now)
							if t0 := float64(ev.thinkMs); t0 > lim.Max*share+2 || (t0 < lim.Min*share-2 && !(over && t0 >= lim.Min*share-RoundIntroMs*(1-WithoutPeopleReading)-2)) {
								t.Errorf("%s: a play after %d ms (person left: %v)", mode, ev.thinkMs, !over)
							}
						},
					}, people...)
				})
			}
		}
	}
	if lost < 60 || quickMoves < 300 {
		t.Errorf("too few cases: people lost %d times, %d quick moves", lost, quickMoves)
	}
}

func TestBotPaceSetting(t *testing.T) {
	cases := map[string]float64{"": 1, "abc": 1, "0": 1, "-3": 1, "0.2": 0.2, "1": 1, "99": BotPaceMax, "0.0001": BotPaceMin}
	for raw, want := range cases {
		if got := ParseBotPace(raw); got != want {
			t.Errorf("ParseBotPace(%q) = %v, want %v", raw, got, want)
		}
	}
	old := BotPace()
	defer SetBotPace(old)
	SetBotPace(0.5)
	if BotPace() != 0.5 {
		t.Errorf("BotPace() = %v after SetBotPace(0.5)", BotPace())
	}
}

// A human at the table: the director plans nothing for that seat, and a person who is slow gets
// at most one nag from one coworker.
func TestBotDirectorLeavesPeopleAlone(t *testing.T) {
	withSeed(31, 1, func() {
		uid := "u_test"
		slots := []types.RoomSlotInit{
			{UserID: &uid, Name: "Person", Bot: false, CharID: "char_m1", OutfitID: "outfit_m1_1"},
			{Name: "Bot1", Bot: true, Difficulty: 3, CharID: "char_f1", OutfitID: "outfit_f1_1"},
			{Name: "Bot2", Bot: true, Difficulty: 2, CharID: "char_m2", OutfitID: "outfit_m2_1"},
			{Name: "Bot3", Bot: true, Difficulty: 0, CharID: "char_f4", OutfitID: "outfit_f4_1"},
		}
		nags := 0
		for round := 0; round < 40; round++ {
			st := CreateTableState(types.RoomInit{RoomID: "t", IsPrivate: true, GameMode: "classic", AiDifficulty: 1, Slots: slots})
			st.Seats[0].Connected = true
			startNewRoundWithStarter(st, simStartMs, 0)
			engineDelay := st.BotThinkDelayMs
			DirectorSync(st, simStartMs)
			if DirectorPlan(st) != nil {
				t.Fatalf("the director planned a move for a person")
			}
			if st.BotThinkDelayMs != engineDelay {
				t.Fatalf("the director changed the think delay on a person's turn")
			}
			tableNags := 0
			for _, c := range st.Director.cues {
				if c.Seat == 0 {
					t.Fatalf("a cue was queued for the person's seat: %+v", c)
				}
				if c.Act == "tap_table" {
					tableNags++
					if c.TargetSeat != 0 {
						t.Fatalf("the nag is aimed at seat %d", c.TargetSeat)
					}
					if c.AtMs-simStartMs < 20_000 {
						t.Fatalf("the nag comes after only %d ms", c.AtMs-simStartMs)
					}
				}
			}
			if tableNags > 1 {
				t.Fatalf("%d coworkers nag at once", tableNags)
			}
			nags += tableNags
		}
		if nags == 0 {
			t.Errorf("nobody ever nags a slow person")
		}
	})
}

// A person who plays at once may hear about it, from a bot that has no part in it; one who takes their time does not.
func TestBotRemarkOnAQuickPlay(t *testing.T) {
	withSeed(47, 1, func() {
		for _, takes := range []int64{3_000, 8_000} {
			remarks := 0
			for round := 0; round < 60; round++ {
				st := newSimTable("classic", [4]int{1, 1, 2, 3}, [4]string{"char_m1", "char_f1", "char_m2", "char_f4"}, simStartMs, 0)
				startNewRoundWithStarter(st, simStartMs, 0)
				DirectorSync(st, simStartMs)
				now := simStartMs + RoundIntroMs + takes + int64(round)*37
				if err := ApplyPlayCards(st, 0, []int{0}, now); err != nil {
					t.Fatal(err)
				}
				DirectorSync(st, now)
				for _, c := range st.Director.cues {
					if !strings.HasPrefix(c.LineKey, "see_fast_") {
						continue
					}
					remarks++
					if c.Seat == 0 || c.Seat == st.TurnSeat {
						t.Fatalf("the remark comes from seat %d", c.Seat)
					}
				}
			}
			if quick := takes < BotFastPlayMs; (remarks > 5) != quick {
				t.Errorf("%d remarks on 60 plays after %d ms", remarks, takes)
			}
		}
	})
}

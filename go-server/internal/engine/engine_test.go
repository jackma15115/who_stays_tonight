package engine_test

import (
	"fmt"
	"math/rand"
	"testing"
	"time"

	"overtime-liars/go-server/internal/auth"
	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/db"
	"overtime-liars/go-server/internal/engine"
	"overtime-liars/go-server/internal/types"
)

func makeBotInit(roomID, mode string, diffs [4]int) types.RoomInit {
	used := make(map[string]bool)
	slots := make([]types.RoomSlotInit, 4)
	for i := 0; i < 4; i++ {
		slots[i] = catalog.MakeBotSlot(diffs[i], used, 0)
	}
	return types.RoomInit{
		RoomID:       roomID,
		IsPrivate:    false,
		GameMode:     mode,
		AiDifficulty: diffs[0],
		Slots:        slots,
	}
}

func TestCatalogParity(t *testing.T) {
	if len(catalog.Characters) != 8 {
		t.Fatalf("expected 8 characters, got %d", len(catalog.Characters))
	}
	if len(catalog.Outfits) != 40 {
		t.Fatalf("expected 40 outfits, got %d", len(catalog.Outfits))
	}
	if len(catalog.WorkApps) != 7 {
		t.Fatalf("expected 7 work apps, got %d", len(catalog.WorkApps))
	}
	if len(catalog.Regions) != 11 {
		t.Fatalf("expected 11 regions, got %d", len(catalog.Regions))
	}
	if !catalog.IsValidQuickEmoji("🔥") || catalog.IsValidQuickEmoji("🚫") {
		t.Fatalf("QuickEmojis validation mismatch")
	}

	used := make(map[string]bool)
	for i := 0; i < 4; i++ {
		slot := catalog.MakeBotSlot(i, used, 0)
		if !slot.Bot || slot.Difficulty != i || slot.CharID == "" || slot.OutfitID == "" {
			t.Fatalf("invalid bot slot: %+v", slot)
		}
	}
	if len(used) != 4 {
		t.Fatalf("expected 4 unique bot characters selected, got %d", len(used))
	}
}

func TestAuthWorkerCompatibility(t *testing.T) {
	secret := "worker-go-shared-secret"

	// 1. Exact byte-for-byte cross-language token vector signed by WebCrypto (worker/auth.ts)
	const workerSignedToken = "eyJrIjoidSIsInUiOiJ1X2RlYWRiZWVmMTIzNDU2NzgiLCJuIjoibGVvX2NydW5jaCIsImUiOjI1MDAwMDAwMDAwMDB9.6THUZ6ylWE8dt2DIzbSHcDTieNIi6RhdsXjQl4NAA6k"
	ut := auth.UserToken{
		K: "u",
		U: "u_deadbeef12345678",
		N: "leo_crunch",
		E: 2500000000000,
	}
	tok, err := auth.SignToken(secret, ut)
	if err != nil {
		t.Fatalf("SignToken user failed: %v", err)
	}
	if tok != workerSignedToken {
		t.Fatalf("SignToken byte mismatch with WebCrypto!\n  got:  %s\n  want: %s", tok, workerSignedToken)
	}
	verifiedUser, err := auth.VerifyUserToken(secret, workerSignedToken)
	if err != nil {
		t.Fatalf("VerifyUserToken failed on WebCrypto token: %v", err)
	}
	if verifiedUser.U != ut.U || verifiedUser.N != ut.N {
		t.Fatalf("decoded UserToken mismatch: %+v", verifiedUser)
	}
	if _, err := auth.VerifyRoomTicket(secret, tok); err == nil {
		t.Fatalf("user token must not verify as room ticket")
	}
	if _, err := auth.VerifyUserToken("wrong-secret", tok); err == nil {
		t.Fatalf("wrong secret must fail verification")
	}

	rt := auth.RoomTicket{
		K: "t",
		R: "m-11223344",
		U: ut.U,
		S: 2,
		J: auth.RandomHex(8),
		E: time.Now().UnixMilli() + auth.TicketTTLMs,
	}
	ticketStr, err := auth.SignToken(secret, rt)
	if err != nil {
		t.Fatalf("SignToken ticket failed: %v", err)
	}
	verifiedTicket, err := auth.VerifyRoomTicket(secret, ticketStr)
	if err != nil || verifiedTicket.S != 2 || verifiedTicket.R != rt.R {
		t.Fatalf("VerifyRoomTicket failed: %+v, err=%v", verifiedTicket, err)
	}

	// 2. Exact byte-for-byte PBKDF2-HMAC-SHA256 (100,000 iterations, RawURLEncoding) vector from WebCrypto
	const expectedWebCryptoHash = "U01jF4aCeRupxNOSho4YK22zo4VEeej3fb9dlXfoEKo"
	hash, salt := auth.HashPassword("password123", "00112233445566778899aabbccddeeff")
	if hash != expectedWebCryptoHash {
		t.Fatalf("PBKDF2 hash mismatch with WebCrypto!\n  got:  %s\n  want: %s", hash, expectedWebCryptoHash)
	}
	if !auth.VerifyPassword("password123", hash, salt) {
		t.Fatalf("VerifyPassword should succeed for matching password")
	}
	if auth.VerifyPassword("wrongpass", hash, salt) {
		t.Fatalf("VerifyPassword should reject wrong password")
	}
}

func TestSQLiteStoreCRUD(t *testing.T) {
	store, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	defer store.Close()

	// 1. Register & duplicate check
	uA, status, err := store.RegisterUser("alice_go", "password123", "zh", "AS-SE")
	if err != nil || status != 200 {
		t.Fatalf("RegisterUser A failed (%d): %v", status, err)
	}
	if uA.Coins != 300 || uA.RankPoints != 1000 || len(uA.UnlockedChars) != 2 {
		t.Fatalf("unexpected starter profile: %+v", uA)
	}
	if _, dupStatus, _ := store.RegisterUser("ALICE_GO", "password123", "en", "AS-SE"); dupStatus != 409 {
		t.Fatalf("expected 409 on case-insensitive duplicate username, got %d", dupStatus)
	}

	uB, status, err := store.RegisterUser("bob_go", "password123", "en", "EU-W")
	if err != nil || status != 200 {
		t.Fatalf("RegisterUser B failed (%d): %v", status, err)
	}

	// 2. Login & language update
	if _, badSt, _ := store.LoginUser("alice_go", "badpass", ""); badSt != 401 {
		t.Fatalf("expected 401 on bad password, got %d", badSt)
	}
	loggedA, stCode, err := store.LoginUser("alice_go", "password123", "AS-E")
	if err != nil || stCode != 200 || loggedA.Region != "AS-E" {
		t.Fatalf("LoginUser region update failed: %+v (%d, %v)", loggedA, stCode, err)
	}
	if err := store.UpdateLang(uA.ID, "en"); err != nil {
		t.Fatalf("UpdateLang failed: %v", err)
	}

	// 3. Match settlement (online 2P) -> coins & RP -> shop purchase & equip
	settlements, err := store.SettleMatch(
		"m-testroom1",
		"devil",
		&uA.ID,
		[]string{uA.ID, uB.ID},
		types.MatchSettleOptions{Mode: "online", MaxBotDifficulty: 2},
	)
	if err != nil {
		t.Fatalf("SettleMatch failed: %v", err)
	}
	if settlements[uA.ID].CoinsDelta != catalog.OnlineWinCoins || settlements[uB.ID].CoinsDelta != catalog.OnlinePlayCoins {
		t.Fatalf("unexpected settlements: %+v", settlements)
	}
	dupSettle, err := store.SettleMatch("m-testroom1", "devil", &uA.ID, []string{uA.ID, uB.ID}, types.MatchSettleOptions{})
	if err != nil || len(dupSettle) != 0 {
		t.Fatalf("SettleMatch should be idempotent, got %+v, err=%v", dupSettle, err)
	}

	afterBuy, buySt, err := store.BuyCatalogItem(uA.ID, "outfit_m1_2")
	if err != nil || buySt != 200 || afterBuy.Coins != 150 {
		t.Fatalf("BuyCatalogItem failed (%d): %+v, err=%v", buySt, afterBuy, err)
	}
	afterEquip, eqSt, err := store.EquipLoadout(uA.ID, "char_m1", "outfit_m1_2")
	if err != nil || eqSt != 200 || afterEquip.EquippedOutfitID != "outfit_m1_2" {
		t.Fatalf("EquipLoadout failed (%d): %+v, err=%v", eqSt, afterEquip, err)
	}

	// 4. Leaderboard & Recent Matches
	lb, err := store.GetLeaderboard("global", "AS-E", uA.ID)
	if err != nil || len(lb.Entries) != 2 || lb.MyRank == nil || *lb.MyRank != 1 {
		t.Fatalf("GetLeaderboard unexpected: %+v, err=%v", lb, err)
	}
	recentB, err := store.GetRecentMatches(uB.ID, 10)
	if err != nil || len(recentB) != 1 || recentB[0].Won {
		t.Fatalf("GetRecentMatches for loser B unexpected: %+v, err=%v", recentB, err)
	}

	// 5. Friends & Room Invites
	if _, _, invSt, _ := store.CreateRoomInvite(uA.ID, uB.ID, "c-ABCDEF", "ABCDEF", "chaos"); invSt != 403 {
		t.Fatalf("expected 403 inviting non-friend, got %d", invSt)
	}
	fStatus, fCode, err := store.SendFriendRequest(uA.ID, "bob_go")
	if err != nil || fCode != 200 || fStatus != "pending" {
		t.Fatalf("SendFriendRequest failed: %s %d %v", fStatus, fCode, err)
	}
	if rCode, rErr := store.RespondFriendRequest(uB.ID, uA.ID, true); rErr != nil || rCode != 200 {
		t.Fatalf("RespondFriendRequest failed: %d %v", rCode, rErr)
	}
	invID, _, invSt, err := store.CreateRoomInvite(uA.ID, uB.ID, "c-ABCDEF", "ABCDEF", "chaos")
	if err != nil || invSt != 200 || invID == "" {
		t.Fatalf("CreateRoomInvite failed: %d %v", invSt, err)
	}
	fiB, err := store.GetFriendsAndInvites(uB.ID)
	if err != nil || len(fiB.Friends) != 1 || len(fiB.RoomInvites) != 1 {
		t.Fatalf("GetFriendsAndInvites unexpected: %+v, err=%v", fiB, err)
	}
	if err := store.DismissRoomInvite(uB.ID, invID); err != nil {
		t.Fatalf("DismissRoomInvite failed: %v", err)
	}
	if err := store.RemoveFriend(uA.ID, uB.ID); err != nil {
		t.Fatalf("RemoveFriend failed: %v", err)
	}
}

func TestEngineDeterministicEdgeCases(t *testing.T) {
	now := int64(1_000_000)

	// 1. DEVIL solo play enforcement & 3-victim P0 bomb punishQueue
	stDevil := engine.CreateTableState(makeBotInit("devil_unit", "devil", [4]int{2, 2, 2, 2}))
	stDevil.TurnSeat = 0
	stDevil.Seats[0].Hand = []string{"DEVIL", "PRD", "DDL", "REPORT", "PRD"}
	stDevil.Seats[0].HandCount = 5
	if err := engine.ApplyPlayCards(stDevil, 0, []int{0, 1}, now); err == nil {
		t.Fatalf("DEVIL played with another card must return error")
	}
	if err := engine.ApplyPlayCards(stDevil, 0, []int{0}, now); err != nil {
		t.Fatalf("DEVIL played solo must succeed: %v", err)
	}
	if err := engine.ApplyCallLiar(stDevil, 1, now+100, false); err != nil {
		t.Fatalf("ApplyCallLiar on DEVIL failed: %v", err)
	}
	engine.AdvancePhaseIfDue(stDevil, stDevil.DeadlineMs)
	checks := 0
	for stDevil.Phase == "phone_check" {
		v := *stDevil.PunishedSeat
		if err := engine.ApplyPhoneCheck(stDevil, v, stDevil.Seats[v].BombApp, now+5000); err != nil {
			t.Fatalf("ApplyPhoneCheck failed: %v", err)
		}
		checks++
		engine.AdvancePhaseIfDue(stDevil, stDevil.DeadlineMs)
	}
	if checks != 3 || stDevil.Phase != "ended" || stDevil.WinnerSeat == nil || *stDevil.WinnerSeat != 0 {
		t.Fatalf("DEVIL 3-bomb wipeout failed: checks=%d phase=%s winner=%v", checks, stDevil.Phase, stDevil.WinnerSeat)
	}

	// 2. CHAOS final-2 simultaneous P0 bomb wipeout deterministic winner
	stChaos := engine.CreateTableState(makeBotInit("chaos_unit", "chaos", [4]int{3, 3, 3, 3}))
	stChaos.Seats[0].Alive = false
	stChaos.Seats[0].Hand = nil
	stChaos.Seats[2].Alive = false
	stChaos.Seats[2].Hand = nil
	stChaos.TurnSeat = 1
	stChaos.Seats[1].Hand = []string{"CHAOS", "PRD"}
	stChaos.Seats[3].Hand = []string{"PRD", "DDL"}
	if err := engine.ApplyPlayCards(stChaos, 1, []int{0}, now); err != nil {
		t.Fatalf("CHAOS play failed: %v", err)
	}
	if err := engine.ApplyCallLiar(stChaos, 3, now+100, false); err != nil {
		t.Fatalf("CHAOS call liar failed: %v", err)
	}
	engine.AdvancePhaseIfDue(stChaos, stChaos.DeadlineMs)
	chaosChecks := 0
	for stChaos.Phase == "phone_check" {
		v := *stChaos.PunishedSeat
		if err := engine.ApplyPhoneCheck(stChaos, v, stChaos.Seats[v].BombApp, now+5000); err != nil {
			t.Fatalf("CHAOS phone check failed: %v", err)
		}
		chaosChecks++
		engine.AdvancePhaseIfDue(stChaos, stChaos.DeadlineMs)
	}
	if chaosChecks != 2 || stChaos.Phase != "ended" || stChaos.WinnerSeat == nil || *stChaos.WinnerSeat != 1 {
		t.Fatalf("CHAOS simultaneous final-2 wipeout failed: checks=%d phase=%s winner=%v", chaosChecks, stChaos.Phase, stChaos.WinnerSeat)
	}
	if len(engine.AliveSeatIndices(stChaos)) != 1 {
		t.Fatalf("expected exactly 1 alive survivor after deterministic tie-break")
	}

	// 3. Dice wildcard 1s + Spot-On multi-elimination
	stDice := engine.CreateTableState(makeBotInit("dice_unit", "dice", [4]int{1, 1, 1, 1}))
	stDice.Seats[0].Dice = []int{1, 1, 4, 2, 3}
	stDice.Seats[1].Dice = []int{4, 5, 6, 2, 3}
	stDice.Seats[2].Dice = []int{1, 2, 2, 5, 6}
	stDice.Seats[3].Dice = []int{2, 3, 5, 6, 6}
	stDice.Seats[0].EnergyDrinks = 1
	stDice.Seats[2].EnergyDrinks = 1
	stDice.Seats[3].EnergyDrinks = 1
	stDice.TurnSeat = 0
	if err := engine.ApplyDiceBid(stDice, 0, 5, 4, now); err != nil {
		t.Fatalf("ApplyDiceBid failed: %v", err)
	}
	if err := engine.ApplyDiceCall(stDice, 1, "spot_on", now+100); err != nil {
		t.Fatalf("ApplyDiceCall spot_on failed: %v", err)
	}
	engine.AdvancePhaseIfDue(stDice, stDice.DeadlineMs)
	if stDice.Phase != "ended" || stDice.WinnerSeat == nil || *stDice.WinnerSeat != 1 {
		t.Fatalf("Dice Spot-On triple elimination failed: phase=%s winner=%v", stDice.Phase, stDice.WinnerSeat)
	}
}

// A wrong spot-on: only the caller drinks, is out at their last can, and the match goes on without them.
func TestDiceWrongSpotOn(t *testing.T) {
	st := engine.CreateTableState(makeBotInit("dice_wrong_spot_on", "dice", [4]int{1, 1, 1, 1}))
	now := int64(4_000_000)
	// (five 4s lie there: one too few said, then one too many)
	for i, said := range []int{4, 6} {
		st.Seats[0].Dice = []int{1, 1, 4, 2, 3}
		st.Seats[1].Dice = []int{4, 5, 6, 2, 3}
		st.Seats[2].Dice = []int{1, 2, 2, 5, 6}
		st.Seats[3].Dice = []int{2, 3, 5, 6, 6}
		st.TurnSeat = 0
		at := now + int64(i)*60_000
		round := st.Round
		if err := engine.ApplyDiceBid(st, 0, said, 4, at); err != nil {
			t.Fatalf("bid of %d failed: %v", said, err)
		}
		if err := engine.ApplyDiceCall(st, 1, "spot_on", at+100); err != nil {
			t.Fatalf("call on %d failed: %v", said, err)
		}
		if got := st.DiceReveal.PunishedSeats; len(got) != 1 || got[0] != 1 || st.DiceReveal.ActualCount != 5 {
			t.Fatalf("a wrong spot-on must cost the caller alone: punished=%v count=%d", got, st.DiceReveal.ActualCount)
		}
		if st.Seats[1].EnergyDrinks != i+1 || st.Seats[1].Alive != (i == 0) {
			t.Fatalf("after %d wrong calls: drinks=%d alive=%v", i+1, st.Seats[1].EnergyDrinks, st.Seats[1].Alive)
		}
		engine.AdvancePhaseIfDue(st, st.DeadlineMs)
		if st.Phase != "playing" || st.Round != round+1 || st.CurrentBid != nil || !st.Seats[st.TurnSeat].Alive {
			t.Fatalf("the match must go on: phase=%s round=%d bid=%v turn=%d", st.Phase, st.Round, st.CurrentBid, st.TurnSeat)
		}
	}
}

// The time to choose a target runs out on a person: after the grace somebody else is chosen for them, and that one checks.
func TestChaosChoiceRunsOut(t *testing.T) {
	init := makeBotInit("chaos_slow_chooser", "chaos", [4]int{1, 1, 1, 1})
	st := engine.CreateTableState(init)
	now := int64(5_000_000)
	st.TurnSeat = 0
	st.Seats[0].Bot = false
	st.Seats[0].Connected = true
	st.Seats[0].Hand = []string{"MASTER", "PRD", "DDL"}
	st.Seats[0].HandCount = 3
	if err := engine.ApplyPlayCards(st, 0, []int{0}, now); err != nil {
		t.Fatalf("MASTER play failed: %v", err)
	}
	if err := engine.ApplyCallLiar(st, 1, now+100, false); err != nil {
		t.Fatalf("call on MASTER failed: %v", err)
	}
	engine.AdvancePhaseIfDue(st, st.DeadlineMs)
	if st.Phase != "choose_target" || st.ChooserSeat == nil || *st.ChooserSeat != 0 {
		t.Fatalf("expected seat 0 to choose: phase=%s chooser=%v", st.Phase, st.ChooserSeat)
	}
	due := st.DeadlineMs
	for _, early := range []int64{due - 1, due + 1} {
		if engine.AdvancePhaseIfDue(st, early) || engine.StepBotIfDue(st, early) || st.Phase != "choose_target" {
			t.Fatalf("chosen for them too early (%d ms from the deadline)", early-due)
		}
	}
	late := due + engine.LatencyGraceMs
	if wake := engine.NextWakeupMs(st, due); wake <= 0 || wake > late {
		t.Fatalf("nothing wakes the room when the time is up: wake=%d late=%d", wake, late)
	}
	if !engine.AdvancePhaseIfDue(st, late) || st.Phase != "phone_check" || st.PunishedSeat == nil || *st.PunishedSeat == 0 || !st.Seats[*st.PunishedSeat].Alive {
		t.Fatalf("nobody was chosen: phase=%s punished=%v", st.Phase, st.PunishedSeat)
	}
	if err := engine.ApplyPickTarget(st, 0, 1, late+50); err == nil {
		t.Fatalf("a choice that comes too late must not count")
	}
}

func runSimulatedBotMatch(t *testing.T, roomID, mode string, diffs [4]int) int {
	t.Helper()
	st := engine.CreateTableState(makeBotInit(roomID, mode, diffs))
	now := time.Now().UnixMilli()
	steps := 0

	for st.Phase != "ended" && steps < 500 {
		steps++
		wakeup := engine.NextWakeupMs(st, now)
		if wakeup > now {
			now = wakeup
		} else {
			now += 200
		}
		progressed := engine.AdvancePhaseIfDue(st, now)
		if engine.StepBotIfDue(st, now) {
			progressed = true
		}
		if !progressed {
			now += 1000
		}
	}

	if steps >= 500 || st.Phase != "ended" || st.WinnerSeat == nil {
		t.Fatalf("[%s] failed to terminate in <500 steps: steps=%d phase=%s winner=%v", roomID, steps, st.Phase, st.WinnerSeat)
	}
	alive := engine.AliveSeatIndices(st)
	if len(alive) != 1 || alive[0] != *st.WinnerSeat {
		t.Fatalf("[%s] expected 1 alive winner=%d, got alive=%v", roomID, *st.WinnerSeat, alive)
	}
	pub := engine.ToPublicState(st)
	if pub.WinnerSeat == nil || *pub.WinnerSeat != *st.WinnerSeat {
		t.Fatalf("[%s] ToPublicState winner mismatch", roomID)
	}
	hand, dice := engine.PersonalView(st, 0)
	if hand == nil || dice == nil {
		t.Fatalf("PersonalView must return non-nil slices")
	}
	return *st.WinnerSeat
}

func TestEngine400MatchStressAndMonotonicAI(t *testing.T) {
	rand.Seed(20261217)
	modes := []string{"classic", "devil", "chaos", "dice"}
	presets := [][4]int{
		{0, 0, 0, 0},
		{1, 1, 1, 1},
		{2, 2, 2, 2},
		{3, 3, 3, 3},
		{0, 1, 2, 3},
	}

	// 1. 400-Match Stress Test (100 per mode)
	for _, mode := range modes {
		for i := 0; i < 100; i++ {
			diffs := presets[i%len(presets)]
			runSimulatedBotMatch(t, fmt.Sprintf("stress_%s_%d", mode, i), mode, diffs)
		}
	}

	// 2. Shuffled-Seat 4-Way Mixed-Difficulty Monotonicity Check (1,000 matches per mode = 4,000 total)
	const ladderPerMode = 1000
	for _, mode := range modes {
		var winsByDiff [4]int
		for i := 0; i < ladderPerMode; i++ {
			perm := rand.Perm(4)
			var diffs [4]int
			for s := 0; s < 4; s++ {
				diffs[s] = perm[s]
			}
			winSeat := runSimulatedBotMatch(t, fmt.Sprintf("ladder_%s_%d", mode, i), mode, diffs)
			winsByDiff[diffs[winSeat]]++
		}
		t.Logf("Ladder [%s] (%d matches): Diff0=%d (%.1f%%) Diff1=%d (%.1f%%) Diff2=%d (%.1f%%) Diff3=%d (%.1f%%)",
			mode, ladderPerMode,
			winsByDiff[0], float64(winsByDiff[0])/10.0,
			winsByDiff[1], float64(winsByDiff[1])/10.0,
			winsByDiff[2], float64(winsByDiff[2])/10.0,
			winsByDiff[3], float64(winsByDiff[3])/10.0,
		)
		if !(winsByDiff[0] < winsByDiff[1] && winsByDiff[1] < winsByDiff[2] && winsByDiff[2] < winsByDiff[3]) {
			t.Fatalf("Ladder [%s] violated strict monotonicity: %v", mode, winsByDiff)
		}
	}
}

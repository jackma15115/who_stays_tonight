package catalog

import (
	"strings"
	"testing"

	"overtime-liars/go-server/internal/types"
)

// AI players: half of them in their usual clothes, the rest in one of three with equal chance, two at most at a table.
func TestBotOutfits(t *testing.T) {
	const tables = 6000
	first := map[string]int{}
	perTable := map[int]int{}
	for n := 0; n < tables; n++ {
		used := map[string]bool{"char_m1": true}
		slots := []types.RoomSlotInit{{CharID: "char_m1", OutfitID: "outfit_m1_5"}} // a dressed-up person does not count
		for len(slots) < TableSize {
			bot := MakeBotSlot(1, used, CountDressedBots(slots))
			if !strings.HasPrefix(bot.OutfitID, "outfit_"+strings.TrimPrefix(bot.CharID, "char_")+"_") {
				t.Fatalf("%s wears %s", bot.CharID, bot.OutfitID)
			}
			if len(slots) == 1 {
				first[bot.OutfitID[strings.LastIndex(bot.OutfitID, "_")+1:]]++
			}
			slots = append(slots, bot)
		}
		perTable[CountDressedBots(slots)]++
	}
	if perTable[3] != 0 || perTable[0] == 0 || perTable[1] == 0 || perTable[2] == 0 {
		t.Fatalf("dressed-up AI players per table: %v", perTable)
	}
	want := map[string]float64{"1": 0.5, "2": 1.0 / 6, "4": 1.0 / 6, "5": 1.0 / 6}
	for slot, share := range want {
		if got := float64(first[slot]) / tables; got < share-0.03 || got > share+0.03 {
			t.Fatalf("slot %s: share %.3f, want about %.3f (%v)", slot, got, share, first)
		}
	}
	if len(first) != len(want) {
		t.Fatalf("unexpected slots: %v", first)
	}
}

package engine

import (
	"math"
	"math/rand"
)

const (
	PoseYawMin   = -1.35
	PoseYawMax   = 1.35
	PosePitchMin = -0.65
	PosePitchMax = 0.55
	PoseLeanMin  = -0.25
	PoseLeanMax  = 0.45
)

type BotPoseEvent string

const (
	PoseEventAfterPlay     BotPoseEvent = "after_play"
	PoseEventUnderScrutiny BotPoseEvent = "under_scrutiny"
	PoseEventDecidingTurn  BotPoseEvent = "deciding_turn"
	PoseEventPreCallLiar   BotPoseEvent = "pre_call_liar"
	PoseEventStaredAt      BotPoseEvent = "stared_at"
	PoseEventIdleScan      BotPoseEvent = "idle_scan"
)

type SeatPoseFrame struct {
	Seat       int     `json:"seat"`
	Yaw        float64 `json:"yaw"`
	Pitch      float64 `json:"pitch"`
	Lean       float64 `json:"lean"`
	Gesture    string  `json:"gesture"`
	LookAtSeat *int    `json:"lookAtSeat"`
	Ts         int64   `json:"ts"`
}

type BotPoseContext struct {
	BotSeat     int
	Difficulty  int
	Event       BotPoseEvent
	IsBluff     bool
	HasTrapCard bool
	TargetSeat  *int
	StarerSeat  *int
	DangerRatio float64
}

func poseClamp(v, minV, maxV float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	if v < minV {
		return minV
	}
	if v > maxV {
		return maxV
	}
	return v
}

func poseRound3(v float64) float64 {
	return math.Round(v*1000) / 1000
}

func poseJitter(amp float64) float64 {
	return (rand.Float64()*2 - 1) * amp
}

func IsValidPoseGesture(g string) bool {
	switch g {
	case "none", "nod", "shake", "stare", "shrug", "taunt":
		return true
	default:
		return false
	}
}

func SanitizeIncomingPose(
	seat int,
	yawPtr, pitchPtr, leanPtr *float64,
	gesture string,
	lookAtPtr *int,
	seatCount int,
	ts int64,
) SeatPoseFrame {
	yaw := 0.0
	if yawPtr != nil {
		yaw = poseRound3(poseClamp(*yawPtr, PoseYawMin, PoseYawMax))
	}
	pitch := 0.0
	if pitchPtr != nil {
		pitch = poseRound3(poseClamp(*pitchPtr, PosePitchMin, PosePitchMax))
	}
	lean := 0.0
	if leanPtr != nil {
		lean = poseRound3(poseClamp(*leanPtr, PoseLeanMin, PoseLeanMax))
	}
	gest := "none"
	if IsValidPoseGesture(gesture) {
		gest = gesture
	}

	maxSeats := seatCount
	if maxSeats < 4 {
		maxSeats = 4
	}
	var lookAt *int
	if lookAtPtr != nil {
		n := *lookAtPtr
		if n >= 0 && n < maxSeats && n != seat {
			lookAt = intPtr(n)
		}
	}

	return SeatPoseFrame{
		Seat:       seat,
		Yaw:        yaw,
		Pitch:      pitch,
		Lean:       lean,
		Gesture:    gest,
		LookAtSeat: lookAt,
		Ts:         ts,
	}
}

// SeatRelativeLookYaw computes horizontal head yaw (in radians) for fromSeat to look toward toSeat
// around the 4-seat clockwise table (+0.82 clockwise left, 0.0 across, -0.82 counter-clockwise right).
func SeatRelativeLookYaw(fromSeat int, toSeat *int) float64 {
	if toSeat == nil || *toSeat == fromSeat {
		return 0
	}
	rel := ((*toSeat - fromSeat) % 4 + 4) % 4
	switch rel {
	case 1:
		return 0.82
	case 3:
		return -0.82
	default:
		return 0
	}
}

func poseAvertYawFrom(fromSeat int, avoidSeat *int) float64 {
	baseMag := 0.96 + rand.Float64()*0.22
	if avoidSeat == nil || *avoidSeat == fromSeat {
		if rand.Float64() < 0.5 {
			return -baseMag
		}
		return baseMag
	}
	toward := SeatRelativeLookYaw(fromSeat, avoidSeat)
	if toward > 0.1 {
		return -baseMag
	}
	if toward < -0.1 {
		return baseMag
	}
	if rand.Float64() < 0.5 {
		return -baseMag
	}
	return baseMag
}

// InspectBotSeatPsychState authoritatively inspects hidden server-side cards/dice for botSeat
// so the AI Psychological Behavior Tree reflects genuine bluffs and DEVIL/MASTER traps without
// exposing hidden cards or dice to any client.
func InspectBotSeatPsychState(st *TableState, botSeat int) (isBluff bool, hasTrapCard bool, dangerRatio float64) {
	if st == nil || botSeat < 0 || botSeat >= len(st.Seats) {
		return false, false, 0
	}
	seat := &st.Seats[botSeat]

	if st.GameMode == "dice" {
		dangerRatio = poseClamp(float64(seat.EnergyDrinks)/2.0, 0, 1)
		if st.CurrentBid != nil && st.CurrentBid.Seat == botSeat {
			bid := st.CurrentBid
			ownMatches := 0
			for _, d := range seat.Dice {
				if d == bid.Face || d == 1 {
					ownMatches++
				}
			}
			otherDice := 0
			for i := range st.Seats {
				if st.Seats[i].Alive && i != botSeat {
					otherDice += len(st.Seats[i].Dice)
				}
			}
			prob := 1.0 / 3.0
			if bid.Face == 1 {
				prob = 1.0 / 6.0
			}
			expected := float64(ownMatches) + float64(otherDice)*prob
			isBluff = ownMatches == 0 || float64(bid.Quantity) > expected+0.35
		} else if st.CurrentBid != nil {
			face := st.CurrentBid.Face
			ownMatches := 0
			for _, d := range seat.Dice {
				if d == face || d == 1 {
					ownMatches++
				}
			}
			isBluff = len(seat.Dice) > 0 && ownMatches == 0
		}
		return isBluff, false, dangerRatio
	}

	dangerRatio = poseClamp(float64(len(seat.CheckedApps))/6.0, 0, 1)
	if st.LastPlay != nil && st.LastPlay.Seat == botSeat {
		hasChaos := false
		nonTruth := false
		for _, c := range st.LastPlay.Cards {
			if c == "DEVIL" || c == "MASTER" {
				hasTrapCard = true
			}
			if c == "CHAOS" {
				hasChaos = true
			}
			if c != st.TargetCard && c != "JOKER" {
				nonTruth = true
			}
		}
		isBluff = !hasTrapCard && !hasChaos && nonTruth
		return isBluff, hasTrapCard, dangerRatio
	}

	hasTruth := false
	for _, c := range seat.Hand {
		if c == "DEVIL" || c == "MASTER" {
			hasTrapCard = true
		}
		if c == st.TargetCard || c == "JOKER" || c == "CHAOS" {
			hasTruth = true
		}
	}
	isBluff = len(seat.Hand) > 0 && !hasTruth && !hasTrapCard
	return isBluff, hasTrapCard, dangerRatio
}

// EvaluateBotPoseBT evaluates the 4-Difficulty Semi-Random AI Psychological Behavior Tree
// (100% isomorphic to shared/poseBehaviorTree.ts).
func EvaluateBotPoseBT(ctx BotPoseContext, ts int64) SeatPoseFrame {
	botSeat := ctx.BotSeat
	diff := ctx.Difficulty
	if diff < 0 {
		diff = 0
	} else if diff > 3 {
		diff = 3
	}
	danger := poseClamp(ctx.DangerRatio, 0, 1)

	var focusTarget *int
	if ctx.TargetSeat != nil && *ctx.TargetSeat != botSeat {
		focusTarget = intPtr(*ctx.TargetSeat)
	}
	starer := focusTarget
	if ctx.StarerSeat != nil && *ctx.StarerSeat != botSeat {
		starer = intPtr(*ctx.StarerSeat)
	}

	yaw := 0.0
	pitch := 0.0
	lean := 0.0
	gesture := "none"
	var lookAtSeat *int

	r := rand.Float64()

	switch diff {
	case 0:
		// Lv.1 (呆萌实习生 / Intern): ~82% leaky micro-expression tells
		switch ctx.Event {
		case PoseEventStaredAt:
			if ctx.IsBluff {
				if r < 0.85 {
					yaw = poseAvertYawFrom(botSeat, starer)
					pitch = -0.36 - 0.08*danger
					lean = -0.18
					gesture = "shake"
					lookAtSeat = nil
				} else {
					yaw = poseJitter(0.12)
					pitch = -0.32
					lean = -0.10
					gesture = "shrug"
					lookAtSeat = nil
				}
			} else {
				lookAtSeat = starer
				yaw = SeatRelativeLookYaw(botSeat, starer) + poseJitter(0.05)
				pitch = 0.05
				lean = 0.24
				gesture = "nod"
			}
		case PoseEventAfterPlay, PoseEventUnderScrutiny:
			if ctx.IsBluff {
				if r < 0.82 {
					yaw = poseAvertYawFrom(botSeat, focusTarget)
					pitch = -0.34 - 0.08*danger
					lean = -0.15
					if rand.Float64() < 0.55 {
						gesture = "shake"
					} else {
						gesture = "shrug"
					}
					lookAtSeat = nil
				} else {
					yaw = poseJitter(0.14)
					pitch = -0.18
					lean = -0.04
					gesture = "none"
					lookAtSeat = nil
				}
			} else {
				lookAtSeat = focusTarget
				yaw = SeatRelativeLookYaw(botSeat, focusTarget) + poseJitter(0.05)
				pitch = 0.04
				lean = 0.22
				gesture = "nod"
			}
		case PoseEventPreCallLiar:
			lookAtSeat = focusTarget
			yaw = SeatRelativeLookYaw(botSeat, focusTarget)
			pitch = 0.02
			lean = 0.28
			gesture = "shake"
		default:
			yaw = poseJitter(0.38)
			pitch = -0.24 - 0.10*danger
			lean = -0.06
			if ctx.IsBluff && r < 0.45 {
				gesture = "shrug"
			} else {
				gesture = "none"
			}
			lookAtSeat = nil
		}

	case 1:
		// Lv.2 (普通社畜 / Regular): 52% leaky tells, 15% bluff composure, 33% table center
		switch ctx.Event {
		case PoseEventStaredAt:
			if ctx.IsBluff && r < 0.52 {
				yaw = poseAvertYawFrom(botSeat, starer) * 0.55
				pitch = -0.22 - 0.06*danger
				lean = -0.08
				if rand.Float64() < 0.45 {
					gesture = "shrug"
				}
				lookAtSeat = nil
			} else if r < 0.78 {
				lookAtSeat = starer
				yaw = SeatRelativeLookYaw(botSeat, starer) + poseJitter(0.06)
				pitch = -0.03
				lean = 0.06
				if rand.Float64() < 0.35 {
					gesture = "shrug"
				}
			} else {
				yaw = poseJitter(0.18)
				pitch = -0.18
				lean = 0
				gesture = "none"
				lookAtSeat = nil
			}
		case PoseEventAfterPlay, PoseEventUnderScrutiny:
			if ctx.IsBluff {
				if r < 0.52 {
					yaw = poseAvertYawFrom(botSeat, focusTarget) * 0.52
					pitch = -0.18 - 0.06*danger
					lean = -0.06
					if rand.Float64() < 0.40 {
						gesture = "shrug"
					}
					lookAtSeat = nil
				} else if r < 0.67 {
					lookAtSeat = focusTarget
					yaw = SeatRelativeLookYaw(botSeat, focusTarget) + poseJitter(0.05)
					pitch = 0.01
					lean = 0.10
					gesture = "nod"
				} else {
					yaw = poseJitter(0.14)
					pitch = -0.22
					lean = 0
					gesture = "none"
					lookAtSeat = nil
				}
			} else if r < 0.58 {
				lookAtSeat = focusTarget
				yaw = SeatRelativeLookYaw(botSeat, focusTarget) + poseJitter(0.05)
				pitch = -0.02
				lean = 0.12
				if rand.Float64() < 0.45 {
					gesture = "nod"
				}
			} else {
				yaw = poseJitter(0.14)
				pitch = -0.20
				lean = 0.02
				gesture = "none"
				lookAtSeat = nil
			}
		case PoseEventPreCallLiar:
			lookAtSeat = focusTarget
			yaw = SeatRelativeLookYaw(botSeat, focusTarget)
			pitch = 0
			lean = 0.24
			gesture = "shake"
		default:
			if r < 0.35 && focusTarget != nil {
				lookAtSeat = focusTarget
				yaw = SeatRelativeLookYaw(botSeat, lookAtSeat) + poseJitter(0.06)
			} else {
				lookAtSeat = nil
				yaw = poseJitter(0.25)
			}
			pitch = -0.16 - 0.06*danger
			lean = 0.02
			gesture = "none"
		}

	case 2:
		// Lv.3 (老油条组长 / Senior Lead): Reverse-tell DEVIL/MASTER trap baiting + forward stare intimidation
		trapBaitEvent := ctx.Event == PoseEventAfterPlay || ctx.Event == PoseEventUnderScrutiny || ctx.Event == PoseEventStaredAt
		if ctx.HasTrapCard && trapBaitEvent && r < 0.65 {
			avoid := starer
			if avoid == nil {
				avoid = focusTarget
			}
			yaw = poseAvertYawFrom(botSeat, avoid) * 0.96
			pitch = -0.30
			lean = -0.12
			if rand.Float64() < 0.65 {
				gesture = "shake"
			} else {
				gesture = "shrug"
			}
			lookAtSeat = nil
		} else if ctx.Event == PoseEventPreCallLiar {
			lookAtSeat = focusTarget
			yaw = SeatRelativeLookYaw(botSeat, focusTarget)
			pitch = -0.03
			lean = 0.36
			if r < 0.55 {
				gesture = "stare"
			} else {
				gesture = "shake"
			}
		} else if trapBaitEvent {
			target := focusTarget
			if ctx.Event == PoseEventStaredAt {
				target = starer
			}
			lookAtSeat = target
			if r < 0.60 {
				yaw = SeatRelativeLookYaw(botSeat, target)
				pitch = -0.04
				lean = 0.38
				gesture = "stare"
			} else {
				yaw = SeatRelativeLookYaw(botSeat, target) + poseJitter(0.05)
				pitch = -0.08
				lean = 0.12
				if rand.Float64() < 0.30 {
					gesture = "nod"
				}
			}
		} else {
			lookAtSeat = focusTarget
			yaw = SeatRelativeLookYaw(botSeat, focusTarget) + poseJitter(0.08)
			pitch = -0.08
			lean = 0.14
			gesture = "none"
		}

	default:
		// Lv.4 (职场老狐狸总监 / Ruthless Director): Anti-recon micro-expression master
		if ctx.Event == PoseEventStaredAt {
			lookAtSeat = starer
			yaw = SeatRelativeLookYaw(botSeat, starer)
			pitch = 0.04
			lean = 0.42
			if r < 0.58 {
				gesture = "taunt"
			} else {
				gesture = "nod"
			}
		} else if ctx.Event == PoseEventPreCallLiar {
			lookAtSeat = focusTarget
			yaw = SeatRelativeLookYaw(botSeat, focusTarget)
			pitch = 0.02
			lean = 0.35
			if r < 0.50 {
				gesture = "shake"
			} else {
				gesture = "taunt"
			}
		} else if r < 0.45 {
			// 45% Ice-Cold Poker Scan
			if rand.Float64() < 0.5 && focusTarget != nil {
				lookAtSeat = focusTarget
				yaw = SeatRelativeLookYaw(botSeat, lookAtSeat)
			} else {
				lookAtSeat = nil
				yaw = poseJitter(0.12)
			}
			pitch = -0.05
			lean = 0.08
			gesture = "none"
		} else if r < 0.80 {
			// 35% Reverse-Psychology Manipulation
			if ctx.IsBluff && !ctx.HasTrapCard {
				lookAtSeat = focusTarget
				yaw = SeatRelativeLookYaw(botSeat, focusTarget)
				pitch = 0.03
				lean = 0.21
				gesture = "nod"
			} else {
				yaw = poseAvertYawFrom(botSeat, focusTarget) * 0.62
				pitch = -0.22
				lean = -0.08
				gesture = "shrug"
				lookAtSeat = nil
			}
		} else {
			// 20% Dominance Pressure
			lookAtSeat = focusTarget
			yaw = SeatRelativeLookYaw(botSeat, focusTarget)
			pitch = -0.02
			lean = 0.40
			if rand.Float64() < 0.5 {
				gesture = "stare"
			} else {
				gesture = "taunt"
			}
		}
	}

	return SeatPoseFrame{
		Seat:       botSeat,
		Yaw:        poseRound3(poseClamp(yaw, PoseYawMin, PoseYawMax)),
		Pitch:      poseRound3(poseClamp(pitch, PosePitchMin, PosePitchMax)),
		Lean:       poseRound3(poseClamp(lean, PoseLeanMin, PoseLeanMax)),
		Gesture:    gesture,
		LookAtSeat: lookAtSeat,
		Ts:         ts,
	}
}

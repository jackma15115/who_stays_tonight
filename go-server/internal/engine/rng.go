package engine

import (
	"math"
	"math/rand"
	"sync/atomic"
)

// Every random choice of the rules engine and of the bots goes through rnd(), so a test can
// replace the source and get the same match twice. The TypeScript twin is shared/rng.ts; with the
// same seed both produce the same numbers.

// Rng returns a number in [0, 1).
type Rng func() float64

var rngSource atomic.Value // holds Rng

func rnd() float64 {
	if f, ok := rngSource.Load().(Rng); ok && f != nil {
		return f()
	}
	return rand.Float64()
}

// SetRng replaces the random source. Pass nil to go back to math/rand. For tests and simulations.
func SetRng(next Rng) {
	if next == nil {
		rngSource.Store(Rng(rand.Float64))
		return
	}
	rngSource.Store(next)
}

// rndIntn returns a whole number in [0, n), the way Math.floor(rnd() * n) does.
func rndIntn(n int) int {
	if n <= 0 {
		return 0
	}
	return int(math.Floor(rnd() * float64(n)))
}

// Mulberry32 is a small seeded generator. Same seed, same sequence as mulberry32 in shared/rng.ts.
// The returned function is not safe for use from several goroutines at once.
func Mulberry32(seed uint32) Rng {
	a := seed
	return func() float64 {
		a += 0x6D2B79F5
		t := (a ^ (a >> 15)) * (1 | a)
		t = (t + (t^(t>>7))*(61|t)) ^ t
		return float64(t^(t>>14)) / 4294967296.0
	}
}

// jsRound rounds half up, the way Math.round does in the TypeScript twin.
func jsRound(v float64) float64 {
	return math.Floor(v + 0.5)
}

package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
)

const (
	UserTTLMs   int64 = 14 * 24 * 3600 * 1000
	TicketTTLMs int64 = 30 * 60 * 1000 // 30 minutes for mid-match high-latency mobile reconnects

	pbkdf2Iterations = 100_000
	pbkdf2KeyLen     = 32
)

var (
	ErrInvalidToken = errors.New("invalid or expired token")
)

type UserToken struct {
	K string `json:"k"`
	U string `json:"u"`
	N string `json:"n"`
	E int64  `json:"e"`
}

type RoomTicket struct {
	K string `json:"k"`
	R string `json:"r"`
	U string `json:"u"`
	N string `json:"n,omitempty"`
	C string `json:"c,omitempty"`
	O string `json:"o,omitempty"`
	S int    `json:"s"`
	J string `json:"j"`
	E int64  `json:"e"`
}

func RandomHex(numBytes int) string {
	if numBytes <= 0 {
		return ""
	}
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		// Fallback deterministic entropy from timestamp if OS RNG ever fails
		binary.LittleEndian.PutUint64(buf[:minInt(8, len(buf))], uint64(time.Now().UnixNano()))
	}
	return hex.EncodeToString(buf)
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func computeHMACSHA256(secret, body string) []byte {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(body))
	return mac.Sum(nil)
}

// SignToken signs payload in exact byte-for-byte compatibility with Cloudflare Workers auth.ts:
// base64RawURL(json(payload)) + "." + base64RawURL(hmacSha256(secret, body))
func SignToken(secret string, payload any) (string, error) {
	rawJSON, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	body := base64.RawURLEncoding.EncodeToString(rawJSON)
	sig := base64.RawURLEncoding.EncodeToString(computeHMACSHA256(secret, body))
	return body + "." + sig, nil
}

func verifyAndDecode(secret, token string, dest any) error {
	if token == "" || len(token) > 2048 {
		return ErrInvalidToken
	}
	dot := strings.IndexByte(token, '.')
	if dot <= 0 || dot >= len(token)-1 {
		return ErrInvalidToken
	}
	body := token[:dot]
	sigPart := strings.TrimRight(token[dot+1:], "=")

	gotSig, err := base64.RawURLEncoding.DecodeString(sigPart)
	if err != nil {
		return ErrInvalidToken
	}
	expectedSig := computeHMACSHA256(secret, body)
	if !hmac.Equal(gotSig, expectedSig) {
		return ErrInvalidToken
	}

	rawJSON, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(body, "="))
	if err != nil {
		return ErrInvalidToken
	}
	if err := json.Unmarshal(rawJSON, dest); err != nil {
		return ErrInvalidToken
	}
	return nil
}

func VerifyUserToken(secret, token string) (*UserToken, error) {
	var ut UserToken
	if err := verifyAndDecode(secret, token, &ut); err != nil {
		return nil, err
	}
	if ut.K != "u" || ut.U == "" || ut.E < time.Now().UnixMilli() {
		return nil, ErrInvalidToken
	}
	return &ut, nil
}

func VerifyRoomTicket(secret, token string) (*RoomTicket, error) {
	var rt RoomTicket
	if err := verifyAndDecode(secret, token, &rt); err != nil {
		return nil, err
	}
	if rt.K != "t" || rt.R == "" || rt.U == "" || rt.E < time.Now().UnixMilli() {
		return nil, ErrInvalidToken
	}
	return &rt, nil
}

// pbkdf2SHA256 implements RFC 2898 PBKDF2-HMAC-SHA256 using only Go stdlib crypto/hmac & crypto/sha256.
func pbkdf2SHA256(password, salt []byte, iter, keyLen int) []byte {
	prf := hmac.New(sha256.New, password)
	hashLen := prf.Size()
	numBlocks := (keyLen + hashLen - 1) / hashLen

	var buf [4]byte
	dk := make([]byte, 0, numBlocks*hashLen)
	u := make([]byte, hashLen)
	t := make([]byte, hashLen)

	for block := 1; block <= numBlocks; block++ {
		prf.Reset()
		prf.Write(salt)
		binary.BigEndian.PutUint32(buf[:], uint32(block))
		prf.Write(buf[:])
		u = prf.Sum(u[:0])
		copy(t, u)

		for i := 2; i <= iter; i++ {
			prf.Reset()
			prf.Write(u)
			u = prf.Sum(u[:0])
			for x := 0; x < hashLen; x++ {
				t[x] ^= u[x]
			}
		}
		dk = append(dk, t...)
	}
	return dk[:keyLen]
}

// HashPassword derives a 256-bit PBKDF2-HMAC-SHA256 hash (100,000 iterations) over UTF-8 bytes
// of password and saltHex, encoded via base64.RawURLEncoding — 100% interoperable with worker/auth.ts.
func HashPassword(password, saltHex string) (hash string, salt string) {
	salt = saltHex
	if salt == "" {
		salt = RandomHex(16)
	}
	dk := pbkdf2SHA256([]byte(password), []byte(salt), pbkdf2Iterations, pbkdf2KeyLen)
	hash = base64.RawURLEncoding.EncodeToString(dk)
	return hash, salt
}

func VerifyPassword(password, expectedHash, salt string) bool {
	if expectedHash == "" || salt == "" {
		return false
	}
	gotHash, _ := HashPassword(password, salt)
	if len(gotHash) != len(expectedHash) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(gotHash), []byte(expectedHash)) == 1
}

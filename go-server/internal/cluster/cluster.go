package cluster

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"overtime-liars/go-server/internal/types"
)

const (
	HeaderClusterSecret = "X-Cluster-Secret"
	probeTimeout        = 2500 * time.Millisecond
	rpcTimeout          = 5000 * time.Millisecond
)

// ErrNoHealthyUnits is returned when GAME_MASTER has no reachable healthy GAME_UNIT nodes.
var ErrNoHealthyUnits = errors.New("no healthy game units available")

// HTTPStatusError carries an upstream HTTP status code (e.g. 404 or 409 from join-token).
type HTTPStatusError struct {
	StatusCode int
	Message    string
}

func (e *HTTPStatusError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	return fmt.Sprintf("upstream status %d", e.StatusCode)
}

// UnitEndpoint represents a configured GAME_UNIT target parsed from GAME_UNIT_URLS.
type UnitEndpoint struct {
	RegionHint string
	BaseURL    string
}

// ProbedUnit pairs a configured UnitEndpoint with its live health telemetry.
type ProbedUnit struct {
	Endpoint UnitEndpoint
	Health   types.UnitHealthResponse
}

// ParseUnitEndpoints parses comma-separated GAME_UNIT_URLS entries such as:
// "http://127.0.0.1:9101,http://127.0.0.1:9102" or "AS-SE=http://127.0.0.1:9101,EU-W=http://127.0.0.1:9102".
func ParseUnitEndpoints(raw string) []UnitEndpoint {
	parts := strings.Split(raw, ",")
	out := make([]UnitEndpoint, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))

	for _, part := range parts {
		entry := strings.TrimSpace(part)
		if entry == "" {
			continue
		}
		var regionHint, baseURL string
		if eq := strings.IndexByte(entry, '='); eq > 0 && !strings.Contains(entry[:eq], "://") {
			regionHint = strings.ToUpper(strings.TrimSpace(entry[:eq]))
			baseURL = strings.TrimSpace(entry[eq+1:])
		} else {
			baseURL = entry
		}
		baseURL = strings.TrimRight(baseURL, "/")
		if baseURL == "" {
			continue
		}
		if _, exists := seen[baseURL]; exists {
			continue
		}
		seen[baseURL] = struct{}{}
		out = append(out, UnitEndpoint{
			RegionHint: regionHint,
			BaseURL:    baseURL,
		})
	}
	return out
}

// HttpToWsURL converts an http(s):// base URL into ws(s)://.
func HttpToWsURL(rawURL string) string {
	u := strings.TrimRight(strings.TrimSpace(rawURL), "/")
	switch {
	case strings.HasPrefix(u, "https://"):
		return "wss://" + strings.TrimPrefix(u, "https://")
	case strings.HasPrefix(u, "http://"):
		return "ws://" + strings.TrimPrefix(u, "http://")
	default:
		return u
	}
}

// VerifySecret performs constant-time verification of the X-Cluster-Secret header.
func VerifySecret(expected, provided string) bool {
	if expected == "" {
		return true
	}
	if len(expected) != len(provided) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(expected), []byte(provided)) == 1
}

// Client manages Master <-> Unit health probing, room allocation, join-token pulling, and settlement callbacks.
type Client struct {
	clusterSecret string
	endpoints     []UnitEndpoint
	httpClient    *http.Client

	mu         sync.RWMutex
	codeToUnit map[string]string
	roomToUnit map[string]string
}

// NewClient constructs a cluster Client for the given secret and GAME_UNIT_URLS string.
func NewClient(clusterSecret string, rawUnitURLs string) *Client {
	return &Client{
		clusterSecret: clusterSecret,
		endpoints:     ParseUnitEndpoints(rawUnitURLs),
		httpClient: &http.Client{
			Timeout: rpcTimeout,
		},
		codeToUnit: make(map[string]string),
		roomToUnit: make(map[string]string),
	}
}

// HasUnits reports whether at least one GAME_UNIT endpoint is configured.
func (c *Client) HasUnits() bool {
	return len(c.endpoints) > 0
}

// Endpoints returns a copy of configured GAME_UNIT endpoints.
func (c *Client) Endpoints() []UnitEndpoint {
	cp := make([]UnitEndpoint, len(c.endpoints))
	copy(cp, c.endpoints)
	return cp
}

// ProbeAllHealthyUnits probes all configured units concurrently with a 2.5s timeout,
// returning only healthy units ordered by preferredRegion match and lowest ActiveRooms.
func (c *Client) ProbeAllHealthyUnits(ctx context.Context, preferredRegion string) []ProbedUnit {
	if len(c.endpoints) == 0 {
		return nil
	}

	type indexedResult struct {
		idx  int
		unit *ProbedUnit
	}

	results := make(chan indexedResult, len(c.endpoints))
	var wg sync.WaitGroup

	for idx, ep := range c.endpoints {
		wg.Add(1)
		go func(i int, endpoint UnitEndpoint) {
			defer wg.Done()
			probed, err := c.probeSingleUnit(ctx, endpoint)
			if err != nil {
				results <- indexedResult{idx: i, unit: nil}
				return
			}
			results <- indexedResult{idx: i, unit: probed}
		}(idx, ep)
	}

	wg.Wait()
	close(results)

	healthy := make([]indexedResult, 0, len(c.endpoints))
	for res := range results {
		if res.unit != nil {
			healthy = append(healthy, res)
		}
	}
	if len(healthy) == 0 {
		return nil
	}

	pref := strings.ToUpper(strings.TrimSpace(preferredRegion))
	matchesRegion := func(u *ProbedUnit) bool {
		if pref == "" {
			return false
		}
		return strings.EqualFold(u.Health.Region, pref) || strings.EqualFold(u.Endpoint.RegionHint, pref)
	}

	sort.SliceStable(healthy, func(i, j int) bool {
		a, b := healthy[i].unit, healthy[j].unit
		am, bm := matchesRegion(a), matchesRegion(b)
		if am != bm {
			return am
		}
		if a.Health.ActiveRooms != b.Health.ActiveRooms {
			return a.Health.ActiveRooms < b.Health.ActiveRooms
		}
		if a.Health.ActivePlayers != b.Health.ActivePlayers {
			return a.Health.ActivePlayers < b.Health.ActivePlayers
		}
		return healthy[i].idx < healthy[j].idx
	})

	ordered := make([]ProbedUnit, 0, len(healthy))
	for _, item := range healthy {
		ordered = append(ordered, *item.unit)
	}
	return ordered
}

// ProbeHealthyUnit sends GET <unitUrl>/internal/health with X-Cluster-Secret (2.5s timeout),
// skips offline units, prefers region match & lowest ActiveRooms, and returns the best unit.
func (c *Client) ProbeHealthyUnit(ctx context.Context, preferredRegion string) (*ProbedUnit, error) {
	healthy := c.ProbeAllHealthyUnits(ctx, preferredRegion)
	if len(healthy) == 0 {
		return nil, ErrNoHealthyUnits
	}
	best := healthy[0]
	return &best, nil
}

func (c *Client) probeSingleUnit(parentCtx context.Context, ep UnitEndpoint) (*ProbedUnit, error) {
	ctx, cancel := context.WithTimeout(parentCtx, probeTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ep.BaseURL+"/internal/health", nil)
	if err != nil {
		return nil, err
	}
	if c.clusterSecret != "" {
		req.Header.Set(HeaderClusterSecret, c.clusterSecret)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, resp.Body)
		return nil, fmt.Errorf("unit %s health status %d", ep.BaseURL, resp.StatusCode)
	}

	var health types.UnitHealthResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64*1024)).Decode(&health); err != nil {
		return nil, err
	}
	if !health.OK {
		return nil, fmt.Errorf("unit %s reported ok=false", ep.BaseURL)
	}
	if strings.TrimSpace(health.PublicURL) == "" {
		health.PublicURL = ep.BaseURL
	} else {
		health.PublicURL = strings.TrimRight(strings.TrimSpace(health.PublicURL), "/")
	}
	if strings.TrimSpace(health.WsBaseURL) == "" {
		health.WsBaseURL = HttpToWsURL(health.PublicURL)
	} else {
		health.WsBaseURL = strings.TrimRight(strings.TrimSpace(health.WsBaseURL), "/")
	}
	if strings.TrimSpace(health.Region) == "" && ep.RegionHint != "" {
		health.Region = ep.RegionHint
	}

	return &ProbedUnit{
		Endpoint: ep,
		Health:   health,
	}, nil
}

// AllocateOnUnit probes healthy GAME_UNIT instances first, then sends POST /internal/rooms/allocate
// to obtain Unit-minted room join tickets, unitUrl, and wsBaseUrl.
func (c *Client) AllocateOnUnit(
	ctx context.Context,
	preferredRegion string,
	reqPayload types.UnitAllocateRequest,
) (*types.UnitAllocateResponse, error) {
	if reqPayload.Region == "" && preferredRegion != "" {
		reqPayload.Region = preferredRegion
	}
	candidates := c.ProbeAllHealthyUnits(ctx, preferredRegion)
	if len(candidates) == 0 {
		return nil, ErrNoHealthyUnits
	}

	var lastErr error
	for _, unit := range candidates {
		allocResp, err := c.allocateOnSpecificUnit(ctx, unit, reqPayload)
		if err == nil {
			c.rememberRoomBinding(reqPayload.Code, allocResp.RoomID, unit.Endpoint.BaseURL)
			return allocResp, nil
		}
		lastErr = err
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, ErrNoHealthyUnits
}

func (c *Client) allocateOnSpecificUnit(
	parentCtx context.Context,
	unit ProbedUnit,
	reqPayload types.UnitAllocateRequest,
) (*types.UnitAllocateResponse, error) {
	ctx, cancel := context.WithTimeout(parentCtx, rpcTimeout)
	defer cancel()

	bodyBytes, err := json.Marshal(reqPayload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(
		ctx,
		http.MethodPost,
		unit.Endpoint.BaseURL+"/internal/rooms/allocate",
		bytes.NewReader(bodyBytes),
	)
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if c.clusterSecret != "" {
		httpReq.Header.Set(HeaderClusterSecret, c.clusterSecret)
	}

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, parseUpstreamError(resp.StatusCode, respBytes)
	}

	var out types.UnitAllocateResponse
	if err := json.Unmarshal(respBytes, &out); err != nil {
		return nil, err
	}
	if !out.OK {
		return nil, fmt.Errorf("unit %s allocate returned ok=false", unit.Endpoint.BaseURL)
	}
	if strings.TrimSpace(out.UnitURL) == "" {
		out.UnitURL = unit.Health.PublicURL
	} else {
		out.UnitURL = strings.TrimRight(strings.TrimSpace(out.UnitURL), "/")
	}
	if strings.TrimSpace(out.WsBaseURL) == "" {
		out.WsBaseURL = unit.Health.WsBaseURL
		if out.WsBaseURL == "" {
			out.WsBaseURL = HttpToWsURL(out.UnitURL)
		}
	} else {
		out.WsBaseURL = strings.TrimRight(strings.TrimSpace(out.WsBaseURL), "/")
	}
	if out.Tickets == nil {
		out.Tickets = make(map[string]string)
	}
	return &out, nil
}

// PullJoinTokenFromUnits resolves the GAME_UNIT hosting a private room (by cached code/roomId
// or by querying all healthy units) and pulls a fresh signed join ticket for the joining user.
func (c *Client) PullJoinTokenFromUnits(
	ctx context.Context,
	reqPayload types.UnitJoinTokenRequest,
) (*types.UnitJoinTokenResponse, error) {
	cleanCode := normalizeCode(reqPayload.Code)
	if cleanCode != "" {
		reqPayload.Code = cleanCode
	}
	if strings.TrimSpace(reqPayload.RoomID) == "" && cleanCode != "" {
		reqPayload.RoomID = "c-" + cleanCode
	}

	tried := make(map[string]struct{})
	if cachedBase := c.lookupUnitBaseURL(cleanCode, reqPayload.RoomID); cachedBase != "" {
		tried[cachedBase] = struct{}{}
		res, err := c.requestJoinTokenFromUnit(ctx, cachedBase, "", "", reqPayload)
		if err == nil {
			c.rememberRoomBinding(res.Code, res.RoomID, cachedBase)
			return res, nil
		}
		var statusErr *HTTPStatusError
		if errors.As(err, &statusErr) && statusErr.StatusCode == http.StatusConflict {
			return nil, statusErr
		}
		c.forgetRoomBinding(cleanCode, reqPayload.RoomID)
	}

	healthy := c.ProbeAllHealthyUnits(ctx, "")
	if len(healthy) == 0 && len(tried) == 0 {
		return nil, ErrNoHealthyUnits
	}

	for _, u := range healthy {
		if _, already := tried[u.Endpoint.BaseURL]; already {
			continue
		}
		tried[u.Endpoint.BaseURL] = struct{}{}
		res, err := c.requestJoinTokenFromUnit(ctx, u.Endpoint.BaseURL, u.Health.PublicURL, u.Health.WsBaseURL, reqPayload)
		if err == nil {
			c.rememberRoomBinding(res.Code, res.RoomID, u.Endpoint.BaseURL)
			return res, nil
		}
		var statusErr *HTTPStatusError
		if errors.As(err, &statusErr) && statusErr.StatusCode == http.StatusConflict {
			return nil, statusErr
		}
	}

	return nil, &HTTPStatusError{
		StatusCode: http.StatusNotFound,
		Message:    "Room not found",
	}
}

func (c *Client) requestJoinTokenFromUnit(
	parentCtx context.Context,
	unitBaseURL string,
	fallbackPublicURL string,
	fallbackWsURL string,
	reqPayload types.UnitJoinTokenRequest,
) (*types.UnitJoinTokenResponse, error) {
	ctx, cancel := context.WithTimeout(parentCtx, rpcTimeout)
	defer cancel()

	bodyBytes, err := json.Marshal(reqPayload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(
		ctx,
		http.MethodPost,
		strings.TrimRight(unitBaseURL, "/")+"/internal/rooms/join-token",
		bytes.NewReader(bodyBytes),
	)
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if c.clusterSecret != "" {
		httpReq.Header.Set(HeaderClusterSecret, c.clusterSecret)
	}

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, 128*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, parseUpstreamError(resp.StatusCode, respBytes)
	}

	var out types.UnitJoinTokenResponse
	if err := json.Unmarshal(respBytes, &out); err != nil {
		return nil, err
	}
	if !out.OK {
		return nil, &HTTPStatusError{StatusCode: http.StatusNotFound, Message: "Room not found"}
	}
	if strings.TrimSpace(out.UnitURL) == "" {
		if fallbackPublicURL != "" {
			out.UnitURL = fallbackPublicURL
		} else {
			out.UnitURL = strings.TrimRight(unitBaseURL, "/")
		}
	} else {
		out.UnitURL = strings.TrimRight(strings.TrimSpace(out.UnitURL), "/")
	}
	if strings.TrimSpace(out.WsBaseURL) == "" {
		if fallbackWsURL != "" {
			out.WsBaseURL = fallbackWsURL
		} else {
			out.WsBaseURL = HttpToWsURL(out.UnitURL)
		}
	} else {
		out.WsBaseURL = strings.TrimRight(strings.TrimSpace(out.WsBaseURL), "/")
	}
	return &out, nil
}

// CallbackSettleToMaster sends POST <masterCallbackURL>/internal/matches/settle with X-Cluster-Secret
// when a match finishes on a GAME_UNIT.
func (c *Client) CallbackSettleToMaster(
	ctx context.Context,
	masterCallbackURL string,
	reqPayload types.ClusterSettleRequest,
) (*types.ClusterSettleResponse, error) {
	return CallbackSettleToMasterWithSecret(ctx, c.httpClient, masterCallbackURL, c.clusterSecret, reqPayload)
}

// CallbackSettleToMasterWithSecret is a standalone helper for posting match settlement callbacks to GAME_MASTER.
func CallbackSettleToMasterWithSecret(
	parentCtx context.Context,
	httpClient *http.Client,
	masterCallbackURL string,
	clusterSecret string,
	reqPayload types.ClusterSettleRequest,
) (*types.ClusterSettleResponse, error) {
	base := strings.TrimRight(strings.TrimSpace(masterCallbackURL), "/")
	if base == "" {
		return nil, errors.New("masterCallbackURL is empty")
	}
	targetURL := base
	if !strings.HasSuffix(targetURL, "/internal/matches/settle") {
		targetURL += "/internal/matches/settle"
	}

	if httpClient == nil {
		httpClient = &http.Client{Timeout: rpcTimeout}
	}

	ctx, cancel := context.WithTimeout(parentCtx, rpcTimeout)
	defer cancel()

	bodyBytes, err := json.Marshal(reqPayload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if clusterSecret != "" {
		httpReq.Header.Set(HeaderClusterSecret, clusterSecret)
	}

	resp, err := httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, parseUpstreamError(resp.StatusCode, respBytes)
	}

	var out types.ClusterSettleResponse
	if err := json.Unmarshal(respBytes, &out); err != nil {
		return nil, err
	}
	if out.Settlements == nil {
		out.Settlements = make(map[string]types.UserMatchSettlement)
	}
	return &out, nil
}

func (c *Client) rememberRoomBinding(code, roomID, unitBaseURL string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if clean := normalizeCode(code); clean != "" {
		c.codeToUnit[clean] = unitBaseURL
	}
	if strings.TrimSpace(roomID) != "" {
		c.roomToUnit[roomID] = unitBaseURL
	}
}

func (c *Client) lookupUnitBaseURL(code, roomID string) string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if clean := normalizeCode(code); clean != "" {
		if u, ok := c.codeToUnit[clean]; ok {
			return u
		}
	}
	if roomID != "" {
		if u, ok := c.roomToUnit[roomID]; ok {
			return u
		}
	}
	return ""
}

func (c *Client) forgetRoomBinding(code, roomID string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if clean := normalizeCode(code); clean != "" {
		delete(c.codeToUnit, clean)
	}
	if roomID != "" {
		delete(c.roomToUnit, roomID)
	}
}

func normalizeCode(raw string) string {
	c := strings.ToUpper(strings.TrimSpace(raw))
	c = strings.TrimPrefix(c, "C-")
	return c
}

func parseUpstreamError(status int, body []byte) error {
	var parsed struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(body, &parsed); err == nil && parsed.Error != "" {
		return &HTTPStatusError{
			StatusCode: status,
			Message:    parsed.Error,
		}
	}
	return &HTTPStatusError{
		StatusCode: status,
		Message:    fmt.Sprintf("upstream returned HTTP %d", status),
	}
}

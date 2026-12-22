package matchmaker

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"

	"overtime-liars/go-server/internal/auth"
	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/cluster"
	"overtime-liars/go-server/internal/room"
	"overtime-liars/go-server/internal/types"
)

const (
	LocalOnlyMs    = 5000
	NearbyMs       = 10000
	AiOfferMs      = 10000
	ReadyMs        = 10000
	PartialStartMs = 9000

	tickInterval = 1 * time.Second
	outdatedMsg  = "Client outdated, please refresh / 客户端版本已更新，请刷新页面"
	wsWriteWait  = 8 * time.Second
	wsPongWait   = 75 * time.Second
	wsPingPeriod = 30 * time.Second
	// A page that is gone may never close its socket, and a frozen tab still answers the socket's own pings: a ticket
	// whose page has said nothing for this long (pages say "ping" every 5 s) is dropped instead of being matched.
	silentDropMs = 20_000
)

type ticketState string

const (
	stateQueued   ticketState = "queued"
	stateProposed ticketState = "proposed"
	stateDone     ticketState = "done"
)

// Config configures the Matchmaker service.
type Config struct {
	Mode            types.ServerMode
	PublicURL       string
	MasterPublicURL string
	AllowedOrigins  string
	RoomManager     *room.RoomManager
	ClusterClient   *cluster.Client
}

type mmConn struct {
	ws        *websocket.Conn
	sendCh    chan []byte
	closedCh  chan struct{}
	closeOnce sync.Once
}

func newMMConn(ws *websocket.Conn) *mmConn {
	c := &mmConn{
		ws:       ws,
		sendCh:   make(chan []byte, 32),
		closedCh: make(chan struct{}),
	}
	go c.writePump()
	return c
}

func (c *mmConn) sendJSON(v any) {
	raw, err := json.Marshal(v)
	if err != nil {
		return
	}
	select {
	case <-c.closedCh:
		return
	default:
	}
	select {
	case c.sendCh <- raw:
	default:
	}
}

func (c *mmConn) close(code int, reason string) {
	c.closeOnce.Do(func() {
		close(c.closedCh)
		_ = c.ws.WriteControl(
			websocket.CloseMessage,
			websocket.FormatCloseMessage(code, reason),
			time.Now().Add(time.Second),
		)
		_ = c.ws.Close()
	})
}

func (c *mmConn) writePump() {
	pingTicker := time.NewTicker(wsPingPeriod)
	defer func() {
		pingTicker.Stop()
		_ = c.ws.Close()
	}()
	for {
		select {
		case <-c.closedCh:
			return
		case msg := <-c.sendCh:
			_ = c.ws.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if err := c.ws.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-pingTicker.C:
			_ = c.ws.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if err := c.ws.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

type ticket struct {
	id          string
	userID      string
	name        string
	charID      string
	outfitID    string
	region      string
	gameMode    string
	hostBaseURL string
	conn        *mmConn
	enqueuedAt  int64
	heardAt     int64 // when its page last said anything (atomic: written by the reader, read by the sweep)
	state       ticketState
	aiOffered   bool
	lastStatus  int64
	proposalID  string
}

type proposal struct {
	id       string
	gameMode string
	members  []string // ticket IDs
	accepted map[string]struct{}
	deadline int64
}

// Matchmaker coordinates regional widening queues, ready-check proposals, and room allocation.
type Matchmaker struct {
	cfg      Config
	upgrader websocket.Upgrader

	mu        sync.Mutex
	tickets   map[string]*ticket
	proposals map[string]*proposal

	stopCh chan struct{}
	once   sync.Once
}

// New creates and starts the Matchmaker sweep loop.
func New(cfg Config) *Matchmaker {
	mm := &Matchmaker{
		cfg:       cfg,
		tickets:   make(map[string]*ticket),
		proposals: make(map[string]*proposal),
		stopCh:    make(chan struct{}),
	}
	mm.upgrader = websocket.Upgrader{
		ReadBufferSize:  2048,
		WriteBufferSize: 2048,
		CheckOrigin:     mm.checkOrigin,
	}
	go mm.tickLoop()
	return mm
}

func (m *Matchmaker) checkOrigin(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	rawAllowed := strings.TrimSpace(m.cfg.AllowedOrigins)
	if origin == "" || rawAllowed == "" || rawAllowed == "*" {
		return true
	}
	for _, item := range strings.Split(rawAllowed, ",") {
		cand := strings.TrimSpace(item)
		if cand == "*" || strings.EqualFold(cand, origin) {
			return true
		}
	}
	return false
}

// Close shuts down the Matchmaker background loop and closes all active queue sockets.
func (m *Matchmaker) Close() {
	m.once.Do(func() {
		close(m.stopCh)
		m.mu.Lock()
		conns := make([]*mmConn, 0, len(m.tickets))
		for _, t := range m.tickets {
			conns = append(conns, t.conn)
		}
		m.tickets = make(map[string]*ticket)
		m.proposals = make(map[string]*proposal)
		m.mu.Unlock()

		for _, c := range conns {
			c.close(websocket.CloseGoingAway, "server shutting down")
		}
	})
}

// HandleWebSocket upgrades a client's /ws/match request and enters them into the regional queue.
func (m *Matchmaker) HandleWebSocket(
	w http.ResponseWriter,
	r *http.Request,
	profile *types.UserProfile,
	region string,
	gameMode string,
) {
	if !websocket.IsWebSocketUpgrade(r) {
		http.Error(w, "expected websocket", http.StatusUpgradeRequired)
		return
	}

	if vStr := strings.TrimSpace(r.URL.Query().Get("v")); vStr != "" {
		if vNum, err := strconv.Atoi(vStr); err != nil || vNum != catalog.ProtocolVersion {
			conn, upErr := m.upgrader.Upgrade(w, r, nil)
			if upErr == nil {
				_ = conn.WriteJSON(map[string]any{"t": "error", "msg": outdatedMsg})
				_ = conn.WriteControl(
					websocket.CloseMessage,
					websocket.FormatCloseMessage(4009, "outdated"),
					time.Now().Add(time.Second),
				)
				_ = conn.Close()
			}
			return
		}
	}

	ws, err := m.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}

	normRegion := catalog.NormalizeRegion(region)
	normMode := catalog.ParseGameMode(gameMode)
	hostBaseURL := inferRequestBaseURL(r)

	conn := newMMConn(ws)
	nowMs := time.Now().UnixMilli()
	tk := &ticket{
		id:          auth.RandomHex(8),
		userID:      profile.ID,
		name:        profile.Username,
		charID:      profile.EquippedCharID,
		outfitID:    profile.EquippedOutfitID,
		region:      normRegion,
		gameMode:    normMode,
		hostBaseURL: hostBaseURL,
		conn:        conn,
		enqueuedAt:  nowMs,
		heardAt:     nowMs,
		state:       stateQueued,
	}

	m.mu.Lock()
	for _, existing := range m.tickets {
		if existing.userID == profile.ID {
			m.dropLocked(existing, "replaced")
		}
	}
	m.tickets[tk.id] = tk
	m.mu.Unlock()

	conn.sendJSON(map[string]any{
		"t":        "queued",
		"region":   tk.region,
		"name":     tk.name,
		"gameMode": tk.gameMode,
	})

	// Run an immediate sweep so 4 concurrent local joiners match without waiting 1s.
	m.sweep()

	m.readLoop(tk)
}

type incomingMatchMsg struct {
	T            string `json:"t"`
	ProposalID   string `json:"proposalId"`
	Difficulty   *int   `json:"difficulty"`
	AiDifficulty *int   `json:"aiDifficulty"`
}

func (m *Matchmaker) readLoop(tk *ticket) {
	defer func() {
		m.mu.Lock()
		m.dropLocked(tk, "closed")
		m.mu.Unlock()
		tk.conn.close(websocket.CloseNormalClosure, "closed")
	}()

	tk.conn.ws.SetReadLimit(1024)
	_ = tk.conn.ws.SetReadDeadline(time.Now().Add(wsPongWait))
	tk.conn.ws.SetPongHandler(func(string) error {
		_ = tk.conn.ws.SetReadDeadline(time.Now().Add(wsPongWait))
		return nil
	})

	msgCount := 0
	for {
		msgType, raw, err := tk.conn.ws.ReadMessage()
		if err != nil {
			return
		}
		_ = tk.conn.ws.SetReadDeadline(time.Now().Add(wsPongWait))
		if msgType == websocket.TextMessage {
			atomic.StoreInt64(&tk.heardAt, time.Now().UnixMilli())
		}
		if msgType == websocket.TextMessage && len(raw) <= 32 && strings.Contains(string(raw), `"ping"`) {
			// (only says the page is there: not counted towards the flood)
			continue
		}
		msgCount++
		if msgCount > 60 || msgType != websocket.TextMessage || len(raw) > 256 {
			m.mu.Lock()
			m.dropLocked(tk, "flood")
			m.mu.Unlock()
			return
		}

		var msg incomingMatchMsg
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue
		}

		switch msg.T {
		case "cancel":
			m.mu.Lock()
			m.dropLocked(tk, "cancel")
			m.mu.Unlock()
			return

		case "decline":
			m.mu.Lock()
			m.dropLocked(tk, "declined")
			m.mu.Unlock()
			return

		case "accept":
			m.onAccept(tk.id, strings.TrimSpace(msg.ProposalID))

		case "pick_ai":
			diff := 1
			if msg.Difficulty != nil {
				diff = catalog.ParseAiDifficulty(*msg.Difficulty, 1)
			} else if msg.AiDifficulty != nil {
				diff = catalog.ParseAiDifficulty(*msg.AiDifficulty, 1)
			}
			m.onPickAI(tk.id, diff)
		}
	}
}

func (m *Matchmaker) tickLoop() {
	ticker := time.NewTicker(tickInterval)
	defer ticker.Stop()
	for {
		select {
		case <-m.stopCh:
			return
		case <-ticker.C:
			m.sweep()
		}
	}
}

func stageOf(waitMs int64) string {
	if waitMs < LocalOnlyMs {
		return "local"
	}
	if waitMs < NearbyMs {
		return "nearby"
	}
	return "any"
}

func areNeighbors(regA, regB string) bool {
	if regA == regB {
		return true
	}
	for _, n := range catalog.RegionNeighbors[regA] {
		if n == regB {
			return true
		}
	}
	for _, n := range catalog.RegionNeighbors[regB] {
		if n == regA {
			return true
		}
	}
	return false
}

func canPair(a, b *ticket, nowMs int64) bool {
	if a.id == b.id || a.userID == b.userID || a.gameMode != b.gameMode {
		return false
	}
	if a.region == b.region {
		return true
	}
	minWait := nowMs - a.enqueuedAt
	if wB := nowMs - b.enqueuedAt; wB < minWait {
		minWait = wB
	}
	if minWait < LocalOnlyMs {
		return false
	}
	if minWait >= NearbyMs {
		return true
	}
	return areNeighbors(a.region, b.region)
}

func (m *Matchmaker) sweep() {
	nowMs := time.Now().UnixMilli()

	m.mu.Lock()
	defer m.mu.Unlock()

	// 0. Whoever has been silent too long is gone, before anything is made with them
	for _, tk := range m.tickets {
		if tk.state != stateDone && nowMs-atomic.LoadInt64(&tk.heardAt) > silentDropMs {
			m.dropLocked(tk, "silent")
			tk.conn.close(websocket.CloseNormalClosure, "silent")
		}
	}

	// 1. Check expired proposals
	for pid, p := range m.proposals {
		if nowMs < p.deadline {
			continue
		}
		delete(m.proposals, pid)
		for _, tid := range p.members {
			tk, ok := m.tickets[tid]
			if !ok {
				continue
			}
			if _, accepted := p.accepted[tid]; !accepted {
				tk.proposalID = ""
				tk.state = stateDone
				delete(m.tickets, tid)
				tk.conn.sendJSON(map[string]any{"t": "error", "msg": "ready timeout"})
				go tk.conn.close(websocket.CloseNormalClosure, "ready timeout")
			} else if tk.state == stateProposed {
				tk.proposalID = ""
				tk.state = stateQueued
				tk.conn.sendJSON(map[string]any{"t": "requeued"})
			}
		}
	}

	// 2. Gather queued tickets ordered oldest-first
	queued := make([]*ticket, 0, len(m.tickets))
	for _, tk := range m.tickets {
		if tk.state == stateQueued {
			queued = append(queued, tk)
		}
	}
	sort.Slice(queued, func(i, j int) bool {
		return queued[i].enqueuedAt < queued[j].enqueuedAt
	})

	// 3. Form groups per gameMode using regional widening:
	//    0-5s same region, 5-10s neighbor regions, 10s+ global
	used := make(map[string]bool, len(queued))

	// First pass: local exact-(region, gameMode) full 4-player tables
	byShard := make(map[string][]*ticket)
	for _, tk := range queued {
		key := tk.region + ":" + tk.gameMode
		byShard[key] = append(byShard[key], tk)
	}
	for _, list := range byShard {
		for len(list) >= catalog.TableSize {
			group := list[:catalog.TableSize]
			list = list[catalog.TableSize:]
			for _, g := range group {
				used[g.id] = true
			}
			m.proposeGroupLocked(group, nowMs)
		}
	}

	// Second pass: widened neighbor / global groups (and partial 2-3 human start after 9s)
	for _, anchor := range queued {
		if used[anchor.id] {
			continue
		}
		cands := make([]*ticket, 0, catalog.TableSize-1)
		for _, other := range queued {
			if used[other.id] || !canPair(anchor, other, nowMs) {
				continue
			}
			cands = append(cands, other)
		}
		if len(cands) == 0 {
			continue
		}

		// Prefer same region first, then neighbors, then oldest wait time
		sort.SliceStable(cands, func(i, j int) bool {
			aSame := cands[i].region == anchor.region
			bSame := cands[j].region == anchor.region
			if aSame != bSame {
				return aSame
			}
			aNeigh := areNeighbors(anchor.region, cands[i].region)
			bNeigh := areNeighbors(anchor.region, cands[j].region)
			if aNeigh != bNeigh {
				return aNeigh
			}
			return cands[i].enqueuedAt < cands[j].enqueuedAt
		})

		totalAvail := 1 + len(cands)
		anchorWait := nowMs - anchor.enqueuedAt
		if totalAvail >= catalog.TableSize || (totalAvail >= 2 && anchorWait >= PartialStartMs) {
			take := catalog.TableSize - 1
			if len(cands) < take {
				take = len(cands)
			}
			group := make([]*ticket, 0, 1+take)
			group = append(group, anchor)
			group = append(group, cands[:take]...)
			for _, g := range group {
				used[g.id] = true
			}
			m.proposeGroupLocked(group, nowMs)
		}
	}

	// 4. Emit periodic status updates & 10s+ AI-fill offer to still-queued players
	for _, tk := range m.tickets {
		if tk.state != stateQueued {
			continue
		}
		waitMs := nowMs - tk.enqueuedAt
		if !tk.aiOffered && waitMs >= AiOfferMs {
			tk.aiOffered = true
			tk.conn.sendJSON(map[string]any{"t": "can_ai"})
		}
		if nowMs-tk.lastStatus >= 1000 {
			tk.lastStatus = nowMs
			tk.conn.sendJSON(map[string]any{
				"t":      "status",
				"waitMs": waitMs,
				"stage":  stageOf(waitMs),
			})
		}
	}
}

func (m *Matchmaker) proposeGroupLocked(group []*ticket, nowMs int64) {
	pid := "p-" + auth.RandomHex(6)
	memberIDs := make([]string, 0, len(group))
	playerNames := make([]string, 0, len(group))
	for _, tk := range group {
		memberIDs = append(memberIDs, tk.id)
		playerNames = append(playerNames, tk.name)
	}
	p := &proposal{
		id:       pid,
		gameMode: group[0].gameMode,
		members:  memberIDs,
		accepted: make(map[string]struct{}, len(group)),
		deadline: nowMs + ReadyMs,
	}
	m.proposals[pid] = p

	for _, tk := range group {
		tk.state = stateProposed
		tk.proposalID = pid
		tk.conn.sendJSON(map[string]any{
			"t":          "found",
			"proposalId": pid,
			"readyMs":    ReadyMs,
			"players":    playerNames,
		})
	}
}

func (m *Matchmaker) dropLocked(tk *ticket, reason string) {
	cur, exists := m.tickets[tk.id]
	if !exists || cur != tk {
		return
	}
	delete(m.tickets, tk.id)

	if tk.state == stateProposed && tk.proposalID != "" {
		if p, ok := m.proposals[tk.proposalID]; ok {
			delete(m.proposals, tk.proposalID)
			for _, otherID := range p.members {
				if otherID == tk.id {
					continue
				}
				if other, ok2 := m.tickets[otherID]; ok2 && other.state == stateProposed {
					other.state = stateQueued
					other.proposalID = ""
					other.conn.sendJSON(map[string]any{"t": "requeued"})
				}
			}
		}
	}
	tk.state = stateDone
	tk.proposalID = ""

	if reason != "closed" {
		tk.conn.sendJSON(map[string]any{"t": "error", "msg": reason})
		go tk.conn.close(websocket.CloseNormalClosure, reason)
	}
}

func (m *Matchmaker) onAccept(ticketID, proposalID string) {
	var launchGroup []*ticket
	var launchMode string

	m.mu.Lock()
	tk, ok := m.tickets[ticketID]
	if !ok || tk.state != stateProposed || tk.proposalID == "" || tk.proposalID != proposalID {
		m.mu.Unlock()
		return
	}
	p, ok := m.proposals[proposalID]
	if !ok {
		m.mu.Unlock()
		return
	}
	p.accepted[ticketID] = struct{}{}

	members := make([]*ticket, 0, len(p.members))
	for _, mid := range p.members {
		if mem, exists := m.tickets[mid]; exists {
			members = append(members, mem)
		}
	}
	acceptedCount := len(p.accepted)
	totalCount := len(p.members)
	for _, mem := range members {
		mem.conn.sendJSON(map[string]any{
			"t":        "ready",
			"accepted": acceptedCount,
			"total":    totalCount,
		})
	}

	if acceptedCount == totalCount && len(members) == totalCount {
		delete(m.proposals, proposalID)
		for _, mem := range members {
			mem.state = stateDone
			mem.proposalID = ""
		}
		launchGroup = members
		launchMode = p.gameMode
	}
	m.mu.Unlock()

	if len(launchGroup) > 0 {
		go m.allocateMatchedRoom(launchGroup, 1, launchMode)
	}
}

func (m *Matchmaker) onPickAI(ticketID string, difficulty int) {
	m.mu.Lock()
	tk, ok := m.tickets[ticketID]
	if !ok || tk.state != stateQueued {
		m.mu.Unlock()
		return
	}
	tk.state = stateDone
	tk.proposalID = ""
	gameMode := tk.gameMode
	m.mu.Unlock()

	go m.allocateMatchedRoom([]*ticket{tk}, difficulty, gameMode)
}

func (m *Matchmaker) allocateMatchedRoom(group []*ticket, botDifficulty int, gameMode string) {
	if len(group) == 0 {
		return
	}

	validDiff := catalog.ParseAiDifficulty(botDifficulty, 1)
	normMode := catalog.ParseGameMode(gameMode)
	roomID := "m-" + auth.RandomHex(8)

	usedChars := make(map[string]bool, catalog.TableSize)
	slots := make([]types.RoomSlotInit, 0, catalog.TableSize)
	regionCounts := make(map[string]int, len(group))
	preferredRegion := group[0].region

	for _, tk := range group {
		uidCopy := tk.userID
		usedChars[tk.charID] = true
		regionCounts[tk.region]++
		if regionCounts[tk.region] > regionCounts[preferredRegion] {
			preferredRegion = tk.region
		}
		slots = append(slots, types.RoomSlotInit{
			UserID:     &uidCopy,
			Name:       tk.name,
			Bot:        false,
			Difficulty: validDiff,
			CharID:     tk.charID,
			OutfitID:   tk.outfitID,
		})
	}
	for len(slots) < catalog.TableSize {
		bot := catalog.MakeBotSlot(validDiff, usedChars, catalog.CountDressedBots(slots))
		usedChars[bot.CharID] = true
		slots = append(slots, bot)
	}

	var (
		ticketsByUser map[string]string
		unitURL       string
		wsBaseURL     string
		allocErr      error
	)

	if m.cfg.Mode == types.ModeGameMaster {
		if m.cfg.ClusterClient == nil {
			allocErr = cluster.ErrNoHealthyUnits
		} else {
			masterCallback := strings.TrimRight(strings.TrimSpace(m.cfg.MasterPublicURL), "/")
			if masterCallback == "" {
				masterCallback = strings.TrimRight(strings.TrimSpace(m.cfg.PublicURL), "/")
			}
			if masterCallback == "" {
				masterCallback = group[0].hostBaseURL
			}
			ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
			resp, err := m.cfg.ClusterClient.AllocateOnUnit(ctx, preferredRegion, types.UnitAllocateRequest{
				RoomID:            roomID,
				IsPrivate:         false,
				GameMode:          normMode,
				AiDifficulty:      validDiff,
				MasterCallbackURL: masterCallback,
				Slots:             slots,
			})
			cancel()
			if err != nil {
				allocErr = err
			} else {
				roomID = resp.RoomID
				ticketsByUser = resp.Tickets
				unitURL = resp.UnitURL
				wsBaseURL = resp.WsBaseURL
			}
		}
	} else {
		if m.cfg.RoomManager == nil {
			allocErr = fmt.Errorf("local room manager unavailable")
		} else {
			_, tMap, err := m.cfg.RoomManager.AllocateRoom(types.RoomInit{
				RoomID:       roomID,
				IsPrivate:    false,
				GameMode:     normMode,
				AiDifficulty: validDiff,
				Slots:        slots,
			})
			if err != nil {
				allocErr = err
			} else {
				ticketsByUser = tMap
				unitURL = strings.TrimRight(strings.TrimSpace(m.cfg.PublicURL), "/")
				if unitURL == "" {
					unitURL = group[0].hostBaseURL
				}
				wsBaseURL = cluster.HttpToWsURL(unitURL)
			}
		}
	}

	if allocErr != nil {
		log.Printf("[matchmaker] room allocation failed (%s): %v", m.cfg.Mode, allocErr)
		m.mu.Lock()
		for _, tk := range group {
			if cur, exists := m.tickets[tk.id]; exists && cur == tk {
				tk.state = stateQueued
				tk.proposalID = ""
				tk.conn.sendJSON(map[string]any{"t": "requeued"})
			}
		}
		m.mu.Unlock()
		return
	}

	m.mu.Lock()
	for _, tk := range group {
		delete(m.tickets, tk.id)
	}
	m.mu.Unlock()

	for _, tk := range group {
		userTicket := ticketsByUser[tk.userID]
		resolvedUnit := unitURL
		if resolvedUnit == "" {
			resolvedUnit = tk.hostBaseURL
		}
		resolvedWsBase := wsBaseURL
		if resolvedWsBase == "" {
			resolvedWsBase = cluster.HttpToWsURL(resolvedUnit)
		}
		wsFullURL := BuildRoomWsURL(resolvedWsBase, roomID, userTicket)

		tk.conn.sendJSON(map[string]any{
			"t":       "matched",
			"roomId":  roomID,
			"ticket":  userTicket,
			"region":  tk.region,
			"unitUrl": resolvedUnit,
			"wsUrl":   wsFullURL,
		})

		go func(c *mmConn) {
			time.Sleep(1 * time.Second)
			c.close(websocket.CloseNormalClosure, "matched")
		}(tk.conn)
	}
}

// BuildRoomWsURL constructs a full WebSocket URL to connect to a room on a GAME_UNIT or ALL_IN_ONE node.
func BuildRoomWsURL(wsBaseURL, roomID, ticket string) string {
	base := strings.TrimRight(strings.TrimSpace(wsBaseURL), "/")
	q := url.Values{}
	q.Set("v", strconv.Itoa(catalog.ProtocolVersion))
	if ticket != "" {
		q.Set("ticket", ticket)
	}
	return fmt.Sprintf("%s/ws/room/%s?%s", base, url.PathEscape(roomID), q.Encode())
}

func inferRequestBaseURL(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	host := strings.TrimSpace(r.Header.Get("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(r.Host)
	}
	if host == "" {
		host = "127.0.0.1:8787"
	}
	return scheme + "://" + host
}

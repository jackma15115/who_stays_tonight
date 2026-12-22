package room

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/gorilla/websocket"

	"overtime-liars/go-server/internal/auth"
	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/cluster"
	"overtime-liars/go-server/internal/db"
	"overtime-liars/go-server/internal/engine"
	"overtime-liars/go-server/internal/types"
)

const (
	chatRateLimitMs       = 1200
	emojiRateLimitMs      = 800
	poseRateLimitMs       = 55
	botReactCooldownMs    = 1400
	chatMaxRunes          = 120
	chatHistoryLimit      = 50
	actionIDRingLimit     = 20
	staleAutoTurnWindowMs = 2500
	outdatedMsg           = "Client outdated, please refresh / 客户端版本已更新，请刷新页面"

	wsWriteWait      = 8 * time.Second
	wsPongWait       = 75 * time.Second
	wsPingPeriod     = 30 * time.Second
	wsMaxMessageSize = 2048

	idleEndedRoomTTL = 5 * time.Minute
	idleLobbyRoomTTL = 20 * time.Minute
	reapInterval     = 30 * time.Second
)

var (
	ErrRoomNotFound    = errors.New("room not found")
	ErrRoomConflict    = errors.New("room already active")
	ErrRoomNotJoinable = errors.New("room is full or already started")
)

// ManagerConfig configures the authoritative RoomManager.
type ManagerConfig struct {
	Mode              types.ServerMode
	GameSecret        string
	ClusterSecret     string
	MasterCallbackURL string
	PublicURL         string
	AllowedOrigins    string
	Store             *db.Store // nil in GAME_UNIT mode
	ClusterClient     *cluster.Client
}

// RoomManager manages all active game rooms in memory on an ALL_IN_ONE or GAME_UNIT node.
type RoomManager struct {
	cfg      ManagerConfig
	upgrader websocket.Upgrader

	mu         sync.RWMutex
	rooms      map[string]*Room
	codeToRoom map[string]string

	stopCh chan struct{}
	once   sync.Once
}

// NewRoomManager constructs a RoomManager and starts the idle-room TTL reaper.
func NewRoomManager(cfg ManagerConfig) *RoomManager {
	rm := &RoomManager{
		cfg:        cfg,
		rooms:      make(map[string]*Room),
		codeToRoom: make(map[string]string),
		stopCh:     make(chan struct{}),
	}
	rm.upgrader = websocket.Upgrader{
		ReadBufferSize:  4096,
		WriteBufferSize: 4096,
		CheckOrigin:     rm.checkOrigin,
	}
	go rm.reapLoop()
	return rm
}

func (m *RoomManager) checkOrigin(r *http.Request) bool {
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

// Close stops background cleanup and shuts down all active rooms.
func (m *RoomManager) Close() {
	m.once.Do(func() {
		close(m.stopCh)
		m.mu.Lock()
		rooms := make([]*Room, 0, len(m.rooms))
		for _, r := range m.rooms {
			rooms = append(rooms, r)
		}
		m.rooms = make(map[string]*Room)
		m.codeToRoom = make(map[string]string)
		m.mu.Unlock()

		for _, r := range rooms {
			r.shutdown()
		}
	})
}

func (m *RoomManager) reapLoop() {
	ticker := time.NewTicker(reapInterval)
	defer ticker.Stop()
	for {
		select {
		case <-m.stopCh:
			return
		case <-ticker.C:
			m.reapIdleRooms()
		}
	}
}

func (m *RoomManager) reapIdleRooms() {
	nowMs := time.Now().UnixMilli()
	var stale []*Room

	m.mu.Lock()
	for id, r := range m.rooms {
		if r.isStale(nowMs) {
			stale = append(stale, r)
			delete(m.rooms, id)
			if r.code != "" {
				if mapped, ok := m.codeToRoom[r.code]; ok && mapped == id {
					delete(m.codeToRoom, r.code)
				}
			}
		}
	}
	m.mu.Unlock()

	for _, r := range stale {
		r.shutdown()
	}
}

// Stats returns the live count of active rooms and connected WebSocket players on this node.
func (m *RoomManager) Stats() (activeRooms, activePlayers int) {
	m.mu.RLock()
	rooms := make([]*Room, 0, len(m.rooms))
	for _, r := range m.rooms {
		rooms = append(rooms, r)
	}
	m.mu.RUnlock()

	for _, r := range rooms {
		isActive, players := r.stats()
		if isActive {
			activeRooms++
		}
		activePlayers += players
	}
	return activeRooms, activePlayers
}

// GetRoom looks up a room by its roomId (or normalized c-<CODE>).
func (m *RoomManager) GetRoom(roomID string) *Room {
	norm := normalizeRoomID(roomID)
	m.mu.RLock()
	defer m.mu.RUnlock()
	if r, ok := m.rooms[norm]; ok {
		return r
	}
	if r, ok := m.rooms[roomID]; ok {
		return r
	}
	return nil
}

// GetRoomByCode looks up a private room by its 6-character code.
func (m *RoomManager) GetRoomByCode(code string) *Room {
	clean := normalizeCode(code)
	if clean == "" {
		return nil
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	if id, ok := m.codeToRoom[clean]; ok {
		return m.rooms[id]
	}
	return m.rooms["c-"+clean]
}

// AllocateRoom initializes an authoritative room and mints signed RoomTickets for each initial human slot.
func (m *RoomManager) AllocateRoom(init types.RoomInit) (*Room, map[string]string, error) {
	init.RoomID = normalizeRoomID(init.RoomID)
	if init.RoomID == "" {
		init.RoomID = "m-" + auth.RandomHex(8)
	}
	init.Code = normalizeCode(init.Code)
	init.GameMode = catalog.ParseGameMode(init.GameMode)
	init.AiDifficulty = catalog.ParseAiDifficulty(init.AiDifficulty, 1)
	if strings.TrimSpace(init.MasterCallbackURL) == "" {
		init.MasterCallbackURL = m.cfg.MasterCallbackURL
	}

	m.mu.Lock()
	if existing, ok := m.rooms[init.RoomID]; ok {
		if !existing.isEnded() {
			m.mu.Unlock()
			return nil, nil, ErrRoomConflict
		}
		existing.shutdown()
		delete(m.rooms, init.RoomID)
	}
	if init.Code != "" {
		if prevID, ok := m.codeToRoom[init.Code]; ok {
			if prevRoom, exists := m.rooms[prevID]; exists && !prevRoom.isEnded() {
				m.mu.Unlock()
				return nil, nil, ErrRoomConflict
			}
		}
	}

	nowMs := time.Now().UnixMilli()
	st := engine.CreateTableState(init)
	if !init.IsPrivate && len(st.Seats) == catalog.TableSize && st.Phase == "lobby" {
		engine.StartNewRound(st, nowMs)
	}

	rm := newRoom(m, init, st, nowMs)
	engine.DirectorSync(st, nowMs)
	m.rooms[init.RoomID] = rm
	if init.Code != "" {
		m.codeToRoom[init.Code] = init.RoomID
	}
	m.mu.Unlock()

	rm.armInitialTimer()

	exp := nowMs + auth.TicketTTLMs
	tickets := make(map[string]string)
	for idx, slot := range init.Slots {
		if slot.Bot || slot.UserID == nil || *slot.UserID == "" {
			continue
		}
		uid := *slot.UserID
		tok, err := auth.SignToken(m.cfg.GameSecret, auth.RoomTicket{
			K: "t",
			R: init.RoomID,
			U: uid,
			N: slot.Name,
			C: slot.CharID,
			O: slot.OutfitID,
			S: idx,
			J: auth.RandomHex(8),
			E: exp,
		})
		if err != nil {
			return nil, nil, err
		}
		tickets[uid] = tok
	}

	return rm, tickets, nil
}

// BuildJoinTicket validates whether a user can join/rejoin a room and mints a fresh signed RoomTicket.
func (m *RoomManager) BuildJoinTicket(req types.UnitJoinTokenRequest) (*types.UnitJoinTokenResponse, error) {
	cleanCode := normalizeCode(req.Code)
	var rm *Room
	if req.RoomID != "" {
		rm = m.GetRoom(req.RoomID)
	}
	if rm == nil && cleanCode != "" {
		rm = m.GetRoomByCode(cleanCode)
	}
	if rm == nil {
		return nil, ErrRoomNotFound
	}

	seatSlot, gameMode, roomCode, canJoin := rm.inspectJoinability(req.User.UserID)
	if !canJoin {
		return nil, ErrRoomNotJoinable
	}

	charID := strings.TrimSpace(req.User.CharID)
	if charID == "" {
		charID = "char_m1"
	}
	outfitID := strings.TrimSpace(req.User.OutfitID)
	if outfitID == "" {
		outfitID = "outfit_m1_1"
	}
	name := strings.TrimSpace(req.User.Name)
	if name == "" {
		name = "Player"
	}

	tok, err := auth.SignToken(m.cfg.GameSecret, auth.RoomTicket{
		K: "t",
		R: rm.id,
		U: req.User.UserID,
		N: name,
		C: charID,
		O: outfitID,
		S: seatSlot,
		J: auth.RandomHex(8),
		E: time.Now().UnixMilli() + auth.TicketTTLMs,
	})
	if err != nil {
		return nil, err
	}

	pubURL := strings.TrimRight(strings.TrimSpace(m.cfg.PublicURL), "/")
	return &types.UnitJoinTokenResponse{
		OK:        true,
		RoomID:    rm.id,
		Code:      roomCode,
		GameMode:  gameMode,
		Ticket:    tok,
		UnitURL:   pubURL,
		WsBaseURL: cluster.HttpToWsURL(pubURL),
	}, nil
}

// clientConn wraps a single player's WebSocket connection with a dedicated writer goroutine.
type clientConn struct {
	ws        *websocket.Conn
	userID    string
	seat      int
	sendCh    chan []byte
	closeOnce sync.Once
	closedCh  chan struct{}
}

func newClientConn(ws *websocket.Conn, userID string, seat int) *clientConn {
	c := &clientConn{
		ws:       ws,
		userID:   userID,
		seat:     seat,
		sendCh:   make(chan []byte, 64),
		closedCh: make(chan struct{}),
	}
	go c.writePump()
	return c
}

func (c *clientConn) sendJSON(v any) {
	data, err := json.Marshal(v)
	if err != nil {
		return
	}
	c.sendRaw(data)
}

func (c *clientConn) sendRaw(data []byte) {
	select {
	case <-c.closedCh:
		return
	default:
	}
	select {
	case c.sendCh <- data:
	default:
		// Drop slow client rather than stalling authoritative room state.
		c.close(websocket.ClosePolicyViolation, "slow consumer")
	}
}

func (c *clientConn) close(code int, reason string) {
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

func (c *clientConn) writePump() {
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

type wsPoseOutgoing struct {
	T          string  `json:"t"`
	Seat       int     `json:"seat"`
	Yaw        float64 `json:"yaw"`
	Pitch      float64 `json:"pitch"`
	Lean       float64 `json:"lean"`
	Gesture    string  `json:"gesture"`
	LookAtSeat *int    `json:"lookAtSeat"`
	Ts         int64   `json:"ts"`
	// FromAct is true when this frame only stands in for an "act" message sent just before it.
	FromAct bool `json:"fromAct,omitempty"`
}

func poseFrameToWire(pf engine.SeatPoseFrame) wsPoseOutgoing {
	var lookAt *int
	if pf.LookAtSeat != nil {
		v := *pf.LookAtSeat
		lookAt = &v
	}
	return wsPoseOutgoing{
		T:          "pose",
		Seat:       pf.Seat,
		Yaw:        pf.Yaw,
		Pitch:      pf.Pitch,
		Lean:       pf.Lean,
		Gesture:    pf.Gesture,
		LookAtSeat: lookAt,
		Ts:         pf.Ts,
	}
}

// Room is a concurrency-safe authoritative table actor.
type Room struct {
	mgr                 *RoomManager
	id                  string
	code                string
	masterCallbackURL   string
	defaultAiDifficulty int

	mu               sync.Mutex
	st               *engine.TableState
	sockets          map[int]*clientConn
	nonceOwners      map[string]string // ticket.J -> bound userID (allows 30m same-user reconnects)
	readySeats       map[int]struct{}
	chatHistory      []types.ChatMessage
	lastChatAt       map[int]int64
	lastEmojiAt      map[int]int64
	seatPoses        map[int]engine.SeatPoseFrame // pure in-memory pose cache (zero disk writes)
	lastPoseAt       map[int]int64
	lastBotReactAt   map[int]int64
	processedActions map[int][]string // seat -> last 20 processed actionIds
	lastAutoActAt    map[int]int64    // seat -> timestamp of server timeout fallback
	settled          bool
	matchSeq         int
	stateSeq         uint64
	lastActivityMs   int64
	timer            *time.Timer
	timerGen         uint64
	closed           bool
}

func newRoom(mgr *RoomManager, init types.RoomInit, st *engine.TableState, nowMs int64) *Room {
	return &Room{
		mgr:                 mgr,
		id:                  init.RoomID,
		code:                init.Code,
		masterCallbackURL:   init.MasterCallbackURL,
		defaultAiDifficulty: init.AiDifficulty,
		st:                  st,
		sockets:             make(map[int]*clientConn),
		nonceOwners:         make(map[string]string),
		readySeats:          make(map[int]struct{}),
		chatHistory:         make([]types.ChatMessage, 0, 16),
		lastChatAt:          make(map[int]int64),
		lastEmojiAt:         make(map[int]int64),
		seatPoses:           make(map[int]engine.SeatPoseFrame),
		lastPoseAt:          make(map[int]int64),
		lastBotReactAt:      make(map[int]int64),
		processedActions:    make(map[int][]string),
		lastAutoActAt:       make(map[int]int64),
		lastActivityMs:      nowMs,
	}
}

func (r *Room) ID() string   { return r.id }
func (r *Room) Code() string { return r.code }

func (r *Room) GameMode() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.st.GameMode
}

func (r *Room) isEnded() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.st == nil || r.st.Phase == "ended"
}

func (r *Room) isStale(nowMs int64) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.st == nil {
		return true
	}
	if len(r.sockets) > 0 {
		return false
	}
	idle := time.Duration(nowMs-r.lastActivityMs) * time.Millisecond
	if r.st.Phase == "ended" && idle >= idleEndedRoomTTL {
		return true
	}
	if r.st.Phase == "lobby" && idle >= idleLobbyRoomTTL {
		return true
	}
	return false
}

func (r *Room) stats() (active bool, players int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.st == nil {
		return false, 0
	}
	players = len(r.sockets)
	active = r.st.Phase != "ended" || players > 0
	return active, players
}

func (r *Room) inspectJoinability(userID string) (seatSlot int, gameMode string, code string, canJoin bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.st == nil {
		return -1, "", r.code, false
	}
	for i := range r.st.Seats {
		uid := r.st.Seats[i].UserID
		if uid != nil && *uid == userID {
			return i, r.st.GameMode, r.code, true
		}
	}
	if r.st.IsPrivate && r.st.Phase == "lobby" && len(r.st.Seats) < catalog.TableSize {
		return -1, r.st.GameMode, r.code, true
	}
	return -1, r.st.GameMode, r.code, false
}

func (r *Room) armInitialTimer() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.scheduleTimerLocked(time.Now().UnixMilli())
}

func (r *Room) shutdown() {
	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		return
	}
	r.closed = true
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	conns := make([]*clientConn, 0, len(r.sockets))
	for _, c := range r.sockets {
		conns = append(conns, c)
	}
	r.sockets = make(map[int]*clientConn)
	r.mu.Unlock()

	for _, c := range conns {
		c.close(websocket.CloseGoingAway, "room closed")
	}
}

func (r *Room) emitBotPoseLocked(
	botSeat int,
	event engine.BotPoseEvent,
	targetSeat *int,
	starerSeat *int,
	nowMs int64,
) {
	if r.st == nil || botSeat < 0 || botSeat >= len(r.st.Seats) {
		return
	}
	seat := &r.st.Seats[botSeat]
	if !seat.Bot || !seat.Alive {
		return
	}
	isBluff, hasTrap, danger := engine.InspectBotSeatPsychState(r.st, botSeat)
	diff := catalog.ParseAiDifficulty(seat.Difficulty, r.defaultAiDifficulty)
	frame := engine.EvaluateBotPoseBT(engine.BotPoseContext{
		BotSeat:     botSeat,
		Difficulty:  diff,
		Event:       event,
		IsBluff:     isBluff,
		HasTrapCard: hasTrap,
		TargetSeat:  targetSeat,
		StarerSeat:  starerSeat,
		DangerRatio: danger,
	}, nowMs)
	r.seatPoses[botSeat] = frame
	r.broadcastJSONLocked(poseFrameToWire(frame))
	// The same reaction as a named act, for clients that render acts.
	act, actTarget := engine.PoseToAct(frame)
	r.broadcastActLocked(botSeat, act, actTarget, 1_400, 0.7, nowMs)
}

func (r *Room) broadcastActLocked(seat int, act string, targetSeat int, durMs int, intensity float64, nowMs int64) {
	var target any
	if targetSeat >= 0 {
		target = targetSeat
	}
	r.broadcastJSONLocked(map[string]any{
		"t":          "act",
		"seat":       seat,
		"act":        act,
		"targetSeat": target,
		"durMs":      durMs,
		"intensity":  intensity,
		"ts":         nowMs,
	})
}

// flushBotCuesLocked sends what the director has queued for this moment: acts, emoji and spoken
// lines of the AI seats.
func (r *Room) flushBotCuesLocked(nowMs int64) {
	if r.st == nil {
		return
	}
	for _, cue := range engine.DirectorPopDue(r.st, nowMs) {
		r.sendBotCueLocked(cue, nowMs)
	}
}

func (r *Room) sendBotCueLocked(cue engine.BotCue, nowMs int64) {
	if r.st == nil || cue.Seat < 0 || cue.Seat >= len(r.st.Seats) {
		return
	}
	name := r.st.Seats[cue.Seat].Name
	switch cue.Kind {
	case engine.CueAct:
		r.broadcastActLocked(cue.Seat, cue.Act, cue.TargetSeat, cue.DurMs, cue.Intensity, nowMs)
		// Clients that only know poses get the nearest pose instead.
		if frame, ok := engine.ActToPose(cue, nowMs); ok {
			r.seatPoses[cue.Seat] = frame
			wire := poseFrameToWire(frame)
			wire.FromAct = true
			r.broadcastJSONLocked(wire)
		}
	case engine.CueMutter:
		r.broadcastJSONLocked(map[string]any{"t": "mutter", "seat": cue.Seat, "ts": nowMs})
	case engine.CueEmoji:
		cm := types.ChatMessage{
			ID:    "e_" + auth.RandomHex(6),
			Seat:  cue.Seat,
			Name:  name,
			Emoji: cue.Emoji,
			Ts:    nowMs,
		}
		r.broadcastJSONLocked(map[string]any{"t": "chat", "msg": cm})
		r.broadcastJSONLocked(map[string]any{
			"t":         "emoji",
			"seatIndex": cue.Seat,
			"emoji":     cue.Emoji,
			"username":  name,
			"ts":        nowMs,
		})
	case engine.CueChat:
		text := engine.BotLinesZh[cue.LineKey]
		if text == "" {
			return
		}
		cm := types.ChatMessage{
			ID:   "c_" + auth.RandomHex(6),
			Seat: cue.Seat,
			Name: name,
			Text: text,
			Key:  cue.LineKey,
			Ts:   nowMs,
		}
		r.chatHistory = append(r.chatHistory, cm)
		if len(r.chatHistory) > chatHistoryLimit {
			r.chatHistory = append([]types.ChatMessage(nil), r.chatHistory[len(r.chatHistory)-chatHistoryLimit:]...)
		}
		r.broadcastJSONLocked(map[string]any{"t": "chat", "msg": cm})
	}
}

type wsJoinIdentity struct {
	userID   string
	name     string
	charID   string
	outfitID string
	slot     int
	hasSlot  bool
	nonce    string
}

// HandleWebSocket authenticates and upgrades a player's WebSocket connection into this Room.
func (r *Room) HandleWebSocket(w http.ResponseWriter, req *http.Request) {
	if !websocket.IsWebSocketUpgrade(req) {
		http.Error(w, "expected websocket", http.StatusUpgradeRequired)
		return
	}

	q := req.URL.Query()
	if vStr := strings.TrimSpace(q.Get("v")); vStr != "" {
		if vNum, err := strconv.Atoi(vStr); err != nil || vNum != catalog.ProtocolVersion {
			conn, upErr := r.mgr.upgrader.Upgrade(w, req, nil)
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

	ident, status, errMsg := r.authenticateJoin(req)
	if ident == nil {
		http.Error(w, errMsg, status)
		return
	}

	seatIdx, claimErr := r.claimSeat(ident)
	if claimErr != nil {
		http.Error(w, claimErr.Error(), http.StatusForbidden)
		return
	}

	ws, err := r.mgr.upgrader.Upgrade(w, req, nil)
	if err != nil {
		return
	}

	conn := newClientConn(ws, ident.userID, seatIdx)

	r.mu.Lock()
	if r.closed {
		r.mu.Unlock()
		conn.close(websocket.CloseGoingAway, "room closed")
		return
	}
	nowMs := time.Now().UnixMilli()
	r.lastActivityMs = nowMs
	wasPaused := !r.hasConnectedHumanLocked()
	prev := r.sockets[seatIdx]
	r.sockets[seatIdx] = conn
	if seatIdx >= 0 && seatIdx < len(r.st.Seats) {
		r.st.Seats[seatIdx].Connected = true
		r.st.Seats[seatIdx].DisconnectedAtMs = 0
		if wasPaused && r.st.Phase != "lobby" && r.st.Phase != "ended" && r.st.DeadlineMs > 0 && r.st.DeadlineMs < nowMs+5_000 {
			r.st.DeadlineMs = nowMs + 5_000
		}
		if r.st.Phase == "lobby" {
			r.st.Seats[seatIdx].Name = ident.name
			r.st.Seats[seatIdx].CharID = ident.charID
			r.st.Seats[seatIdx].OutfitID = ident.outfitID
		}
	}
	r.broadcastStateLocked(nowMs, -1, "")
	historySnapshot := make([]types.ChatMessage, len(r.chatHistory))
	copy(historySnapshot, r.chatHistory)
	poseSnapshot := make([]engine.SeatPoseFrame, 0, len(r.seatPoses))
	for _, pf := range r.seatPoses {
		poseSnapshot = append(poseSnapshot, pf)
	}
	r.scheduleTimerLocked(nowMs)
	r.mu.Unlock()

	if prev != nil {
		prev.close(websocket.CloseNormalClosure, "reconnected")
	}

	for _, cm := range historySnapshot {
		conn.sendJSON(map[string]any{"t": "chat", "msg": cm})
	}
	for _, pf := range poseSnapshot {
		conn.sendJSON(poseFrameToWire(pf))
	}

	r.readLoop(conn, seatIdx)
}

func (r *Room) authenticateJoin(req *http.Request) (*wsJoinIdentity, int, string) {
	q := req.URL.Query()
	ticketStr := strings.TrimSpace(q.Get("ticket"))
	if ticketStr != "" {
		rt, err := auth.VerifyRoomTicket(r.mgr.cfg.GameSecret, ticketStr)
		if err != nil || rt == nil {
			return nil, http.StatusForbidden, "bad ticket"
		}
		if normalizeRoomID(rt.R) != r.id {
			return nil, http.StatusForbidden, "ticket room mismatch"
		}
		name := strings.TrimSpace(rt.N)
		if name == "" {
			name = "Player"
		}
		charID := strings.TrimSpace(rt.C)
		if charID == "" {
			charID = "char_m1"
		}
		outfitID := strings.TrimSpace(rt.O)
		if outfitID == "" {
			outfitID = "outfit_m1_1"
		}
		return &wsJoinIdentity{
			userID:   rt.U,
			name:     name,
			charID:   charID,
			outfitID: outfitID,
			slot:     rt.S,
			hasSlot:  true,
			nonce:    rt.J,
		}, 0, ""
	}

	// Fallback token authentication (used in ALL_IN_ONE when joining a private room without a ticket param)
	tokenStr := extractBearerOrQueryToken(req)
	if tokenStr == "" {
		return nil, http.StatusUnauthorized, "missing ticket or token"
	}
	ut, err := auth.VerifyUserToken(r.mgr.cfg.GameSecret, tokenStr)
	if err != nil || ut == nil {
		return nil, http.StatusUnauthorized, "bad token"
	}

	name := ut.N
	charID := "char_m1"
	outfitID := "outfit_m1_1"
	if r.mgr.cfg.Store != nil {
		prof, dbErr := r.mgr.cfg.Store.GetUserProfile(ut.U)
		if dbErr != nil || prof == nil {
			return nil, http.StatusNotFound, "user not found"
		}
		name = prof.Username
		charID = prof.EquippedCharID
		outfitID = prof.EquippedOutfitID
	}
	if name == "" {
		name = "Player"
	}

	return &wsJoinIdentity{
		userID:   ut.U,
		name:     name,
		charID:   charID,
		outfitID: outfitID,
		slot:     -1,
		hasSlot:  false,
	}, 0, ""
}

func (r *Room) claimSeat(ident *wsJoinIdentity) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.st == nil {
		return -1, errors.New("room closed")
	}

	// 0. Nonce ownership check: a ticket nonce is bound to its first userID owner,
	// permitting seamless 30-minute mid-match reconnects by the same user while blocking any other user.
	if ident.nonce != "" {
		if owner, exists := r.nonceOwners[ident.nonce]; exists && owner != ident.userID {
			return -1, errors.New("ticket bound to another user")
		}
	}

	// 1. Check if user is already seated (supports seamless mid-match reconnects).
	seatIdx := -1
	for i := range r.st.Seats {
		uid := r.st.Seats[i].UserID
		if uid != nil && *uid == ident.userID {
			seatIdx = i
			break
		}
	}
	if seatIdx >= 0 && ident.hasSlot && ident.slot >= 0 && ident.slot != seatIdx {
		return -1, errors.New("ticket slot mismatch")
	}

	// 2. Dynamic private-room lobby join (ticket with s == -1 or fallback token in ALL_IN_ONE).
	if seatIdx < 0 && r.st.IsPrivate && r.st.Phase == "lobby" && len(r.st.Seats) < catalog.TableSize {
		seatIdx = len(r.st.Seats)
		uidCopy := ident.userID
		r.st.Seats = append(r.st.Seats, engine.SeatState{
			PublicSeat: types.PublicSeat{
				Seat:         seatIdx,
				UserID:       &uidCopy,
				Name:         ident.name,
				Bot:          false,
				Difficulty:   r.defaultAiDifficulty,
				CharID:       ident.charID,
				OutfitID:     ident.outfitID,
				Alive:        true,
				Connected:    true,
				HandCount:    0,
				CheckedApps:  []string{},
				OvertimeApp:  nil,
				EnergyDrinks: 0,
			},
			Hand:    []string{},
			Dice:    []int{},
			BombApp: engine.RandomBombApp(),
		})
	}

	if seatIdx < 0 {
		return -1, errors.New("room full or unauthorized")
	}
	if ident.nonce != "" {
		r.nonceOwners[ident.nonce] = ident.userID
	}
	return seatIdx, nil
}

type incomingRoomMsg struct {
	T            string   `json:"t"`
	Ts           int64    `json:"ts"`
	Night        *float64 `json:"night"`
	ActionID     string   `json:"actionId"`
	Text         string   `json:"text"`
	Emoji        string   `json:"emoji"`
	Yaw          *float64 `json:"yaw"`
	Pitch        *float64 `json:"pitch"`
	Lean         *float64 `json:"lean"`
	Gesture      string   `json:"gesture"`
	LookAtSeat   *int     `json:"lookAtSeat"`
	AiDifficulty *int     `json:"aiDifficulty"`
	Difficulty   *int     `json:"difficulty"`
	CardIndices  []int    `json:"cardIndices"`
	TargetSeat   *int     `json:"targetSeat"`
	App          string   `json:"app"`
	Quantity     int      `json:"quantity"`
	Face         int      `json:"face"`
	CallType     string   `json:"callType"`
	// Item mode: use_item, drop_item, take_break, and play_cards with the stamp on it.
	Item      string `json:"item"`
	Card      string `json:"card"`
	CardIndex *int   `json:"cardIndex"`
	Index     *int   `json:"index"`
	On        bool   `json:"on"`
	Stamp     bool   `json:"stamp"`
}

func (r *Room) hasProcessedActionLocked(seatIdx int, actionID string) bool {
	if actionID == "" {
		return false
	}
	for _, id := range r.processedActions[seatIdx] {
		if id == actionID {
			return true
		}
	}
	return false
}

func (r *Room) recordProcessedActionLocked(seatIdx int, actionID string) {
	if actionID == "" {
		return
	}
	ring := r.processedActions[seatIdx]
	for _, id := range ring {
		if id == actionID {
			return
		}
	}
	ring = append(ring, actionID)
	if len(ring) > actionIDRingLimit {
		ring = append([]string(nil), ring[len(ring)-actionIDRingLimit:]...)
	}
	r.processedActions[seatIdx] = ring
}

func intOr(v *int, missing int) int {
	if v == nil {
		return missing
	}
	return *v
}

func isStaleTurnError(err error) bool {
	if err == nil {
		return false
	}
	m := err.Error()
	return m == "not your turn" || m == "not choosing target" || m == "not your phone check" || m == "nothing to drop" || m == "invalid phase"
}

func (r *Room) isRecentAutoTimeoutForSeatLocked(seatIdx int, nowMs int64, err error) bool {
	if !isStaleTurnError(err) {
		return false
	}
	autoTs := r.lastAutoActAt[seatIdx]
	return autoTs > 0 && nowMs-autoTs <= staleAutoTurnWindowMs
}

func (r *Room) currentHumanActorLocked() int {
	if r.st == nil {
		return -1
	}
	var idx int = -1
	switch r.st.Phase {
	case "playing":
		idx = r.st.TurnSeat
	case "choose_target":
		if r.st.ChooserSeat != nil {
			idx = *r.st.ChooserSeat
		}
	case "phone_check":
		if r.st.PunishedSeat != nil {
			idx = *r.st.PunishedSeat
		}
	}
	if idx >= 0 && idx < len(r.st.Seats) && !r.st.Seats[idx].Bot {
		return idx
	}
	return -1
}

func (r *Room) readLoop(conn *clientConn, seatIdx int) {
	defer func() {
		conn.close(websocket.CloseNormalClosure, "bye")
		r.onDisconnect(conn, seatIdx)
	}()

	conn.ws.SetReadLimit(wsMaxMessageSize)
	_ = conn.ws.SetReadDeadline(time.Now().Add(wsPongWait))
	conn.ws.SetPongHandler(func(string) error {
		_ = conn.ws.SetReadDeadline(time.Now().Add(wsPongWait))
		return nil
	})

	for {
		msgType, raw, err := conn.ws.ReadMessage()
		if err != nil {
			return
		}
		_ = conn.ws.SetReadDeadline(time.Now().Add(wsPongWait))
		if msgType != websocket.TextMessage || len(raw) == 0 || len(raw) > 1024 {
			continue
		}
		var msg incomingRoomMsg
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue
		}
		r.handleClientMessage(conn, seatIdx, msg)
	}
}

func (r *Room) onDisconnect(conn *clientConn, seatIdx int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.st == nil {
		return
	}
	if cur, ok := r.sockets[seatIdx]; ok && cur == conn {
		delete(r.sockets, seatIdx)
		nowMs := time.Now().UnixMilli()
		r.lastActivityMs = nowMs
		if seatIdx >= 0 && seatIdx < len(r.st.Seats) {
			r.st.Seats[seatIdx].Connected = false
			r.st.Seats[seatIdx].DisconnectedAtMs = nowMs
			r.broadcastStateLocked(nowMs, -1, "")
			r.scheduleTimerLocked(nowMs)
		}
	}
}

func sanitizeActionID(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) > 64 {
		s = s[:64]
	}
	return s
}

func (r *Room) handleClientMessage(conn *clientConn, seatIdx int, msg incomingRoomMsg) {
	nowMs := time.Now().UnixMilli()
	if msg.T == "ping" {
		conn.sendJSON(map[string]any{
			"t":        "pong",
			"ts":       msg.Ts,
			"serverTs": nowMs,
		})
		// (its wall clock: the match's is never behind it; the others hear of it with the next state)
		if msg.Night != nil {
			r.mu.Lock()
			if r.st != nil && seatIdx >= 0 && seatIdx < len(r.st.Seats) && !r.st.Seats[seatIdx].Bot {
				engine.ReportNight(r.st, msg.Night, nowMs)
			}
			r.mu.Unlock()
		}
		return
	}

	var settleJob *settlementSnapshot

	r.mu.Lock()
	if r.closed || r.st == nil || r.sockets[seatIdx] != conn {
		r.mu.Unlock()
		return
	}
	r.lastActivityMs = nowMs

	switch msg.T {
	case "pose":
		last := r.lastPoseAt[seatIdx]
		if nowMs-last < poseRateLimitMs {
			r.mu.Unlock()
			return
		}
		r.lastPoseAt[seatIdx] = nowMs
		frame := engine.SanitizeIncomingPose(
			seatIdx,
			msg.Yaw,
			msg.Pitch,
			msg.Lean,
			msg.Gesture,
			msg.LookAtSeat,
			len(r.st.Seats),
			nowMs,
		)
		r.seatPoses[seatIdx] = frame
		r.broadcastJSONLocked(poseFrameToWire(frame))

		// Interactive psychological reaction when a human stares at an alive AI coworker
		if frame.LookAtSeat != nil &&
			(r.st.Phase == "playing" || r.st.Phase == "reveal" || r.st.Phase == "choose_target" || r.st.Phase == "phone_check") {
			tIdx := *frame.LookAtSeat
			if tIdx >= 0 && tIdx < len(r.st.Seats) {
				target := &r.st.Seats[tIdx]
				if target.Bot && target.Alive && nowMs-r.lastBotReactAt[tIdx] >= botReactCooldownMs {
					r.lastBotReactAt[tIdx] = nowMs
					turnCopy := r.st.TurnSeat
					starerCopy := seatIdx
					r.emitBotPoseLocked(tIdx, engine.PoseEventStaredAt, &turnCopy, &starerCopy, nowMs)
					engine.DirectorOnStare(r.st, tIdx, nowMs)
					r.scheduleTimerLocked(nowMs)
				}
			}
		}
		r.mu.Unlock()
		return

	case "chat":
		last := r.lastChatAt[seatIdx]
		if nowMs-last < chatRateLimitMs {
			r.mu.Unlock()
			return
		}
		sanitized := sanitizeChatText(msg.Text)
		if sanitized == "" {
			r.mu.Unlock()
			return
		}
		r.lastChatAt[seatIdx] = nowMs
		name := "Player"
		if seatIdx >= 0 && seatIdx < len(r.st.Seats) && r.st.Seats[seatIdx].Name != "" {
			name = r.st.Seats[seatIdx].Name
		}
		cm := types.ChatMessage{
			ID:   "c_" + auth.RandomHex(6),
			Seat: seatIdx,
			Name: name,
			Text: sanitized,
			Ts:   nowMs,
		}
		r.chatHistory = append(r.chatHistory, cm)
		if len(r.chatHistory) > chatHistoryLimit {
			r.chatHistory = append([]types.ChatMessage(nil), r.chatHistory[len(r.chatHistory)-chatHistoryLimit:]...)
		}
		r.broadcastJSONLocked(map[string]any{"t": "chat", "msg": cm})
		r.mu.Unlock()
		return

	case "emoji":
		last := r.lastEmojiAt[seatIdx]
		if nowMs-last < emojiRateLimitMs {
			r.mu.Unlock()
			return
		}
		if !catalog.IsValidQuickEmoji(msg.Emoji) {
			r.mu.Unlock()
			return
		}
		r.lastEmojiAt[seatIdx] = nowMs
		username := "Player"
		if seatIdx >= 0 && seatIdx < len(r.st.Seats) && r.st.Seats[seatIdx].Name != "" {
			username = r.st.Seats[seatIdx].Name
		}
		cm := types.ChatMessage{
			ID:    "e_" + auth.RandomHex(6),
			Seat:  seatIdx,
			Name:  username,
			Emoji: msg.Emoji,
			Ts:    nowMs,
		}
		r.broadcastJSONLocked(map[string]any{"t": "chat", "msg": cm})
		r.broadcastJSONLocked(map[string]any{
			"t":         "emoji",
			"seatIndex": seatIdx,
			"emoji":     msg.Emoji,
			"username":  username,
			"ts":        nowMs,
		})
		r.mu.Unlock()
		return
	}

	// Idempotent duplicate-packet protection: if seat already processed actionId, silently re-ACK current state.
	actionID := sanitizeActionID(msg.ActionID)
	if actionID != "" && r.hasProcessedActionLocked(seatIdx, actionID) {
		r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
		r.mu.Unlock()
		return
	}

	switch msg.T {
	case "ready":
		if r.st.Phase == "lobby" {
			r.recordProcessedActionLocked(seatIdx, actionID)
			r.readySeats[seatIdx] = struct{}{}
			if len(r.st.Seats) == catalog.TableSize && len(r.readySeats) >= len(r.st.Seats) {
				engine.StartNewRound(r.st, nowMs)
				r.broadcastStateLocked(nowMs, seatIdx, actionID)
				r.scheduleTimerLocked(nowMs)
			} else if actionID != "" {
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			}
		}

	case "start_private", "start_now":
		if r.st.IsPrivate && r.st.Phase == "lobby" && seatIdx == r.st.HostSeat {
			r.recordProcessedActionLocked(seatIdx, actionID)
			diff := r.defaultAiDifficulty
			if msg.AiDifficulty != nil {
				diff = catalog.ParseAiDifficulty(*msg.AiDifficulty, r.defaultAiDifficulty)
			} else if msg.Difficulty != nil {
				diff = catalog.ParseAiDifficulty(*msg.Difficulty, r.defaultAiDifficulty)
			}
			r.defaultAiDifficulty = diff

			usedChars := make(map[string]bool, catalog.TableSize)
			for i := range r.st.Seats {
				usedChars[r.st.Seats[i].CharID] = true
			}
			dressedBots := 0
			for i := range r.st.Seats {
				if catalog.IsDressedBot(r.st.Seats[i].Bot, r.st.Seats[i].OutfitID) {
					dressedBots++
				}
			}
			for len(r.st.Seats) < catalog.TableSize {
				bot := catalog.MakeBotSlot(diff, usedChars, dressedBots)
				usedChars[bot.CharID] = true
				if catalog.IsDressedBot(true, bot.OutfitID) {
					dressedBots++
				}
				idx := len(r.st.Seats)
				r.st.Seats = append(r.st.Seats, engine.SeatState{
					PublicSeat: types.PublicSeat{
						Seat:         idx,
						UserID:       nil,
						Name:         bot.Name,
						Bot:          true,
						Difficulty:   bot.Difficulty,
						CharID:       bot.CharID,
						OutfitID:     bot.OutfitID,
						Alive:        true,
						Connected:    true,
						HandCount:    0,
						CheckedApps:  []string{},
						OvertimeApp:  nil,
						EnergyDrinks: 0,
					},
					Hand:    []string{},
					Dice:    []int{},
					BombApp: engine.RandomBombApp(),
				})
			}
			engine.StartNewRound(r.st, nowMs)
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "rematch":
		if r.st.Phase == "ended" {
			r.recordProcessedActionLocked(seatIdx, actionID)
			r.matchSeq++
			r.settled = false
			r.lastAutoActAt = make(map[int]int64)
			r.seatPoses = make(map[int]engine.SeatPoseFrame)
			r.lastPoseAt = make(map[int]int64)
			r.lastBotReactAt = make(map[int]int64)
			engine.DirectorResetMatch(r.st)
			r.st.Round = 0
			r.st.WinnerSeat = nil
			r.st.RewardCoins = 0
			r.st.RankDeltaWin = 0
			r.st.RankDeltaLoss = 0
			for i := range r.st.Seats {
				s := &r.st.Seats[i]
				s.Alive = true
				s.Hand = []string{}
				s.HandCount = 0
				s.Dice = []int{}
				s.CheckedApps = []string{}
				s.OvertimeApp = nil
				s.EnergyDrinks = 0
				s.BombApp = engine.RandomBombApp()
				s.CaughtLies = 0
				s.HonestPlays = 0
				s.CallOpps = 0
				s.CallsMade = 0
				s.RoundPlayed = []string{}
				if s.Bot {
					s.Difficulty = catalog.ParseAiDifficulty(s.Difficulty, r.defaultAiDifficulty)
				}
			}
			engine.StartNewRound(r.st, nowMs)
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "play_cards":
		if err := engine.ApplyPlay(r.st, seatIdx, msg.CardIndices, msg.Stamp, nowMs); err != nil {
			if r.isRecentAutoTimeoutForSeatLocked(seatIdx, nowMs, err) {
				r.recordProcessedActionLocked(seatIdx, actionID)
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			} else {
				conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
			}
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			settleJob = r.prepareSettlementIfEndedLocked()
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "use_item", "drop_item":
		var err error
		if msg.T == "use_item" {
			use := engine.ItemUse{Item: msg.Item, TargetSeat: intOr(msg.TargetSeat, -1), Card: msg.Card, CardIndex: intOr(msg.CardIndex, -1)}
			err = engine.ApplyUseItem(r.st, seatIdx, use, nowMs)
		} else {
			err = engine.ApplyDropItem(r.st, seatIdx, intOr(msg.Index, -1), nowMs)
		}
		if err != nil {
			if r.isRecentAutoTimeoutForSeatLocked(seatIdx, nowMs, err) {
				r.recordProcessedActionLocked(seatIdx, actionID)
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			} else {
				conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
			}
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "take_break":
		if err := engine.ApplyTakeBreak(r.st, seatIdx, msg.On); err != nil {
			conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			// (a secret choice: a message to anybody else would tell that somebody has made it)
			r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
		}

	case "call_liar":
		if err := engine.ApplyCallLiar(r.st, seatIdx, nowMs, false); err != nil {
			if r.isRecentAutoTimeoutForSeatLocked(seatIdx, nowMs, err) {
				r.recordProcessedActionLocked(seatIdx, actionID)
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			} else {
				conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
			}
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			settleJob = r.prepareSettlementIfEndedLocked()
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "pick_target":
		if err := engine.ApplyPickTarget(r.st, seatIdx, intOr(msg.TargetSeat, 0), nowMs); err != nil {
			if r.isRecentAutoTimeoutForSeatLocked(seatIdx, nowMs, err) {
				r.recordProcessedActionLocked(seatIdx, actionID)
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			} else {
				conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
			}
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			settleJob = r.prepareSettlementIfEndedLocked()
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "check_phone", "phone_tap":
		if err := engine.ApplyPhoneCheck(r.st, seatIdx, msg.App, nowMs); err != nil {
			if r.isRecentAutoTimeoutForSeatLocked(seatIdx, nowMs, err) {
				r.recordProcessedActionLocked(seatIdx, actionID)
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			} else {
				conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
			}
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			settleJob = r.prepareSettlementIfEndedLocked()
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "dice_bid":
		if err := engine.ApplyDiceBid(r.st, seatIdx, msg.Quantity, msg.Face, nowMs); err != nil {
			if r.isRecentAutoTimeoutForSeatLocked(seatIdx, nowMs, err) {
				r.recordProcessedActionLocked(seatIdx, actionID)
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			} else {
				conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
			}
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			settleJob = r.prepareSettlementIfEndedLocked()
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}

	case "dice_call":
		callType := "liar"
		if msg.CallType == "spot_on" {
			callType = "spot_on"
		}
		if err := engine.ApplyDiceCall(r.st, seatIdx, callType, nowMs); err != nil {
			if r.isRecentAutoTimeoutForSeatLocked(seatIdx, nowMs, err) {
				r.recordProcessedActionLocked(seatIdx, actionID)
				r.sendStateToSeatLocked(seatIdx, nowMs, actionID)
			} else {
				conn.sendJSON(map[string]any{"t": "error", "msg": err.Error()})
			}
		} else {
			r.recordProcessedActionLocked(seatIdx, actionID)
			settleJob = r.prepareSettlementIfEndedLocked()
			r.broadcastStateLocked(nowMs, seatIdx, actionID)
			r.scheduleTimerLocked(nowMs)
		}
	}
	r.mu.Unlock()

	if settleJob != nil {
		go r.executeSettlement(settleJob)
	}
}

func (r *Room) hasConnectedHumanLocked() bool {
	if r.st == nil {
		return false
	}
	humanCount := 0
	for i := range r.st.Seats {
		if !r.st.Seats[i].Bot {
			humanCount++
			if r.st.Seats[i].Connected {
				return true
			}
		}
	}
	return humanCount == 0
}

func (r *Room) scheduleTimerLocked(nowMs int64) {
	if r.timer != nil {
		r.timer.Stop()
		r.timer = nil
	}
	// (with nobody connected the match goes on, its AI seats faster, and the seats of whoever left play themselves to the
	// end: the pay and the result are written all the same, and a loss is not escaped by closing the tab)
	if r.closed || r.st == nil || r.st.Phase == "lobby" || (r.st.Phase == "ended" && !r.hasConnectedHumanLocked()) {
		return
	}

	// Wake up for the next phase deadline or bot move, or earlier if an AI seat has an act or an
	// emote due before that. After the match only the last reactions are left to send.
	cueAt := engine.DirectorNextCueAt(r.st)
	var nextMs int64
	if r.st.Phase == "ended" {
		nextMs = cueAt
	} else {
		nextMs = engine.NextWakeupMs(r.st, nowMs)
		if cueAt > 0 && (nextMs <= 0 || cueAt < nextMs) {
			nextMs = cueAt
		}
	}
	if nextMs <= 0 {
		return
	}
	delayMs := nextMs - nowMs
	if delayMs < 60 {
		delayMs = 60
	}
	r.timerGen++
	gen := r.timerGen
	r.timer = time.AfterFunc(time.Duration(delayMs)*time.Millisecond, func() {
		r.onTimerTick(gen)
	})
}

func (r *Room) onTimerTick(gen uint64) {
	var settleJob *settlementSnapshot

	r.mu.Lock()
	if r.closed || r.st == nil || gen != r.timerGen || (r.st.Phase == "ended" && !r.hasConnectedHumanLocked()) {
		r.mu.Unlock()
		return
	}
	nowMs := time.Now().UnixMilli()
	r.lastActivityMs = nowMs

	r.flushBotCuesLocked(nowMs)

	preActor := r.currentHumanActorLocked()
	discarding := r.st.Phase == "item_discard"
	phaseAdvanced := engine.AdvancePhaseIfDue(r.st, nowMs)
	if phaseAdvanced {
		engine.DirectorSync(r.st, nowMs)
	}
	botStepped := false
	if r.st.Phase != "ended" {
		botStepped = engine.StepBotIfDue(r.st, nowMs)
	}

	if phaseAdvanced || botStepped {
		if preActor >= 0 {
			r.lastAutoActAt[preActor] = nowMs
		}
		if discarding {
			// (a click that comes just too late is no mistake)
			for i := range r.st.Seats {
				r.lastAutoActAt[i] = nowMs
			}
		}
		settleJob = r.prepareSettlementIfEndedLocked()
		r.broadcastStateLocked(nowMs, -1, "")
	}
	r.scheduleTimerLocked(nowMs)
	r.mu.Unlock()

	if settleJob != nil {
		go r.executeSettlement(settleJob)
	}
}

type settlementSnapshot struct {
	matchSeq         int
	matchLogID       string
	gameMode         string
	modeStr          string
	winnerSeat       *int
	winnerUserID     *string
	participants     []string
	maxBotDifficulty int
	winReward        int
	playReward       int
	rpWin            int
	rpLoss           int
}

func (r *Room) prepareSettlementIfEndedLocked() *settlementSnapshot {
	if r.st == nil || r.settled || r.st.Phase != "ended" {
		return nil
	}
	r.settled = true

	participants := make([]string, 0, catalog.TableSize)
	maxBotDiff := r.defaultAiDifficulty
	foundBot := false
	for i := range r.st.Seats {
		s := &r.st.Seats[i]
		if !s.Bot && s.UserID != nil && *s.UserID != "" {
			participants = append(participants, *s.UserID)
		}
		if s.Bot {
			if !foundBot || s.Difficulty > maxBotDiff {
				maxBotDiff = s.Difficulty
				foundBot = true
			}
		}
	}
	maxBotDiff = catalog.ParseAiDifficulty(maxBotDiff, 1)

	var winnerSeatCopy *int
	var winnerUserID *string
	if r.st.WinnerSeat != nil {
		ws := *r.st.WinnerSeat
		winnerSeatCopy = &ws
		if ws >= 0 && ws < len(r.st.Seats) {
			w := &r.st.Seats[ws]
			if !w.Bot && w.UserID != nil && *w.UserID != "" {
				uid := *w.UserID
				winnerUserID = &uid
			}
		}
	}

	isOnlinePvP := len(participants) >= 2
	var winReward, playReward, rpWin, rpLoss int
	if isOnlinePvP {
		winReward = catalog.OnlineWinCoins
		playReward = catalog.OnlinePlayCoins
		rpWin = catalog.RankOnlineWin
		rpLoss = catalog.RankOnlineLoss
	} else {
		winReward = catalog.AiWinCoins[maxBotDiff]
		playReward = catalog.AiPlayCoins
		rpWin = catalog.RankSoloWin[maxBotDiff]
		rpLoss = catalog.RankSoloLoss
	}
	if !catalog.IsRankedMode(r.st.GameMode) {
		rpWin, rpLoss = 0, 0 // (as SettleMatch has it)
	}

	r.st.RewardCoins = winReward
	r.st.RankDeltaWin = rpWin
	r.st.RankDeltaLoss = rpLoss

	matchLogID := r.id
	if r.matchSeq > 0 {
		matchLogID = fmt.Sprintf("%s#%d", r.id, r.matchSeq)
	}
	modeStr := "solo"
	if r.st.IsPrivate {
		modeStr = "private"
	} else if isOnlinePvP {
		modeStr = "online"
	}

	return &settlementSnapshot{
		matchSeq:         r.matchSeq,
		matchLogID:       matchLogID,
		gameMode:         r.st.GameMode,
		modeStr:          modeStr,
		winnerSeat:       winnerSeatCopy,
		winnerUserID:     winnerUserID,
		participants:     participants,
		maxBotDifficulty: maxBotDiff,
		winReward:        winReward,
		playReward:       playReward,
		rpWin:            rpWin,
		rpLoss:           rpLoss,
	}
}

func (r *Room) executeSettlement(job *settlementSnapshot) {
	settlements := make(map[string]types.UserMatchSettlement)

	if len(job.participants) > 0 {
		if r.mgr.cfg.Mode == types.ModeGameUnit {
			if r.masterCallbackURL != "" && r.mgr.cfg.ClusterClient != nil {
				ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
				resp, err := r.mgr.cfg.ClusterClient.CallbackSettleToMaster(ctx, r.masterCallbackURL, types.ClusterSettleRequest{
					RoomID:           job.matchLogID,
					GameMode:         job.gameMode,
					WinnerUserID:     job.winnerUserID,
					Participants:     job.participants,
					Mode:             job.modeStr,
					MaxBotDifficulty: job.maxBotDifficulty,
				})
				cancel()
				if err != nil {
					log.Printf("[room %s] callback settle to master failed: %v", r.id, err)
				} else if resp != nil && resp.Settlements != nil {
					settlements = resp.Settlements
				}
			}
		} else if r.mgr.cfg.Store != nil {
			res, err := r.mgr.cfg.Store.SettleMatch(
				job.matchLogID,
				job.gameMode,
				job.winnerUserID,
				job.participants,
				types.MatchSettleOptions{
					Mode:             job.modeStr,
					MaxBotDifficulty: job.maxBotDifficulty,
					WinReward:        job.winReward,
					PlayReward:       job.playReward,
				},
			)
			if err != nil {
				log.Printf("[room %s] local db settle failed: %v", r.id, err)
			} else if res != nil {
				settlements = res
			}
		}
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.matchSeq != job.matchSeq {
		return
	}
	r.broadcastJSONLocked(map[string]any{
		"t":             "match_result",
		"winnerSeat":    job.winnerSeat,
		"rewardCoins":   job.winReward,
		"rankDeltaWin":  job.rpWin,
		"rankDeltaLoss": job.rpLoss,
		"settlements":   settlements,
	})
}

func (r *Room) sendStateToSeatLocked(seatIdx int, nowMs int64, ackActionID string) {
	if r.st == nil {
		return
	}
	conn, ok := r.sockets[seatIdx]
	if !ok || conn == nil {
		return
	}
	pub := engine.ToPublicState(r.st)
	hand, dice := engine.PersonalView(r.st, seatIdx)
	if hand == nil {
		hand = []string{}
	}
	if dice == nil {
		dice = []int{}
	}
	payload := map[string]any{
		"t":        "state",
		"state":    pub,
		"mySeat":   seatIdx,
		"myHand":   hand,
		"myDice":   dice,
		"serverTs": nowMs,
		"seq":      r.stateSeq,
	}
	if mine := engine.PrivateItemsView(r.st, seatIdx); mine != nil {
		payload["myItems"] = mine
	}
	if ackActionID != "" {
		payload["ackActionId"] = ackActionID
	}
	conn.sendJSON(payload)
}

func (r *Room) broadcastStateLocked(nowMs int64, ackSeat int, ackActionID string) {
	if r.st == nil {
		return
	}
	// Every change of the game passes through here: let the director plan the AI seats for the new moment.
	engine.DirectorSync(r.st, nowMs)
	if len(r.sockets) == 0 {
		return
	}
	r.stateSeq++
	seq := r.stateSeq
	pub := engine.ToPublicState(r.st)
	for seatIdx, conn := range r.sockets {
		hand, dice := engine.PersonalView(r.st, seatIdx)
		if hand == nil {
			hand = []string{}
		}
		if dice == nil {
			dice = []int{}
		}
		payload := map[string]any{
			"t":        "state",
			"state":    pub,
			"mySeat":   seatIdx,
			"myHand":   hand,
			"myDice":   dice,
			"serverTs": nowMs,
			"seq":      seq,
		}
		if mine := engine.PrivateItemsView(r.st, seatIdx); mine != nil {
			payload["myItems"] = mine
		}
		if ackActionID != "" && (ackSeat < 0 || ackSeat == seatIdx) {
			payload["ackActionId"] = ackActionID
		}
		conn.sendJSON(payload)
	}
}

func (r *Room) broadcastJSONLocked(payload any) {
	if len(r.sockets) == 0 {
		return
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return
	}
	for _, conn := range r.sockets {
		conn.sendRaw(raw)
	}
}

func sanitizeChatText(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	for _, r := range raw {
		if r == 0x7F || (r >= 0x00 && r <= 0x1F) || unicode.IsControl(r) {
			continue
		}
		b.WriteRune(r)
	}
	trimmed := strings.TrimSpace(b.String())
	runes := []rune(trimmed)
	if len(runes) > chatMaxRunes {
		runes = runes[:chatMaxRunes]
	}
	return string(runes)
}

func normalizeCode(raw string) string {
	c := strings.ToUpper(strings.TrimSpace(raw))
	c = strings.TrimPrefix(c, "C-")
	return c
}

func normalizeRoomID(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) >= 2 && (strings.HasPrefix(s, "c-") || strings.HasPrefix(s, "C-")) {
		return "c-" + strings.ToUpper(s[2:])
	}
	return s
}

func extractBearerOrQueryToken(req *http.Request) string {
	authHdr := strings.TrimSpace(req.Header.Get("Authorization"))
	if strings.HasPrefix(authHdr, "Bearer ") {
		return strings.TrimSpace(strings.TrimPrefix(authHdr, "Bearer "))
	}
	if strings.HasPrefix(authHdr, "bearer ") {
		return strings.TrimSpace(authHdr[7:])
	}
	return strings.TrimSpace(req.URL.Query().Get("token"))
}

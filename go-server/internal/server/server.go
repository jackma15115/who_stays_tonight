package server

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"overtime-liars/go-server/internal/auth"
	"overtime-liars/go-server/internal/catalog"
	"overtime-liars/go-server/internal/cluster"
	"overtime-liars/go-server/internal/db"
	"overtime-liars/go-server/internal/matchmaker"
	"overtime-liars/go-server/internal/room"
	"overtime-liars/go-server/internal/types"
)

const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

var roomCodeRegex = regexp.MustCompile(`^[A-Z0-9]{6}$`)

// Config holds runtime configuration for the HTTP & WebSocket server across all 3 cluster roles.
type Config struct {
	Mode            types.ServerMode
	Port            string
	DBPath          string
	GameSecret      string
	ClusterSecret   string
	PublicURL       string
	MasterPublicURL string
	GameUnitURLs    string
	Region          string
	StaticDir       string
	AllowedOrigins  string
}

// Server wires HTTP routes, WebSocket endpoints, SQLite persistence (Master/AllInOne),
// Matchmaker (Master/AllInOne), RoomManager (Unit/AllInOne), and Cluster RPCs.
type Server struct {
	cfg           Config
	store         *db.Store
	clusterClient *cluster.Client
	roomMgr       *room.RoomManager
	mm            *matchmaker.Matchmaker
	mux           *http.ServeMux
}

// New initializes a Server according to cfg.Mode.
// When cfg.Mode == GAME_UNIT, no SQLite database is opened.
func New(cfg Config) (*Server, error) {
	cfg.Mode = types.ParseServerMode(strings.ToUpper(strings.TrimSpace(string(cfg.Mode))))
	if strings.TrimSpace(cfg.Port) == "" {
		cfg.Port = "8787"
	}
	if strings.TrimSpace(cfg.GameSecret) == "" {
		cfg.GameSecret = "overtime-liars-dev-secret"
	}
	cfg.Region = catalog.NormalizeRegion(cfg.Region)
	cfg.PublicURL = strings.TrimRight(strings.TrimSpace(cfg.PublicURL), "/")
	cfg.MasterPublicURL = strings.TrimRight(strings.TrimSpace(cfg.MasterPublicURL), "/")
	if strings.TrimSpace(cfg.AllowedOrigins) == "" {
		cfg.AllowedOrigins = "*"
	}

	s := &Server{
		cfg:           cfg,
		clusterClient: cluster.NewClient(cfg.ClusterSecret, cfg.GameUnitURLs),
		mux:           http.NewServeMux(),
	}

	// Open SQLite ONLY in ALL_IN_ONE and GAME_MASTER modes (zero DB on GAME_UNIT).
	if cfg.Mode == types.ModeAllInOne || cfg.Mode == types.ModeGameMaster {
		dbPath := strings.TrimSpace(cfg.DBPath)
		if dbPath == "" {
			dbPath = "./overtime.db"
		}
		st, err := db.Open(dbPath)
		if err != nil {
			return nil, fmt.Errorf("open db (%s): %w", dbPath, err)
		}
		s.store = st
	}

	// Start RoomManager ONLY on nodes that host authoritative game rooms (ALL_IN_ONE & GAME_UNIT).
	if cfg.Mode == types.ModeAllInOne || cfg.Mode == types.ModeGameUnit {
		s.roomMgr = room.NewRoomManager(room.ManagerConfig{
			Mode:              cfg.Mode,
			GameSecret:        cfg.GameSecret,
			ClusterSecret:     cfg.ClusterSecret,
			MasterCallbackURL: cfg.MasterPublicURL,
			PublicURL:         cfg.PublicURL,
			AllowedOrigins:    cfg.AllowedOrigins,
			Store:             s.store,
			ClusterClient:     s.clusterClient,
		})
	}

	// Start Matchmaker ONLY on nodes that accept player matchmaking (ALL_IN_ONE & GAME_MASTER).
	if cfg.Mode == types.ModeAllInOne || cfg.Mode == types.ModeGameMaster {
		s.mm = matchmaker.New(matchmaker.Config{
			Mode:            cfg.Mode,
			PublicURL:       cfg.PublicURL,
			MasterPublicURL: cfg.MasterPublicURL,
			AllowedOrigins:  cfg.AllowedOrigins,
			RoomManager:     s.roomMgr,
			ClusterClient:   s.clusterClient,
		})
	}

	s.registerRoutes()
	return s, nil
}

// Close gracefully stops background workers and closes SQLite if open.
func (s *Server) Close() error {
	if s.mm != nil {
		s.mm.Close()
	}
	if s.roomMgr != nil {
		s.roomMgr.Close()
	}
	if s.store != nil {
		return s.store.Close()
	}
	return nil
}

// Handler returns the root http.Handler with CORS middleware applied.
func (s *Server) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.applyCORS(w, r)
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		s.mux.ServeHTTP(w, r)
	})
}

func (s *Server) registerRoutes() {
	// 1. Health endpoint available across ALL modes
	s.mux.HandleFunc("/api/health", s.handleAPIHealth)

	// 2. Internal cluster endpoints
	s.mux.HandleFunc("/internal/health", s.handleInternalHealth)
	s.mux.HandleFunc("/internal/rooms/allocate", s.handleInternalAllocate)
	s.mux.HandleFunc("/internal/rooms/join-token", s.handleInternalJoinToken)
	s.mux.HandleFunc("/internal/matches/settle", s.handleInternalSettle)

	// 3. Room WebSocket endpoint (/ws/room/:roomId)
	s.mux.HandleFunc("/ws/room/", s.handleRoomWS)

	// 4. Matchmaker WebSocket & Public REST APIs (GAME_MASTER & ALL_IN_ONE only; 404 on GAME_UNIT)
	s.mux.HandleFunc("/ws/match", s.masterOnly(s.handleMatchWS))

	s.mux.HandleFunc("/api/register", s.masterOnly(s.handleRegister))
	s.mux.HandleFunc("/api/auth/register", s.masterOnly(s.handleRegister))
	s.mux.HandleFunc("/api/login", s.masterOnly(s.handleLogin))
	s.mux.HandleFunc("/api/auth/login", s.masterOnly(s.handleLogin))

	s.mux.HandleFunc("/api/catalog", s.masterOnly(s.handleCatalog))
	s.mux.HandleFunc("/api/shop", s.masterOnly(s.handleCatalog))
	s.mux.HandleFunc("/api/region", s.masterOnly(s.handleRegion))
	s.mux.HandleFunc("/api/leaderboard", s.masterOnly(s.handleLeaderboard))

	s.mux.HandleFunc("/api/me", s.masterOnly(s.handleMe))
	s.mux.HandleFunc("/api/profile", s.masterOnly(s.handleMe))
	s.mux.HandleFunc("/api/lang", s.masterOnly(s.handleLang))
	s.mux.HandleFunc("/api/shop/buy", s.masterOnly(s.handleShopBuy))
	s.mux.HandleFunc("/api/shop/equip", s.masterOnly(s.handleShopEquip))
	s.mux.HandleFunc("/api/equip", s.masterOnly(s.handleShopEquip))
	s.mux.HandleFunc("/api/matches", s.masterOnly(s.handleRecentMatches))

	s.mux.HandleFunc("/api/friends", s.masterOnly(s.handleFriendsList))
	s.mux.HandleFunc("/api/friends/request", s.masterOnly(s.handleFriendRequest))
	s.mux.HandleFunc("/api/friends/respond", s.masterOnly(s.handleFriendRespond))
	s.mux.HandleFunc("/api/friends/remove", s.masterOnly(s.handleFriendRemove))
	s.mux.HandleFunc("/api/friends/invite", s.masterOnly(s.handleFriendInvite))
	s.mux.HandleFunc("/api/friends/invite/dismiss", s.masterOnly(s.handleFriendInviteDismiss))

	s.mux.HandleFunc("/api/room", s.masterOnly(s.handleCreatePrivateRoom))
	s.mux.HandleFunc("/api/room/join", s.masterOnly(s.handleJoinPrivateRoom))
	s.mux.HandleFunc("/api/solo", s.masterOnly(s.handleCreateSoloRoom))

	// Catch-all for /api/* (always JSON 404) and root / static SPA assets
	s.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
	})
	s.mux.HandleFunc("/", s.handleRootOrStatic)
}

func (s *Server) isMasterRole() bool {
	return s.cfg.Mode == types.ModeAllInOne || s.cfg.Mode == types.ModeGameMaster
}

func (s *Server) isUnitRole() bool {
	return s.cfg.Mode == types.ModeAllInOne || s.cfg.Mode == types.ModeGameUnit
}

func (s *Server) masterOnly(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.isMasterRole() {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found on GAME_UNIT"})
			return
		}
		next(w, r)
	}
}

func (s *Server) requireClusterSecret(w http.ResponseWriter, r *http.Request) bool {
	provided := r.Header.Get(cluster.HeaderClusterSecret)
	if !cluster.VerifySecret(s.cfg.ClusterSecret, provided) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized cluster request"})
		return false
	}
	return true
}

// ============================================================================
// Health & Static Handlers
// ============================================================================

func (s *Server) handleAPIHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":         true,
		"service":    "overtime-liars-api",
		"version":    catalog.ProtocolVersion,
		"runtime":    "golang",
		"serverMode": s.cfg.Mode,
		"region":     s.cfg.Region,
	})
}

func (s *Server) handleRootOrStatic(w http.ResponseWriter, r *http.Request) {
	staticDir := strings.TrimSpace(s.cfg.StaticDir)
	if staticDir == "" || !s.isMasterRole() {
		if r.URL.Path == "/" && (r.Method == http.MethodGet || r.Method == http.MethodHead) {
			s.handleAPIHealth(w, r)
			return
		}
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
		return
	}

	cleanRel := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	if strings.HasPrefix(cleanRel, "..") {
		http.NotFound(w, r)
		return
	}
	candidate := filepath.Join(staticDir, cleanRel)
	if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
		http.ServeFile(w, r, candidate)
		return
	}
	indexFile := filepath.Join(staticDir, "index.html")
	if _, err := os.Stat(indexFile); err == nil {
		http.ServeFile(w, r, indexFile)
		return
	}
	if r.URL.Path == "/" {
		s.handleAPIHealth(w, r)
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
}

// ============================================================================
// Internal Cluster Endpoints
// ============================================================================

func (s *Server) handleInternalHealth(w http.ResponseWriter, r *http.Request) {
	if !s.isUnitRole() {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
		return
	}
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	if !s.requireClusterSecret(w, r) {
		return
	}

	activeRooms, activePlayers := 0, 0
	if s.roomMgr != nil {
		activeRooms, activePlayers = s.roomMgr.Stats()
	}
	pubURL := s.effectivePublicURL(r)
	writeJSON(w, http.StatusOK, types.UnitHealthResponse{
		OK:            true,
		Runtime:       "golang",
		Mode:          s.cfg.Mode,
		Region:        s.cfg.Region,
		PublicURL:     pubURL,
		WsBaseURL:     cluster.HttpToWsURL(pubURL),
		ActiveRooms:   activeRooms,
		ActivePlayers: activePlayers,
		Ts:            time.Now().UnixMilli(),
	})
}

func (s *Server) handleInternalAllocate(w http.ResponseWriter, r *http.Request) {
	if !s.isUnitRole() || s.roomMgr == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	if !s.requireClusterSecret(w, r) {
		return
	}

	var req types.UnitAllocateRequest
	if err := decodeJSONBody(r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json payload"})
		return
	}

	callbackURL := strings.TrimSpace(req.MasterCallbackURL)
	if callbackURL == "" {
		callbackURL = s.cfg.MasterPublicURL
	}

	rm, tickets, err := s.roomMgr.AllocateRoom(types.RoomInit{
		RoomID:            req.RoomID,
		IsPrivate:         req.IsPrivate,
		GameMode:          req.GameMode,
		AiDifficulty:      req.AiDifficulty,
		Code:              req.Code,
		MasterCallbackURL: callbackURL,
		Slots:             req.Slots,
	})
	if err != nil {
		if errors.Is(err, room.ErrRoomConflict) {
			writeJSON(w, http.StatusConflict, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}

	pubURL := s.effectivePublicURL(r)
	writeJSON(w, http.StatusOK, types.UnitAllocateResponse{
		OK:        true,
		RoomID:    rm.ID(),
		Code:      rm.Code(),
		GameMode:  rm.GameMode(),
		UnitURL:   pubURL,
		WsBaseURL: cluster.HttpToWsURL(pubURL),
		Tickets:   tickets,
	})
}

func (s *Server) handleInternalJoinToken(w http.ResponseWriter, r *http.Request) {
	if !s.isUnitRole() || s.roomMgr == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	if !s.requireClusterSecret(w, r) {
		return
	}

	var req types.UnitJoinTokenRequest
	if err := decodeJSONBody(r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json payload"})
		return
	}

	res, err := s.roomMgr.BuildJoinTicket(req)
	if err != nil {
		if errors.Is(err, room.ErrRoomNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "Room not found"})
			return
		}
		if errors.Is(err, room.ErrRoomNotJoinable) {
			writeJSON(w, http.StatusConflict, map[string]any{"error": "Room is full or already started"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}

	pubURL := s.effectivePublicURL(r)
	if strings.TrimSpace(res.UnitURL) == "" {
		res.UnitURL = pubURL
	}
	if strings.TrimSpace(res.WsBaseURL) == "" {
		res.WsBaseURL = cluster.HttpToWsURL(res.UnitURL)
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleInternalSettle(w http.ResponseWriter, r *http.Request) {
	if !s.isMasterRole() || s.store == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	if !s.requireClusterSecret(w, r) {
		return
	}

	var req types.ClusterSettleRequest
	if err := decodeJSONBody(r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json payload"})
		return
	}

	settlements, err := s.store.SettleMatch(
		req.RoomID,
		req.GameMode,
		req.WinnerUserID,
		req.Participants,
		types.MatchSettleOptions{
			Mode:             req.Mode,
			MaxBotDifficulty: req.MaxBotDifficulty,
		},
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, types.ClusterSettleResponse{
		OK:          true,
		Settlements: settlements,
	})
}

// ============================================================================
// WebSockets (/ws/room/:roomId & /ws/match)
// ============================================================================

func (s *Server) handleRoomWS(w http.ResponseWriter, r *http.Request) {
	if s.cfg.Mode == types.ModeGameMaster {
		writeJSON(w, http.StatusMisdirectedRequest, map[string]any{
			"error": "Room WebSockets are hosted on GAME_UNIT nodes, not GAME_MASTER",
		})
		return
	}
	if s.roomMgr == nil {
		http.Error(w, "room manager unavailable", http.StatusNotFound)
		return
	}

	rawRoomID := strings.TrimPrefix(r.URL.Path, "/ws/room/")
	rawRoomID = strings.Trim(rawRoomID, "/")
	if rawRoomID == "" || strings.Contains(rawRoomID, "/") {
		http.Error(w, "invalid room id", http.StatusBadRequest)
		return
	}
	if len(rawRoomID) >= 2 && (strings.HasPrefix(rawRoomID, "c-") || strings.HasPrefix(rawRoomID, "C-")) {
		rawRoomID = "c-" + strings.ToUpper(rawRoomID[2:])
	}

	rm := s.roomMgr.GetRoom(rawRoomID)
	if rm == nil {
		http.Error(w, "room not found", http.StatusNotFound)
		return
	}
	rm.HandleWebSocket(w, r)
}

func (s *Server) handleMatchWS(w http.ResponseWriter, r *http.Request) {
	ut := s.authenticateUser(r)
	if ut == nil {
		http.Error(w, "bad token", http.StatusUnauthorized)
		return
	}
	profile, err := s.store.GetUserProfile(ut.U)
	if err != nil || profile == nil {
		http.Error(w, "user not found", http.StatusNotFound)
		return
	}

	q := r.URL.Query()
	region := profile.Region
	if dbg := strings.TrimSpace(q.Get("debugRegion")); dbg != "" {
		region = catalog.NormalizeRegion(dbg)
	} else if region == "" {
		region = s.cfg.Region
	}
	rawMode := q.Get("gameMode")
	if rawMode == "" {
		rawMode = q.Get("mode")
	}
	gameMode := catalog.ParseGameMode(rawMode)

	s.mm.HandleWebSocket(w, r, profile, region, gameMode)
}

// ============================================================================
// Public & Authenticated REST APIs (GAME_MASTER & ALL_IN_ONE)
// ============================================================================

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Lang     string `json:"lang"`
		Region   string `json:"region"`
	}
	_ = decodeJSONBody(r, &body)

	chosenRegion := s.detectRegion(r, body.Region)
	lang := "zh"
	if strings.EqualFold(strings.TrimSpace(body.Lang), "en") {
		lang = "en"
	}

	user, status, err := s.store.RegisterUser(body.Username, body.Password, lang, chosenRegion)
	if err != nil {
		writeJSON(w, status, map[string]any{"error": err.Error()})
		return
	}
	token, err := auth.SignToken(s.cfg.GameSecret, auth.UserToken{
		K: "u",
		U: user.ID,
		N: user.Username,
		E: time.Now().UnixMilli() + auth.UserTTLMs,
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "token sign error"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token": token,
		"user":  user,
	})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	var body struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Region   string `json:"region"`
	}
	_ = decodeJSONBody(r, &body)

	chosenRegion := ""
	if strings.TrimSpace(body.Region) != "" {
		chosenRegion = catalog.NormalizeRegion(body.Region)
	}
	user, status, err := s.store.LoginUser(body.Username, body.Password, chosenRegion)
	if err != nil {
		writeJSON(w, status, map[string]any{"error": err.Error()})
		return
	}
	token, err := auth.SignToken(s.cfg.GameSecret, auth.UserToken{
		K: "u",
		U: user.ID,
		N: user.Username,
		E: time.Now().UnixMilli() + auth.UserTTLMs,
	})
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "token sign error"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token": token,
		"user":  user,
	})
}

func (s *Server) handleCatalog(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"characters": catalog.Characters,
		"outfits":    catalog.Outfits,
	})
}

func (s *Server) handleRegion(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	reg := s.detectRegion(r, r.URL.Query().Get("debugRegion"))
	writeJSON(w, http.StatusOK, map[string]any{
		"region":  reg,
		"colo":    "GO-" + reg,
		"country": "SG",
		"regions": catalog.Regions,
	})
}

func (s *Server) handleLeaderboard(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	q := r.URL.Query()
	scope := "global"
	if q.Get("scope") == "region" {
		scope = "region"
	}
	region := s.detectRegion(r, q.Get("region"))

	currentUID := ""
	if ut := s.authenticateUser(r); ut != nil {
		currentUID = ut.U
	}
	res, err := s.store.GetLeaderboard(scope, region, currentUID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"scope":   scope,
		"region":  region,
		"entries": res.Entries,
		"myRank":  res.MyRank,
		"myEntry": res.MyEntry,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	user, err := s.store.GetUserProfile(ut.U)
	if errors.Is(err, sql.ErrNoRows) || user == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleLang(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		Lang string `json:"lang"`
	}
	_ = decodeJSONBody(r, &body)
	if err := s.store.UpdateLang(ut.U, body.Lang); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleShopBuy(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		ItemID string `json:"itemId"`
	}
	_ = decodeJSONBody(r, &body)
	user, status, err := s.store.BuyCatalogItem(ut.U, strings.TrimSpace(body.ItemID))
	if err != nil {
		writeJSON(w, status, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleShopEquip(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		CharID   string `json:"charId"`
		OutfitID string `json:"outfitId"`
	}
	_ = decodeJSONBody(r, &body)
	user, status, err := s.store.EquipLoadout(ut.U, strings.TrimSpace(body.CharID), strings.TrimSpace(body.OutfitID))
	if err != nil {
		writeJSON(w, status, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (s *Server) handleRecentMatches(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	limit := 15
	if lStr := strings.TrimSpace(r.URL.Query().Get("limit")); lStr != "" {
		if n, err := strconv.Atoi(lStr); err == nil {
			limit = n
		}
	}
	matches, err := s.store.GetRecentMatches(ut.U, limit)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"matches": matches})
}

func (s *Server) handleFriendsList(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	res, err := s.store.GetFriendsAndInvites(ut.U)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleFriendRequest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		Username string `json:"username"`
	}
	_ = decodeJSONBody(r, &body)
	edgeStatus, httpStatus, err := s.store.SendFriendRequest(ut.U, body.Username)
	if err != nil {
		writeJSON(w, httpStatus, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": edgeStatus})
}

func (s *Server) handleFriendRespond(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		RequesterID string `json:"requesterId"`
		Accept      bool   `json:"accept"`
	}
	_ = decodeJSONBody(r, &body)
	httpStatus, err := s.store.RespondFriendRequest(ut.U, body.RequesterID, body.Accept)
	if err != nil {
		writeJSON(w, httpStatus, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleFriendRemove(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		FriendID string `json:"friendId"`
	}
	_ = decodeJSONBody(r, &body)
	if strings.TrimSpace(body.FriendID) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "friendId is required"})
		return
	}
	if err := s.store.RemoveFriend(ut.U, strings.TrimSpace(body.FriendID)); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleFriendInvite(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		FriendID string `json:"friendId"`
		RoomID   string `json:"roomId"`
		RoomCode string `json:"roomCode"`
		GameMode string `json:"gameMode"`
	}
	_ = decodeJSONBody(r, &body)
	invID, expiresAt, httpStatus, err := s.store.CreateRoomInvite(
		ut.U,
		body.FriendID,
		body.RoomID,
		body.RoomCode,
		catalog.ParseGameMode(body.GameMode),
	)
	if err != nil {
		writeJSON(w, httpStatus, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":        true,
		"inviteId":  invID,
		"expiresAt": expiresAt,
	})
}

func (s *Server) handleFriendInviteDismiss(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	var body struct {
		InviteID string `json:"inviteId"`
	}
	_ = decodeJSONBody(r, &body)
	if strings.TrimSpace(body.InviteID) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "inviteId is required"})
		return
	}
	if err := s.store.DismissRoomInvite(ut.U, strings.TrimSpace(body.InviteID)); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ============================================================================
// Private Room Creation, Code Join & Solo Room Allocation
// ============================================================================

func (s *Server) handleCreatePrivateRoom(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	profile, err := s.store.GetUserProfile(ut.U)
	if err != nil || profile == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "user not found"})
		return
	}

	var body struct {
		GameMode     string `json:"gameMode"`
		AiDifficulty *int   `json:"aiDifficulty"`
		Difficulty   *int   `json:"difficulty"`
	}
	_ = decodeJSONBody(r, &body)
	gameMode := catalog.ParseGameMode(body.GameMode)
	aiDiff := 1
	if body.AiDifficulty != nil {
		aiDiff = catalog.ParseAiDifficulty(*body.AiDifficulty, 1)
	} else if body.Difficulty != nil {
		aiDiff = catalog.ParseAiDifficulty(*body.Difficulty, 1)
	}

	uidCopy := profile.ID
	slots := []types.RoomSlotInit{
		{
			UserID:     &uidCopy,
			Name:       profile.Username,
			Bot:        false,
			Difficulty: aiDiff,
			CharID:     profile.EquippedCharID,
			OutfitID:   profile.EquippedOutfitID,
		},
	}

	for attempt := 0; attempt < 5; attempt++ {
		code := generateRoomCode()
		roomID := "c-" + code

		if s.cfg.Mode == types.ModeGameMaster {
			alloc, allocErr := s.clusterClient.AllocateOnUnit(r.Context(), profile.Region, types.UnitAllocateRequest{
				RoomID:            roomID,
				IsPrivate:         true,
				Code:              code,
				GameMode:          gameMode,
				AiDifficulty:      aiDiff,
				MasterCallbackURL: s.effectiveMasterCallbackURL(r),
				Slots:             slots,
			})
			if allocErr != nil {
				var stErr *cluster.HTTPStatusError
				if errors.As(allocErr, &stErr) && stErr.StatusCode == http.StatusConflict {
					continue
				}
				writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": allocErr.Error()})
				return
			}
			hostTicket := alloc.Tickets[profile.ID]
			wsFull := matchmaker.BuildRoomWsURL(alloc.WsBaseURL, alloc.RoomID, hostTicket)
			writeJSON(w, http.StatusOK, map[string]any{
				"code":         code,
				"roomCode":     code,
				"roomId":       alloc.RoomID,
				"gameMode":     gameMode,
				"aiDifficulty": aiDiff,
				"ticket":       hostTicket,
				"unitUrl":      alloc.UnitURL,
				"wsUrl":        wsFull,
			})
			return
		}

		// ALL_IN_ONE mode: allocate locally
		_, tickets, allocErr := s.roomMgr.AllocateRoom(types.RoomInit{
			RoomID:       roomID,
			IsPrivate:    true,
			GameMode:     gameMode,
			AiDifficulty: aiDiff,
			Code:         code,
			Slots:        slots,
		})
		if errors.Is(allocErr, room.ErrRoomConflict) {
			continue
		}
		if allocErr != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": allocErr.Error()})
			return
		}
		pubURL := s.effectivePublicURL(r)
		hostTicket := tickets[profile.ID]
		wsFull := matchmaker.BuildRoomWsURL(cluster.HttpToWsURL(pubURL), roomID, hostTicket)
		writeJSON(w, http.StatusOK, map[string]any{
			"code":         code,
			"roomCode":     code,
			"roomId":       roomID,
			"gameMode":     gameMode,
			"aiDifficulty": aiDiff,
			"ticket":       hostTicket,
			"unitUrl":      pubURL,
			"wsUrl":        wsFull,
		})
		return
	}

	writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "could not allocate room"})
}

func (s *Server) handleJoinPrivateRoom(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	profile, err := s.store.GetUserProfile(ut.U)
	if err != nil || profile == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "user not found"})
		return
	}

	var body struct {
		RoomCode string `json:"roomCode"`
		Code     string `json:"code"`
	}
	_ = decodeJSONBody(r, &body)
	rawCode := body.RoomCode
	if strings.TrimSpace(rawCode) == "" {
		rawCode = body.Code
	}
	rawCode = strings.TrimPrefix(strings.ToUpper(strings.TrimSpace(rawCode)), "C-")
	if !roomCodeRegex.MatchString(rawCode) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "Invalid room code"})
		return
	}

	joinReq := types.UnitJoinTokenRequest{
		RoomID: "c-" + rawCode,
		Code:   rawCode,
		User: types.JoinUserPayload{
			UserID:   profile.ID,
			Name:     profile.Username,
			CharID:   profile.EquippedCharID,
			OutfitID: profile.EquippedOutfitID,
		},
	}

	if s.cfg.Mode == types.ModeGameMaster {
		res, pullErr := s.clusterClient.PullJoinTokenFromUnits(r.Context(), joinReq)
		if pullErr != nil {
			var stErr *cluster.HTTPStatusError
			if errors.As(pullErr, &stErr) {
				writeJSON(w, stErr.StatusCode, map[string]any{"error": stErr.Message})
				return
			}
			if errors.Is(pullErr, cluster.ErrNoHealthyUnits) {
				writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": pullErr.Error()})
				return
			}
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "Room not found"})
			return
		}
		wsFull := matchmaker.BuildRoomWsURL(res.WsBaseURL, res.RoomID, res.Ticket)
		writeJSON(w, http.StatusOK, map[string]any{
			"roomId":   res.RoomID,
			"code":     rawCode,
			"roomCode": rawCode,
			"gameMode": res.GameMode,
			"ticket":   res.Ticket,
			"unitUrl":  res.UnitURL,
			"wsUrl":    wsFull,
		})
		return
	}

	// ALL_IN_ONE mode: mint ticket from local RoomManager
	res, buildErr := s.roomMgr.BuildJoinTicket(joinReq)
	if buildErr != nil {
		if errors.Is(buildErr, room.ErrRoomNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "Room not found"})
			return
		}
		if errors.Is(buildErr, room.ErrRoomNotJoinable) {
			writeJSON(w, http.StatusConflict, map[string]any{"error": "Room is full or already started"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": buildErr.Error()})
		return
	}
	pubURL := s.effectivePublicURL(r)
	wsBase := cluster.HttpToWsURL(pubURL)
	wsFull := matchmaker.BuildRoomWsURL(wsBase, res.RoomID, res.Ticket)
	writeJSON(w, http.StatusOK, map[string]any{
		"roomId":   res.RoomID,
		"code":     rawCode,
		"roomCode": rawCode,
		"gameMode": res.GameMode,
		"ticket":   res.Ticket,
		"unitUrl":  pubURL,
		"wsUrl":    wsFull,
	})
}

func (s *Server) handleCreateSoloRoom(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"error": "method not allowed"})
		return
	}
	ut := s.authenticateUser(r)
	if ut == nil {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	profile, err := s.store.GetUserProfile(ut.U)
	if err != nil || profile == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "user not found"})
		return
	}

	var body struct {
		GameMode     string `json:"gameMode"`
		AiDifficulty *int   `json:"aiDifficulty"`
		Difficulty   *int   `json:"difficulty"`
	}
	_ = decodeJSONBody(r, &body)
	gameMode := catalog.ParseGameMode(body.GameMode)
	diff := 1
	if body.AiDifficulty != nil {
		diff = catalog.ParseAiDifficulty(*body.AiDifficulty, 1)
	} else if body.Difficulty != nil {
		diff = catalog.ParseAiDifficulty(*body.Difficulty, 1)
	}

	uidCopy := profile.ID
	usedChars := map[string]bool{profile.EquippedCharID: true}
	slots := make([]types.RoomSlotInit, 0, catalog.TableSize)
	slots = append(slots, types.RoomSlotInit{
		UserID:     &uidCopy,
		Name:       profile.Username,
		Bot:        false,
		Difficulty: diff,
		CharID:     profile.EquippedCharID,
		OutfitID:   profile.EquippedOutfitID,
	})
	for len(slots) < catalog.TableSize {
		bot := catalog.MakeBotSlot(diff, usedChars, catalog.CountDressedBots(slots))
		usedChars[bot.CharID] = true
		slots = append(slots, bot)
	}

	roomID := "m-" + auth.RandomHex(8)
	if s.cfg.Mode == types.ModeGameMaster {
		alloc, allocErr := s.clusterClient.AllocateOnUnit(r.Context(), profile.Region, types.UnitAllocateRequest{
			RoomID:            roomID,
			IsPrivate:         false,
			GameMode:          gameMode,
			AiDifficulty:      diff,
			MasterCallbackURL: s.effectiveMasterCallbackURL(r),
			Slots:             slots,
		})
		if allocErr != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": allocErr.Error()})
			return
		}
		ticket := alloc.Tickets[profile.ID]
		wsFull := matchmaker.BuildRoomWsURL(alloc.WsBaseURL, alloc.RoomID, ticket)
		writeJSON(w, http.StatusOK, map[string]any{
			"roomId":       alloc.RoomID,
			"ticket":       ticket,
			"gameMode":     gameMode,
			"aiDifficulty": diff,
			"unitUrl":      alloc.UnitURL,
			"wsUrl":        wsFull,
		})
		return
	}

	_, tickets, allocErr := s.roomMgr.AllocateRoom(types.RoomInit{
		RoomID:       roomID,
		IsPrivate:    false,
		GameMode:     gameMode,
		AiDifficulty: diff,
		Slots:        slots,
	})
	if allocErr != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": allocErr.Error()})
		return
	}
	pubURL := s.effectivePublicURL(r)
	ticket := tickets[profile.ID]
	wsFull := matchmaker.BuildRoomWsURL(cluster.HttpToWsURL(pubURL), roomID, ticket)
	writeJSON(w, http.StatusOK, map[string]any{
		"roomId":       roomID,
		"ticket":       ticket,
		"gameMode":     gameMode,
		"aiDifficulty": diff,
		"unitUrl":      pubURL,
		"wsUrl":        wsFull,
	})
}

// ============================================================================
// Request Helpers
// ============================================================================

func (s *Server) applyCORS(w http.ResponseWriter, r *http.Request) {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return
	}
	allowed := strings.TrimSpace(s.cfg.AllowedOrigins)
	permitted := false
	if allowed == "" || allowed == "*" {
		permitted = true
	} else {
		for _, item := range strings.Split(allowed, ",") {
			cand := strings.TrimSpace(item)
			if cand == "*" || strings.EqualFold(cand, origin) {
				permitted = true
				break
			}
		}
	}
	if !permitted {
		return
	}
	h := w.Header()
	h.Set("Access-Control-Allow-Origin", origin)
	h.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	h.Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Cluster-Secret")
	h.Set("Access-Control-Max-Age", "86400")
	h.Add("Vary", "Origin")
}

func (s *Server) authenticateUser(r *http.Request) *auth.UserToken {
	tok := ""
	authHdr := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(authHdr, "Bearer ") {
		tok = strings.TrimSpace(strings.TrimPrefix(authHdr, "Bearer "))
	} else if strings.HasPrefix(authHdr, "bearer ") {
		tok = strings.TrimSpace(authHdr[7:])
	} else {
		tok = strings.TrimSpace(r.URL.Query().Get("token"))
	}
	if tok == "" {
		return nil
	}
	ut, err := auth.VerifyUserToken(s.cfg.GameSecret, tok)
	if err != nil {
		return nil
	}
	return ut
}

func (s *Server) detectRegion(r *http.Request, preferred string) string {
	if strings.TrimSpace(preferred) != "" {
		upper := strings.ToUpper(strings.TrimSpace(preferred))
		if catalog.NormalizeRegion(upper) == upper {
			return upper
		}
	}
	if dbg := strings.TrimSpace(r.URL.Query().Get("debugRegion")); dbg != "" {
		upper := strings.ToUpper(dbg)
		if catalog.NormalizeRegion(upper) == upper {
			return upper
		}
	}
	return s.cfg.Region
}

func (s *Server) effectivePublicURL(r *http.Request) string {
	if s.cfg.PublicURL != "" {
		return s.cfg.PublicURL
	}
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	host := strings.TrimSpace(r.Header.Get("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(r.Host)
	}
	if host == "" {
		host = "127.0.0.1:" + s.cfg.Port
	}
	return scheme + "://" + host
}

func (s *Server) effectiveMasterCallbackURL(r *http.Request) string {
	if s.cfg.MasterPublicURL != "" {
		return s.cfg.MasterPublicURL
	}
	return s.effectivePublicURL(r)
}

func generateRoomCode() string {
	var buf [6]byte
	if _, err := rand.Read(buf[:]); err != nil {
		ns := time.Now().UnixNano()
		for i := 0; i < 6; i++ {
			buf[i] = byte(ns >> (i * 5))
		}
	}
	var out [6]byte
	for i := 0; i < 6; i++ {
		out[i] = codeAlphabet[int(buf[i])%len(codeAlphabet)]
	}
	return string(out[:])
}

func decodeJSONBody(r *http.Request, dst any) error {
	if r.Body == nil {
		return errors.New("empty body")
	}
	defer r.Body.Close()
	return json.NewDecoder(io.LimitReader(r.Body, 64*1024)).Decode(dst)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

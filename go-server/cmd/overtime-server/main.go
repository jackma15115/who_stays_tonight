package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"overtime-liars/go-server/internal/engine"
	"overtime-liars/go-server/internal/server"
	"overtime-liars/go-server/internal/types"
)

// version is stamped at build time by the release workflow and the Dockerfile: -ldflags "-X main.version=v1.2.3".
var version = "dev"

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func main() {
	var (
		modeFlag          = flag.String("mode", envOr("SERVER_MODE", "ALL_IN_ONE"), "Server role: ALL_IN_ONE | GAME_MASTER | GAME_UNIT")
		portFlag          = flag.String("port", envOr("PORT", "8787"), "TCP listen port")
		dbFlag            = flag.String("db", envOr("DB_PATH", "./overtime.db"), "SQLite database path (ignored in GAME_UNIT mode)")
		secretFlag        = flag.String("secret", envOr("GAME_SECRET", "overtime-liars-dev-secret"), "HMAC secret for user tokens & room tickets")
		clusterSecretFlag = flag.String("cluster-secret", envOr("CLUSTER_SECRET", ""), "Shared secret for Master <-> Unit internal endpoints")
		publicURLFlag     = flag.String("public-url", envOr("PUBLIC_URL", ""), "Externally reachable base URL of this node")
		masterURLFlag     = flag.String("master-url", envOr("MASTER_PUBLIC_URL", ""), "Base URL of GAME_MASTER for settlement callbacks")
		unitURLsFlag      = flag.String("unit-urls", envOr("GAME_UNIT_URLS", ""), "Comma-separated GAME_UNIT URLs (optional REGION=url tags)")
		regionFlag        = flag.String("region", envOr("REGION", "AS-SE"), "Node default region shard (e.g. AS-SE, AS-E, EU-W, NA-E)")
		staticDirFlag     = flag.String("static-dir", envOr("STATIC_DIR", ""), "Optional directory of built frontend static assets")
		allowedOrigFlag   = flag.String("allowed-origins", envOr("ALLOWED_ORIGINS", "*"), "Comma-separated CORS/WebSocket origins or *")
	)
	aiPaceFlag := flag.String("ai-pace", envOr("AI_PACE", "1"), "Speed factor of the AI seats: 1 = human-like pace, 0.2 = five times faster (tests, local work)")
	versionFlag := flag.Bool("version", false, "Print the version and exit")
	flag.Parse()
	if *versionFlag {
		fmt.Printf("overtime-server %s\n", version)
		return
	}
	log.Printf("overtime-server %s", version)
	engine.SetBotPace(engine.ParseBotPace(*aiPaceFlag))
	// local tests only: a server for people never has it
	if draws := os.Getenv("ITEM_DRAWS"); draws != "" {
		log.Printf("ITEM_DRAWS is set: the items are not drawn by chance but in this order: %s", engine.FixItemDraws(draws))
	}

	mode := types.ParseServerMode(strings.ToUpper(strings.TrimSpace(*modeFlag)))
	port := strings.TrimPrefix(strings.TrimSpace(*portFlag), ":")
	if port == "" {
		port = "8787"
	}

	srvApp, err := server.New(server.Config{
		Mode:            mode,
		Port:            port,
		DBPath:          *dbFlag,
		GameSecret:      *secretFlag,
		ClusterSecret:   *clusterSecretFlag,
		PublicURL:       *publicURLFlag,
		MasterPublicURL: *masterURLFlag,
		GameUnitURLs:    *unitURLsFlag,
		Region:          *regionFlag,
		StaticDir:       *staticDirFlag,
		AllowedOrigins:  *allowedOrigFlag,
	})
	if err != nil {
		log.Fatalf("failed to initialize overtime-server: %v", err)
	}
	defer func() {
		_ = srvApp.Close()
	}()

	ln, err := net.Listen("tcp", ":"+port)
	if err != nil {
		log.Fatalf("failed to listen on :%s: %v", port, err)
	}

	httpServer := &http.Server{
		Handler:           srvApp.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	// Graceful shutdown on SIGINT / SIGTERM
	stopCh := make(chan os.Signal, 1)
	signal.Notify(stopCh, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-stopCh
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpServer.Shutdown(ctx)
		_ = srvApp.Close()
	}()

	fmt.Printf("READY http://127.0.0.1:%s [mode=%s]\n", port, mode)

	if err := httpServer.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("http server error: %v", err)
	}
}

// Command server runs Khuizzz: the live game over WebSocket, plus the static
// front end while the prototype runs on one laptop.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"kuis/internal/game"
	"kuis/internal/login"
	"kuis/internal/settings"
	"kuis/internal/store"
)

// commit is the version that this server was built from; the release build sets it.
var commit = "dev"

const requestTimeout = 10 * time.Second

type server struct {
	hub       *game.Hub
	quizFile  string
	publicURL string
	port      string
	login     *login.Login // nil when Google login is off
}

func main() {
	addr := flag.String("addr", ":3109", "listen address")
	web := flag.String("web", "../web/dist", "folder with the built front end")
	quiz := flag.String("quiz", "sample-quiz.json", "quiz file")
	public := flag.String("public-url", "", "address players open; default is this computer on the Wi-Fi")
	flag.Parse()

	_, port, err := net.SplitHostPort(*addr)
	if err != nil {
		log.Fatal(err)
	}
	db, err := openStore()
	if err != nil {
		log.Fatalf("database: %v", err)
	}
	var rec game.Recorder // stays nil without a database
	if db != nil {
		rec = db
	}
	hub := game.NewHub(game.DefaultLimits, rec)
	if err := restore(hub); err != nil {
		log.Fatalf("continue saved games: %v", err)
	}
	accounts, err := openLogin(loginSite(*public, port), db)
	if err != nil {
		log.Fatalf("login: %v", err)
	}
	s := &server{hub: hub, quizFile: *quiz, publicURL: *public, port: port, login: accounts}
	if _, err := s.loadQuiz(); err != nil {
		log.Fatalf("%s: %v", *quiz, err)
	}
	go func() {
		for range time.Tick(200 * time.Millisecond) {
			s.hub.Tick()
		}
	}()
	go func() {
		for range time.Tick(10 * time.Second) {
			s.hub.Beat(s.address())
		}
	}()
	srv := httpServer(s.routes(*web), requestTimeout)
	srv.Addr = *addr
	log.Printf("Khuizzz: teacher http://localhost:%s/host, players %s", port, s.joinURL())
	stop, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM, syscall.SIGHUP) // closing the Terminal window sends SIGHUP
	defer cancel()
	go func() { log.Fatal(srv.ListenAndServe()) }()
	<-stop.Done()
	if db != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		if left := db.Close(ctx); left > 0 {
			log.Printf("stopped with %d writes not saved", left)
		}
	}
}

// httpServer cuts off browsers that send slower than the limit. Sockets have no
// limit once they are open; they are pinged instead.
func httpServer(h http.Handler, limit time.Duration) *http.Server {
	return &http.Server{Handler: h, ReadHeaderTimeout: limit / 2, ReadTimeout: limit, IdleTimeout: 12 * limit}
}

// openStore connects to the database named in the environment. Without one,
// for development and tests, games live in memory only.
func openStore() (*store.Store, error) {
	address := os.Getenv("KUIS_DB_URL")
	if address == "" {
		log.Print("KUIS_DB_URL is empty: games are kept in memory only")
		return nil, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	db, err := store.Open(ctx, address, os.Getenv("KUIS_DB_PASSWORD"))
	if err == nil {
		log.Print("games are saved to the database")
	}
	return db, err
}

// restore must finish before the first browser connects: a phone that asks for a
// game that is not there yet would forget its seat.
func restore(hub *game.Hub) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	n, err := hub.Restore(ctx)
	if n > 0 {
		log.Printf("%d saved games are open again", n)
	}
	return err
}

// version proves which release is running. The VM and GitHub check it after a release.
func version(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	fmt.Fprintf(w, `{"commit":%q}`, commit)
}

func (s *server) routes(web string) http.Handler {
	mux := http.NewServeMux()
	api := http.NewServeMux()
	api.HandleFunc("GET /api/me", s.me)
	api.HandleFunc("GET /api/quiz", s.hostOnly(s.quizInfo))
	api.HandleFunc("POST /api/games", s.hostOnly(s.createGame))
	if s.login != nil {
		api.HandleFunc("POST /api/login/start", s.startLogin)
		api.HandleFunc("POST /api/login", s.finishLogin)
		api.HandleFunc("POST /api/logout", s.endLogin)
	}
	for _, method := range []string{"GET", "POST", "OPTIONS"} {
		mux.Handle(method+" /api/", s.api(api))
	}
	mux.HandleFunc("GET /ws", s.socket)
	mux.HandleFunc("GET /version", version)
	page := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, filepath.Join(web, "index.html"))
	}
	mux.HandleFunc("GET /{$}", page)
	mux.HandleFunc("GET /host", page)
	mux.HandleFunc("GET /masuk", page) // Google sends the teacher back here
	mux.HandleFunc("GET /privasi", page)
	mux.Handle("GET /", http.FileServer(http.Dir(web)))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	})
}

// teacherOnly stands in for host login while Google login is off: games can be opened only
// from the computer that runs the server, and only by the Khuizzz page itself.
func teacherOnly(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ip, _, _ := net.SplitHostPort(r.RemoteAddr)
		host, _, err := net.SplitHostPort(r.Host)
		if err != nil {
			host = r.Host
		}
		local := net.ParseIP(ip).IsLoopback() && (host == "localhost" || net.ParseIP(host).IsLoopback())
		origin, err := url.Parse(r.Header.Get("Origin"))
		if !local || err != nil || origin.Host != "" && origin.Host != r.Host {
			reply(w, http.StatusForbidden, map[string]string{"error": "not_teacher"})
			return
		}
		next(w, r)
	}
}

func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// loadQuiz reads the file each time, so edits apply to the next game.
func (s *server) loadQuiz() (game.Quiz, error) {
	raw, err := os.ReadFile(s.quizFile)
	if err != nil {
		return game.Quiz{}, err
	}
	q, err := game.ParseQuiz(raw)
	q.Source = filepath.Base(s.quizFile)
	return q, err
}

func (s *server) quizInfo(w http.ResponseWriter, r *http.Request, _ int64) {
	q, err := s.loadQuiz()
	if err != nil {
		reply(w, http.StatusUnprocessableEntity, map[string]string{"error": "quiz_invalid", "detail": err.Error()})
		return
	}
	rules, err := settings.Resolve(q.Settings)
	if err != nil {
		reply(w, http.StatusUnprocessableEntity, map[string]string{"error": "quiz_invalid", "detail": err.Error()})
		return
	}
	levels := []game.LevelView{}
	if rules.ConfidenceEnabled {
		ranges := settings.BestRanges(rules.ConfidenceLevels)
		for i, l := range rules.ConfidenceLevels {
			levels = append(levels, game.LevelView{Level: l, Range: ranges[i]})
		}
	}
	reply(w, http.StatusOK, map[string]any{
		"title": q.Title, "questions": len(q.Questions), "levels": levels,
		"warmup": rules.WarmupEnabled, "time_limit": rules.TimeLimit,
		"discussion": rules.DiscussionEnabled, "revote_scoring": rules.RevoteScoring,
		"speed_bonus": rules.SpeedBonusMax,
	})
}

func (s *server) createGame(w http.ResponseWriter, r *http.Request, host int64) {
	q, err := s.loadQuiz()
	if err != nil {
		reply(w, http.StatusUnprocessableEntity, map[string]string{"error": "quiz_invalid", "detail": err.Error()})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	code, token, err := s.hub.Create(ctx, q, host)
	if err != nil {
		log.Printf("open a game: %v", err)
		reply(w, http.StatusInternalServerError, map[string]string{"error": "failed"})
		return
	}
	reply(w, http.StatusCreated, map[string]string{"code": code, "token": token, "join_url": s.joinURL()})
}

func (s *server) joinURL() string {
	if address := s.address(); address != "" {
		return address
	}
	return "http://localhost:" + s.port
}

// address is where phones can join, or empty while there is no network.
func (s *server) address() string {
	if s.publicURL != "" {
		return s.publicURL
	}
	ip, err := wifiAddress()
	if err != nil {
		return ""
	}
	return fmt.Sprintf("http://%s:%s", ip, s.port)
}

// wifiAddress finds this computer's address on the local network. VPN addresses
// such as Netbird's 100.x are not "private" and are skipped.
func wifiAddress() (net.IP, error) {
	interfaces, err := net.Interfaces()
	if err != nil {
		return nil, err
	}
	for _, i := range interfaces {
		if i.Flags&net.FlagUp == 0 || i.Flags&(net.FlagLoopback|net.FlagPointToPoint) != 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() {
				return n.IP, nil
			}
		}
	}
	return nil, errors.New("no local network")
}

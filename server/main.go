// Command server runs Khuizzz: the live game over WebSocket, plus the static
// front end while the prototype runs on one laptop.
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"kuis/internal/game"
	"kuis/internal/settings"
)

type server struct {
	hub       *game.Hub
	quizFile  string
	publicURL string
	port      string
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
	s := &server{hub: game.NewHub(game.DefaultLimits), quizFile: *quiz, publicURL: *public, port: port}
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
			s.hub.Beat()
		}
	}()
	srv := &http.Server{Addr: *addr, Handler: s.routes(*web), ReadHeaderTimeout: 5 * time.Second}
	log.Printf("Khuizzz: teacher http://localhost:%s/host, players %s", port, s.joinURL())
	log.Fatal(srv.ListenAndServe())
}

func (s *server) routes(web string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/quiz", teacherOnly(s.quizInfo))
	mux.HandleFunc("POST /api/games", teacherOnly(s.createGame))
	mux.HandleFunc("GET /ws", s.socket)
	page := func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeFile(w, r, filepath.Join(web, "index.html"))
	}
	mux.HandleFunc("GET /{$}", page)
	mux.HandleFunc("GET /host", page)
	mux.Handle("GET /", http.FileServer(http.Dir(web)))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'none'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		mux.ServeHTTP(w, r)
	})
}

// teacherOnly stands in for host login until phase 2: games can be opened only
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
	return game.ParseQuiz(raw)
}

func (s *server) quizInfo(w http.ResponseWriter, r *http.Request) {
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

func (s *server) createGame(w http.ResponseWriter, r *http.Request) {
	q, err := s.loadQuiz()
	if err != nil {
		reply(w, http.StatusUnprocessableEntity, map[string]string{"error": "quiz_invalid", "detail": err.Error()})
		return
	}
	code, token, err := s.hub.Create(q)
	if err != nil {
		reply(w, http.StatusInternalServerError, map[string]string{"error": "failed"})
		return
	}
	reply(w, http.StatusCreated, map[string]string{"code": code, "token": token, "join_url": s.joinURL()})
}

func (s *server) joinURL() string {
	if s.publicURL != "" {
		return s.publicURL
	}
	ip, err := wifiAddress()
	if err != nil {
		return "http://localhost:" + s.port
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

package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/iotest"
	"time"

	"kuis/internal/game"
	"kuis/internal/library"
)

// free reports whether nothing is held anymore.
func (m *quizMemory) free() bool {
	m.once.Do(m.init)
	m.mu.Lock()
	defer m.mu.Unlock()
	ok := m.slots.TryAcquire(quizSlots) && m.moving.TryAcquire(maxMoving)
	for _, own := range m.hosts {
		ok = ok && own.TryAcquire(maxMovingPerHost)
	}
	return ok
}

func fillSlots(t *testing.T, s *server) (release func()) {
	t.Helper()
	var all []func()
	for range quizSlots {
		one, err := s.memory.slot(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		all = append(all, one)
	}
	return func() {
		for _, one := range all {
			one()
		}
	}
}

func TestBurstOfQuizzesWaits(t *testing.T) {
	s := &server{}
	var now, most atomic.Int64
	handle := s.bounded(maxQuestionsBody, 0, func(w http.ResponseWriter, r *http.Request, _ int64) {
		n := now.Add(1)
		defer now.Add(-1)
		for old := most.Load(); n > old && !most.CompareAndSwap(old, n); old = most.Load() {
		}
		time.Sleep(5 * time.Millisecond)
		body, _ := io.ReadAll(r.Body)
		reply(w, http.StatusCreated, len(body))
	})
	text := strings.Repeat("x", maxQuestionsBody)
	var wg sync.WaitGroup
	for i := range 20 {
		wg.Go(func() {
			w := httptest.NewRecorder()
			if handle(w, httptest.NewRequest("PUT", "/", strings.NewReader(text)), int64(i%2)); w.Code != 201 || strings.TrimSpace(w.Body.String()) != fmt.Sprint(len(text)) {
				t.Errorf("%d %s", w.Code, w.Body)
			}
		})
	}
	wg.Wait()
	if most.Load() != quizSlots {
		t.Errorf("%d at once, want %d", most.Load(), quizSlots)
	}
	if !s.memory.free() {
		t.Error("something is still held")
	}
}

func TestEverythingIsGivenBack(t *testing.T) {
	brief := func() (context.Context, context.CancelFunc) {
		return context.WithTimeout(context.Background(), 30*time.Millisecond)
	}
	for name, c := range map[string]struct {
		body  io.Reader
		setup func(t *testing.T, s *server) func()
		next  hostHandler
		want  int
	}{
		"no slot":  {strings.NewReader("{}"), fillSlots, nil, 503},
		"no room":  {strings.NewReader("{}"), func(t *testing.T, s *server) func() { return reserveAll(t, s, 1, maxMovingPerHost) }, nil, 503},
		"cut off":  {iotest.ErrReader(io.ErrUnexpectedEOF), nil, nil, 503},
		"too late": {iotest.TimeoutReader(iotest.OneByteReader(strings.NewReader("{}"))), nil, nil, 503},
		"too large": {strings.NewReader(strings.Repeat(" ", maxQuestionsBody+1)), nil,
			(&server{quizzes: library.NewMemory()}).saveQuestions, 413},
		"wrong": {strings.NewReader("{"), nil, (&server{quizzes: library.NewMemory()}).saveQuestions, 400},
		"panic": {strings.NewReader("{}"), nil, func(http.ResponseWriter, *http.Request, int64) { panic("x") }, 200},
	} {
		s := &server{}
		release := func() {}
		if c.setup != nil {
			release = c.setup(t, s)
		}
		next := c.next
		if next == nil {
			next = func(http.ResponseWriter, *http.Request, int64) { t.Errorf("%s: handled anyway", name) }
		}
		ctx, cancel := brief()
		w := httptest.NewRecorder()
		func() {
			defer func() {
				if p := recover(); (p != nil) != (name == "panic") {
					t.Errorf("%s: panic %v", name, p)
				}
			}()
			s.bounded(maxQuestionsBody, 0, next)(w, httptest.NewRequestWithContext(ctx, "PUT", "/", c.body), 1)
		}()
		cancel()
		// The editor tries again after "failed" only.
		if w.Code != c.want || c.want == 503 && strings.TrimSpace(w.Body.String()) != `{"error":"failed"}` {
			t.Errorf("%s: %d %s, want %d", name, w.Code, w.Body, c.want)
		}
		release()
		if !s.memory.free() {
			t.Errorf("%s: something is still held", name)
		}
	}
}

func reserveAll(t *testing.T, s *server, host, n int64) (release func()) {
	t.Helper()
	keep, err := s.memory.reserve(t.Context(), host, n)
	if err != nil {
		t.Fatal(err)
	}
	return func() { keep(0) }
}

// Every request that handles a whole quiz needs a slot, and no other does.
func TestWhichRequestsNeedASlot(t *testing.T) {
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), port: "0"}
	id, err := s.quizzes.AddQuiz(t.Context(), 0, game.Quiz{Title: "Uji"})
	if err != nil {
		t.Fatal(err)
	}
	one := fmt.Sprint("/api/quizzes/", id)
	routes := s.routes(t.TempDir())
	defer fillSlots(t, s)()
	for _, c := range []struct {
		method, path, body string
		want               int
	}{
		{"GET", "/api/quizzes", "", 503}, {"POST", "/api/quizzes", `{"title":"x","from":0}`, 503}, {"GET", one, "", 503},
		{"GET", one + "/questions", "", 503}, {"PUT", one + "/questions", `{"questions":[]}`, 503}, {"POST", "/api/games", "{}", 503},
		{"GET", "/api/me", "", 200}, {"PATCH", one, `{"title":"Baru"}`, 200}, {"DELETE", one, "", 200},
	} {
		ctx, cancel := context.WithTimeout(t.Context(), 30*time.Millisecond)
		r := httptest.NewRequestWithContext(ctx, c.method, "http://localhost"+c.path, strings.NewReader(c.body))
		r.RemoteAddr = "127.0.0.1:1"
		w := httptest.NewRecorder()
		if routes.ServeHTTP(w, r); w.Code != c.want {
			t.Errorf("%s %s: %d %s, want %d", c.method, c.path, w.Code, w.Body, c.want)
		}
		cancel()
		// Who may not host is refused at once.
		r = httptest.NewRequest(c.method, "http://localhost"+c.path, strings.NewReader(c.body))
		w = httptest.NewRecorder()
		if routes.ServeHTTP(w, r); w.Code != 403 && c.path != "/api/me" {
			t.Errorf("%s %s from elsewhere: %d", c.method, c.path, w.Code)
		}
	}
}

// boundedServer takes the host from the address, and answers with "answer" bytes.
func boundedServer(t *testing.T, s *server, limit time.Duration) string {
	srv := httptest.NewUnstartedServer(nil)
	srv.Config = httpServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _ := strconv.ParseInt(r.URL.Query().Get("host"), 10, 64)
		size, _ := strconv.Atoi(r.URL.Query().Get("answer"))
		s.bounded(maxQuestionsBody, int64(size), func(w http.ResponseWriter, r *http.Request, _ int64) {
			_, _ = w.Write(make([]byte, size))
		})(w, r, host)
	}), limit)
	srv.Start()
	t.Cleanup(srv.Close)
	return srv.Listener.Addr().String()
}

func dial(t *testing.T, address, request string) net.Conn {
	t.Helper()
	c, err := net.Dial("tcp", address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	fmt.Fprint(c, request)
	return c
}

func TestSlowBrowsersDoNotBlockOthers(t *testing.T) {
	s := &server{}
	address := boundedServer(t, s, 2*time.Second)
	for range 20 {
		dial(t, address, fmt.Sprintf("PUT /?host=1 HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n{", maxQuestionsBody)) // never sends the rest
		dial(t, address, "GET /?host=2&answer=2600000 HTTP/1.1\r\nHost: x\r\n\r\n")                                        // never reads the answer
	}
	time.Sleep(300 * time.Millisecond) // all of them are in or waiting
	start := time.Now()
	res, err := http.Post("http://"+address+"/?host=3", "", strings.NewReader(strings.Repeat("x", maxQuestionsBody)))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if took := time.Since(start); res.StatusCode != 200 || took > time.Second {
		t.Errorf("another host: %d after %v", res.StatusCode, took)
	}
	// The slow uploads themselves are cut off, and told to try again.
	c := dial(t, address, "PUT /?host=4 HTTP/1.1\r\nHost: x\r\nContent-Length: 9\r\n\r\n{")
	_ = c.SetReadDeadline(time.Now().Add(5 * time.Second))
	slow, err := http.ReadResponse(bufio.NewReader(c), nil)
	if err != nil || slow.StatusCode != 503 {
		t.Errorf("a slow upload: %v, %v", slow, err)
	}
}

func TestWaitingEndsWhenTheBrowserLeaves(t *testing.T) {
	s := &server{}
	address := boundedServer(t, s, 20*time.Second)
	release := fillSlots(t, s)
	c := dial(t, address, "PUT /?host=1 HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n{}")
	reserved := func() bool {
		s.memory.mu.Lock()
		defer s.memory.mu.Unlock()
		own := s.memory.hosts[1]
		if own == nil {
			return false
		}
		if own.TryAcquire(maxMovingPerHost) {
			own.Release(maxMovingPerHost)
			return false
		}
		return true
	}
	wait := func(want bool) error {
		for range 200 {
			if reserved() == want {
				return nil
			}
			time.Sleep(10 * time.Millisecond)
		}
		return errors.New("timeout")
	}
	if err := wait(true); err != nil {
		t.Fatal("the request never waited")
	}
	c.Close()
	if err := wait(false); err != nil {
		t.Error("still waiting after the browser left")
	}
	release()
	if !s.memory.free() {
		t.Error("something is still held")
	}
}

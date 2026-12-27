package main

import (
	"bufio"
	"context"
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
	"kuis/internal/settings"
)

// free reports whether nothing is held anymore.
func (m *quizMemory) free() bool {
	m.once.Do(m.init)
	m.mu.Lock()
	defer m.mu.Unlock()
	ok := m.slots.TryAcquire(quizSlots) && m.moving.TryAcquire(maxMoving)
	for _, own := range m.hosts {
		ok = ok && own.slots.TryAcquire(quizSlotsPerHost) && own.moving.TryAcquire(maxMovingPerHost)
	}
	return ok
}

const (
	ample = time.Minute           // never runs out, however busy the computer is
	brief = 30 * time.Millisecond // only for what must run out of time
)

// fillSlots uses other hosts than the tests, so the limit of one host stays out of it.
func fillSlots(t *testing.T, s *server) (release func()) {
	t.Helper()
	var all []func()
	for i := range quizSlots {
		one, err := s.memory.slot(t.Context(), int64(-1-i))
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

// However many requests one host sends, the next host still gets a slot at once.
func TestOneHostLeavesASlotForTheOthers(t *testing.T) {
	s := &server{}
	in, finish := make(chan int64, 10), make(chan struct{})
	handle := s.bounded(maxQuestionsBody, 0, func(_ http.ResponseWriter, _ *http.Request, host int64) {
		in <- host
		<-finish // a slow database
	})
	var wg sync.WaitGroup
	send := func(host int64) {
		wg.Go(func() { handle(httptest.NewRecorder(), httptest.NewRequest("PUT", "/", strings.NewReader("{}")), host) })
	}
	enters := func(want int64) {
		t.Helper()
		select {
		case host := <-in:
			if host != want {
				t.Errorf("host %d is in, want %d", host, want)
			}
		case <-time.After(ample / 2):
			t.Errorf("host %d never got a slot", want)
		}
	}
	for range 6 {
		send(1)
	}
	for range quizSlotsPerHost {
		enters(1)
	}
	time.Sleep(brief) // for one more that gets in wrongly
	if len(in) > 0 {
		t.Errorf("one host has more than %d slots", quizSlotsPerHost)
	}
	send(2)
	enters(2)
	close(finish)
	wg.Wait()
	if !s.memory.free() {
		t.Error("something is still held")
	}
}

func TestEverythingIsGivenBack(t *testing.T) {
	for name, c := range map[string]struct {
		body  io.Reader
		setup func(t *testing.T, s *server) func()
		next  hostHandler
		limit time.Duration
		want  int
	}{
		"no slot": {strings.NewReader("{}"), fillSlots, nil, brief, 503},
		"no slot for this host": {strings.NewReader("{}"), func(t *testing.T, s *server) func() {
			var all []func()
			for range quizSlotsPerHost {
				one, err := s.memory.slot(t.Context(), 1)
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
		}, nil, brief, 503},
		"no room":  {strings.NewReader("{}"), func(t *testing.T, s *server) func() { return reserveAll(t, s, 1, maxMovingPerHost) }, nil, brief, 503},
		"cut off":  {iotest.ErrReader(io.ErrUnexpectedEOF), nil, nil, ample, 503},
		"too late": {iotest.TimeoutReader(iotest.OneByteReader(strings.NewReader("{}"))), nil, nil, ample, 503},
		"too large": {strings.NewReader(strings.Repeat(" ", maxQuestionsBody+1)), nil,
			(&server{quizzes: library.NewMemory()}).saveQuestions, ample, 413},
		"wrong": {strings.NewReader("{"), nil, (&server{quizzes: library.NewMemory()}).saveQuestions, ample, 400},
		"panic": {strings.NewReader("{}"), nil, func(http.ResponseWriter, *http.Request, int64) { panic("x") }, ample, 200},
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
		ctx, cancel := context.WithTimeout(t.Context(), c.limit)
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

// Every request that handles a whole quiz needs a slot, and so does a save of the settings.
func TestWhichRequestsNeedASlot(t *testing.T) {
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), port: "0"}
	id, err := s.quizzes.AddQuiz(t.Context(), 0, game.Quiz{Title: "Uji"})
	if err != nil {
		t.Fatal(err)
	}
	one := fmt.Sprint("/api/quizzes/", id)
	saved, err := s.quizzes.AddPreset(t.Context(), 0, library.Preset{Name: "Uji"})
	if err != nil {
		t.Fatal(err)
	}
	preset := fmt.Sprint("/api/presets/", saved.ID)
	routes := s.routes(t.TempDir())
	defer fillSlots(t, s)()
	for _, c := range []struct {
		method, path, body string
		want               int
	}{
		{"GET", "/api/quizzes", "", 503}, {"POST", "/api/quizzes", `{"title":"x","from":0}`, 503}, {"GET", one, "", 503},
		{"GET", one + "/questions", "", 503}, {"PUT", one + "/questions", `{"questions":[]}`, 503}, {"POST", "/api/games", "{}", 503},
		{"GET", one + "/settings", "", 503}, {"PUT", one + "/settings", `{"values":{}}`, 503},
		{"GET", "/api/presets", "", 503}, {"POST", "/api/presets", `{"name":"x","values":{}}`, 503}, {"PUT", preset, `{"values":{}}`, 503}, {"PATCH", preset, "{}", 503},
		{"DELETE", preset, "", 200},
		{"GET", "/api/me", "", 200}, {"POST", "/api/games/check", "{}", 200}, {"PATCH", one, `{"title":"Baru"}`, 200}, {"DELETE", one, "", 200},
	} {
		limit := ample
		if c.want == 503 {
			limit = brief
		}
		ctx, cancel := context.WithTimeout(t.Context(), limit)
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
	t.Helper()
	return serve(t, limit, func(w http.ResponseWriter, r *http.Request) {
		host, _ := strconv.ParseInt(r.URL.Query().Get("host"), 10, 64)
		size, _ := strconv.Atoi(r.URL.Query().Get("answer"))
		s.bounded(maxQuestionsBody, int64(size), func(w http.ResponseWriter, r *http.Request, _ int64) {
			_, _ = w.Write(make([]byte, size))
		})(w, r, host)
	})
}

func serve(t *testing.T, limit time.Duration, h http.HandlerFunc) (address string) {
	srv := httptest.NewUnstartedServer(nil)
	srv.Config = httpServer(h, limit)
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
	address := boundedServer(t, s, 30*time.Second)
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
	if took := time.Since(start); res.StatusCode != 200 || took > 15*time.Second {
		t.Errorf("another host: %d after %v", res.StatusCode, took)
	}
	// The slow uploads themselves are cut off, and told to try again.
	c := dial(t, boundedServer(t, &server{}, 2*time.Second), "PUT /?host=4 HTTP/1.1\r\nHost: x\r\nContent-Length: 9\r\n\r\n{")
	_ = c.SetReadDeadline(time.Now().Add(20 * time.Second))
	slow, err := http.ReadResponse(bufio.NewReader(c), nil)
	if err != nil || slow.StatusCode != 503 {
		t.Errorf("a slow upload: %v, %v", slow, err)
	}
}

// held reports whether any bytes are reserved.
func (m *quizMemory) held() bool {
	m.once.Do(m.init)
	if m.moving.TryAcquire(maxMoving) {
		m.moving.Release(maxMoving)
		return false
	}
	return true
}

// Waiting ends when the browser leaves, except for a save that has arrived: it is still
// made, within the time of the request, and keeps its bytes reserved until then.
func TestWhenTheBrowserLeavesWhileWaiting(t *testing.T) {
	for _, c := range []struct {
		method, body string
		limit        time.Duration
		released     bool // a slot becomes free after the browser left
		want         bool // it is handled
	}{
		{"GET", "", ample, false, false},
		{"PUT", "{}", ample, true, true},
		{"POST", "{}", ample, false, false},
		{"PUT", "{}", time.Second, false, false},
	} {
		name := fmt.Sprint(c.method, " with ", c.limit)
		s := &server{}
		release := sync.OnceFunc(fillSlots(t, s))
		left, done := make(chan struct{}), make(chan struct{})
		var handled atomic.Bool
		next := s.bounded(maxQuestionsBody, 100, func(_ http.ResponseWriter, r *http.Request, _ int64) {
			body, err := io.ReadAll(r.Body)
			if err != nil || string(body) != c.body {
				t.Errorf("%s: got %q, %v", name, body, err)
			}
			if err := r.Context().Err(); err != nil {
				t.Errorf("%s: the database would refuse: %v", name, err)
			}
			if _, ok := r.Context().Deadline(); !ok {
				t.Errorf("%s: no time limit anymore", name)
			}
			handled.Store(true)
		})
		address := serve(t, ample, func(w http.ResponseWriter, r *http.Request) {
			defer close(done)
			context.AfterFunc(r.Context(), func() { close(left) })
			ctx, cancel := context.WithTimeout(r.Context(), c.limit)
			defer cancel()
			next(w, r.WithContext(ctx), 1)
		})
		conn := dial(t, address, fmt.Sprintf("%s / HTTP/1.1\r\nHost: x\r\nContent-Length: %d\r\n\r\n%s", c.method, len(c.body), c.body))
		for end := time.Now().Add(ample); !s.memory.held(); time.Sleep(time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("%s: never arrived", name)
			}
		}
		conn.Close()
		<-left
		if c.released {
			time.Sleep(brief) // for one that gives up wrongly
			if !s.memory.held() {
				t.Errorf("%s: its bytes are not reserved anymore", name)
			}
			release()
		}
		select {
		case <-done:
		case <-time.After(ample / 2):
			t.Fatalf("%s: still waiting", name)
		}
		if handled.Load() != c.want {
			t.Errorf("%s: handled %v, want %v", name, handled.Load(), c.want)
		}
		release()
		if !s.memory.free() {
			t.Errorf("%s: something is still held", name)
		}
	}
}

// The settings page saves by itself, so its last change must not get lost, and a save
// that is cut off must be tried again instead of being called wrong.
func TestSettingsAreSavedWhenTheBrowserLeaves(t *testing.T) {
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), port: "0"}
	id, err := s.quizzes.AddQuiz(t.Context(), 0, game.Quiz{Title: "Uji"})
	if err != nil {
		t.Fatal(err)
	}
	revision, err := settings.Revision(nil)
	if err != nil {
		t.Fatal(err)
	}
	routes := s.routes(t.TempDir())
	save := func(ctx context.Context, body io.Reader) *httptest.ResponseRecorder {
		r := httptest.NewRequestWithContext(ctx, "PUT", fmt.Sprintf("http://localhost/api/quizzes/%d/settings", id), body)
		r.RemoteAddr = "127.0.0.1:1"
		w := httptest.NewRecorder()
		routes.ServeHTTP(w, r)
		return w
	}
	body := fmt.Sprintf(`{"revision":%q,"values":{"time_limit":60}}`, revision)
	if w := save(t.Context(), io.MultiReader(strings.NewReader(body[:9]), iotest.ErrReader(io.ErrUnexpectedEOF))); w.Code != 503 {
		t.Errorf("cut off: %d %s", w.Code, w.Body)
	}

	release := fillSlots(t, s)
	ctx, leave := context.WithCancel(t.Context())
	done := make(chan *httptest.ResponseRecorder)
	go func() { done <- save(ctx, strings.NewReader(body)) }()
	for end := time.Now().Add(ample); !s.memory.held(); time.Sleep(time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("never arrived")
		}
	}
	time.Sleep(brief) // the body has arrived, and it waits for a slot
	leave()
	time.Sleep(brief)
	release()
	if w := <-done; w.Code != 200 {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	if q, err := s.quizzes.Quiz(t.Context(), 0, id); err != nil || string(q.Settings["time_limit"]) != "60" {
		t.Errorf("stored %s, %v", q.Settings, err)
	}
}

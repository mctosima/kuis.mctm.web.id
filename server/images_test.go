package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/iotest"

	"kuis/internal/game"
	"kuis/internal/images"
	"kuis/internal/library"
	"kuis/internal/store"
)

func pngOf(t *testing.T, w, h int) string {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewGray(image.Rect(0, 0, w, h))); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

// upload sends an image as the page of this computer does, with login off.
func upload(ctx context.Context, h http.Handler, body io.Reader) *httptest.ResponseRecorder {
	r := httptest.NewRequestWithContext(ctx, "POST", "http://localhost/api/images", body)
	r.RemoteAddr = "127.0.0.1:1"
	r.Header.Set("Content-Type", "image/gif") // must not matter
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestImageIsStoredAndServed(t *testing.T) {
	s := &server{images: images.NewMemory()}
	routes := s.routes(t.TempDir())
	picture := pngOf(t, 4, 3)
	w := upload(t.Context(), routes, strings.NewReader(picture))
	var answer struct {
		Key, URL      string
		Width, Height int
	}
	if err := json.Unmarshal(w.Body.Bytes(), &answer); err != nil || w.Code != 201 || answer.URL != "/media/"+answer.Key || answer.Width != 4 || answer.Height != 3 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	get := httptest.NewRecorder()
	routes.ServeHTTP(get, httptest.NewRequest("GET", answer.URL, nil))
	h := get.Header()
	if get.Code != 200 || get.Body.String() != picture || h.Get("Content-Type") != "image/png" ||
		h.Get("X-Content-Type-Options") != "nosniff" || !strings.Contains(h.Get("Cache-Control"), "immutable") {
		t.Errorf("%d %v", get.Code, h)
	}
	get = httptest.NewRecorder()
	if routes.ServeHTTP(get, httptest.NewRequest("GET", "/media/other.png", nil)); get.Code != 404 {
		t.Errorf("an unknown image: %d", get.Code)
	}
}

// fails is a store that always gives the same error.
type fails struct{ error }

func (f fails) Add(context.Context, int64, images.Image, []byte) error { return f.error }
func (fails) URL(string) string                                        { return "" }

func TestImagesThatAreRefused(t *testing.T) {
	good := pngOf(t, 4, 3)
	for name, c := range map[string]struct {
		store  images.Store
		body   io.Reader
		status int
		code   string
	}{
		"off":          {nil, strings.NewReader(good), 501, "images_off"},
		"no image":     {images.NewMemory(), strings.NewReader("<svg/>"), 415, "image_type"},
		"empty":        {images.NewMemory(), strings.NewReader(""), 415, "image_type"},
		"too large":    {images.NewMemory(), strings.NewReader(good + strings.Repeat("x", images.Max.Bytes)), 413, "image_too_large"},
		"too wide":     {images.NewMemory(), strings.NewReader(pngOf(t, images.Max.Side+1, 1)), 422, "image_dimensions"},
		"cut off":      {images.NewMemory(), iotest.ErrReader(io.ErrUnexpectedEOF), 503, "failed"},
		"host full":    {fails{images.ErrHostFull}, strings.NewReader(good), 409, "image_limit"},
		"storage full": {fails{images.ErrStorageFull}, strings.NewReader(good), 409, "image_storage_full"},
		"R2 is down":   {fails{errors.New("secret detail")}, strings.NewReader(good), 503, "failed"},
	} {
		s := &server{images: c.store}
		if w := upload(t.Context(), s.routes(t.TempDir()), c.body); w.Code != c.status || strings.TrimSpace(w.Body.String()) != `{"error":"`+c.code+`"}` {
			t.Errorf("%s: %d %s, want %d %s", name, w.Code, w.Body, c.status, c.code)
		}
		if !s.uploads.free() {
			t.Errorf("%s: something is still held", name)
		}
	}
}

func TestImagesNeedAHost(t *testing.T) {
	srv, google := loginServer(t) // images are off here, so whoever may upload hears that
	admin, player, nobody := newTeacher(t, srv), newTeacher(t, srv), newTeacher(t, srv)
	admin.logIn(google, "admin@example.com")
	player.logIn(google, "someone@example.com")
	admin.want("POST", "/api/images", 501, "images_off")
	player.want("POST", "/api/images", 403, "not_host")
	nobody.want("POST", "/api/images", 401, "login_required")
	req, _ := http.NewRequest("POST", srv.URL+"/api/images", nil)
	req.Header.Set("Origin", "https://evil.example")
	res, err := admin.c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 403 {
		t.Errorf("from another website: %d", res.StatusCode)
	}
}

// waits is a store that keeps an upload until the test lets it go.
type waits struct {
	fails
	in, out chan struct{}
}

func (s waits) Add(ctx context.Context, _ int64, _ images.Image, _ []byte) error {
	s.in <- struct{}{}
	<-s.out
	return ctx.Err()
}

// Uploads wait for each other, never for quizzes, and quizzes never wait for uploads.
func TestUploadsHaveTheirOwnSlots(t *testing.T) {
	slow := waits{in: make(chan struct{}, 9), out: make(chan struct{})}
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), images: slow}
	routes := s.routes(t.TempDir())
	good := pngOf(t, 4, 3)
	leave, left := context.WithCancel(t.Context())
	done := make(chan int, quizSlotsPerHost)
	for range quizSlotsPerHost {
		go func() { done <- upload(leave, routes, strings.NewReader(good)).Code }()
	}
	for range quizSlotsPerHost {
		<-slow.in
	}
	ctx, cancel := context.WithTimeout(t.Context(), brief)
	defer cancel()
	if w := upload(ctx, routes, strings.NewReader(good)); w.Code != 503 || len(slow.in) > 0 {
		t.Errorf("one more upload of the same host: %d %s", w.Code, w.Body)
	}
	if !s.memory.free() {
		t.Error("an upload holds something that quizzes need")
	}
	left() // the browsers leave, but what has arrived is still finished
	close(slow.out)
	for range quizSlotsPerHost {
		if code := <-done; code != 201 {
			t.Errorf("an upload whose browser left: %d", code)
		}
	}
}

func TestImageSettings(t *testing.T) {
	db := &store.Store{}
	for name, c := range map[string]struct {
		account, id, secret, public string
		db                          *store.Store
		url                         string // empty when images are off
		ok                          bool
	}{
		"development":         {db: nil, url: "/media/x", ok: true},
		"not set up yet":      {db: db, ok: true},
		"complete":            {"a", "b", "c", "", db, "https://kuis-media.mctm.web.id/x", true},
		"own address":         {"a", "b", "c", "https://media.test/", db, "https://media.test/x", true},
		"no secret":           {"a", "b", "", "", db, "", false},
		"only the secret":     {"", "", "c", "", db, "", false},
		"no account":          {"", "b", "c", "", nil, "", false},
		"unsafe address":      {"a", "b", "c", "http://media.test", db, "", false},
		"R2 without database": {"a", "b", "c", "", nil, "", false},
	} {
		t.Setenv("R2_ACCOUNT_ID", c.account)
		t.Setenv("R2_ACCESS_KEY_ID", c.id)
		t.Setenv("R2_SECRET_ACCESS_KEY", c.secret)
		t.Setenv("R2_PUBLIC_URL", c.public)
		got, err := openImages(c.db)
		if (err == nil) != c.ok || (got != nil) != (c.url != "") || got != nil && got.URL("x") != c.url {
			t.Errorf("%s: %v, %v", name, got, err)
		}
	}
}

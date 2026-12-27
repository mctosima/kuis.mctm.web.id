package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"testing/iotest"

	"kuis/internal/game"
	"kuis/internal/images"
	"kuis/internal/library"
	"kuis/internal/settings"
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

// The editor of one teacher can still be open when the next one logs in on the same laptop. Whoever is refused hears why, also with a large
// image that is still on its way.
func TestImagesRefuseThePageOfAnotherHost(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	large := strings.Repeat("x", 4*images.Max.Bytes)
	post := func(query string, status int, code string) {
		t.Helper()
		res, err := b.c.Post(srv.URL+"/api/images"+query, "image/jpeg", strings.NewReader(large))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if body, _ := io.ReadAll(res.Body); res.StatusCode != status || !strings.Contains(string(body), code) {
			t.Errorf("%s: %d %s, want %d %s", query, res.StatusCode, body, status, code)
		}
	}
	post("", 401, "login_required")
	b.logIn(google, "admin@example.com")
	quiz := b.send("POST", "/api/quizzes", ask{"title": "Milikku"}, 201, "id")
	var page struct{ Host int64 }
	_, text, _ := b.do("GET", fmt.Sprintf("/api/quizzes/%d/questions", quiz), nil)
	if err := json.Unmarshal([]byte(text), &page); err != nil || page.Host == 0 {
		t.Fatal(text, err)
	}
	post(fmt.Sprint("?host=", page.Host+1), 403, "other_account")
	post(fmt.Sprint("?host=", page.Host), 501, "images_off") // past that check
}

func TestQuestionsUseOnlyOwnImages(t *testing.T) {
	memory := images.NewMemory()
	s := &server{quizzes: library.NewMemory(), images: memory, owners: memory}
	raw := []byte(pngOf(t, 4, 3))
	add := func(host int64) string {
		t.Helper()
		img, err := images.Check(raw)
		if err == nil {
			err = memory.Add(t.Context(), host, img, raw)
		}
		if err != nil {
			t.Fatal(err)
		}
		return img.Key
	}
	mine, second, theirs := add(1), add(1), add(2)
	id, err := s.quizzes.AddQuiz(t.Context(), 1, game.Quiz{Title: "Uji"})
	if err != nil {
		t.Fatal(err)
	}
	call := func(handle hostHandler, id int64, body string) string {
		w, r := httptest.NewRecorder(), httptest.NewRequest("POST", "/", strings.NewReader(body))
		r.SetPathValue("id", fmt.Sprint(id))
		handle(w, r, 1)
		return fmt.Sprint(w.Code, " ", w.Body)
	}
	stored := func(id int64) (keys []string) {
		t.Helper()
		q, err := s.quizzes.Quiz(t.Context(), 1, id)
		if err != nil {
			t.Fatal(err)
		}
		for _, one := range q.Questions {
			keys = append(keys, one.Image)
		}
		return keys
	}
	save := func(keys ...string) string {
		t.Helper()
		q, err := s.quizzes.Quiz(t.Context(), 1, id)
		if err != nil {
			t.Fatal(err)
		}
		revision, err := library.Revision(q.Questions)
		if err != nil {
			t.Fatal(err)
		}
		var questions []settings.Question
		for _, key := range keys {
			questions = append(questions, settings.Question{Type: "true_false", Text: "Uji", Options: []string{"Benar", "Salah"}, Correct: 1, Image: key})
		}
		body, _ := json.Marshal(ask{"revision": revision, "questions": questions})
		return call(s.saveQuestions, id, string(body))
	}
	good := []string{mine, "", second, mine} // twice is fine
	if got := save(good...); !strings.HasPrefix(got, "200 ") || !slices.Equal(stored(id), good) {
		t.Errorf("own images: %s, %q", got, stored(id))
	}
	for _, bad := range []string{theirs, "made up", "../" + mine, strings.ToUpper(mine)} {
		if got := save("", bad, mine); !strings.HasPrefix(got, "422 ") || !strings.Contains(got, `"error":"questions_invalid","issues":[{"question":2,"code":"image_unknown"}]`) {
			t.Errorf("image %q: %s", bad, got)
		}
	}
	if got := stored(id); !slices.Equal(got, good) {
		t.Errorf("a refused save changed the images: %q", got)
	}
	if got := call(s.questions, id, ""); !strings.Contains(got, `"images":{"bytes":500000,"side":1600,"url":"/media/"}`) || !strings.Contains(got, `"image":"`+mine+`"`) || !strings.Contains(got, `"host":1`) {
		t.Error(got)
	}
	if got := call(s.quizInfo, id, ""); strings.Contains(got, mine) {
		t.Errorf("the start page, which may be on the projector, gets an image: %s", got)
	}

	// A quiz of another host, or one that is gone, gets the answer that it gets without images, whatever the image is.
	foreign, err := s.quizzes.AddQuiz(t.Context(), 2, game.Quiz{Title: "Milik orang lain"})
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []int64{foreign, 999} {
		for _, key := range []string{"", mine, theirs, "made up"} {
			body, _ := json.Marshal(ask{"revision": "", "questions": []settings.Question{{Type: "true_false", Text: "Uji", Options: []string{"Benar", "Salah"}, Correct: 1, Image: key}}})
			if got := strings.TrimSpace(call(s.saveQuestions, id, string(body))); got != `404 {"error":"quiz_not_found"}` {
				t.Errorf("quiz %d, image %q: %s", id, key, got)
			}
		}
	}

	// A copy keeps them.
	call(s.addQuiz, 0, fmt.Sprintf(`{"title":"Salinan","from":%d}`, id))
	if got := stored(foreign + 1); !slices.Equal(got, good) {
		t.Errorf("the copy has %q", got)
	}

	// While images are off, those that are there stay.
	s.images = nil
	if got := save(mine, second); !strings.HasPrefix(got, "200 ") || !slices.Equal(stored(id), []string{mine, second}) {
		t.Errorf("with images off: %s, %q", got, stored(id))
	}
	if got := call(s.questions, id, ""); strings.Contains(got, `"images"`) || !strings.Contains(got, mine) {
		t.Errorf("with images off: %s", got)
	}
}

func TestPagesMayShowImages(t *testing.T) {
	r2, err := images.NewR2(images.Config{AccountID: "a", AccessKeyID: "b", SecretAccessKey: "c", PublicURL: "https://media.test/kuis"}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for want, store := range map[string]images.Store{
		"img-src 'self' data: https://media.test;": r2,
		"img-src 'self' data:;":                    images.NewMemory(),
		"img-src 'self' data:; ":                   nil,
	} {
		w := httptest.NewRecorder()
		(&server{images: store}).routes(t.TempDir()).ServeHTTP(w, httptest.NewRequest("GET", "/version", nil))
		if got := w.Header().Get("Content-Security-Policy"); !strings.Contains(got, want) {
			t.Errorf("%s, want %s", got, want)
		}
	}
}

package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/iotest"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

// send checks the answer and returns the id in it, if any.
func (b *teacher) send(method, path string, body any, status int, part string) int64 {
	b.t.Helper()
	got, text, _ := b.do(method, path, body)
	if got != status || !strings.Contains(text, part) {
		b.t.Errorf("%s %s %v: %d %s, want %d with %s", method, path, body, got, text, status, part)
	}
	var answer struct{ ID int64 }
	_ = json.Unmarshal([]byte(text), &answer)
	return answer.ID
}

type ask map[string]any

func TestHostManagesOwnQuizzes(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	b.send("GET", "/api/quizzes", nil, 200, `"quizzes":[]`)
	b.send("GET", "/api/quizzes", nil, 200, `"sample":{"id":0,"title":"Dasar Algoritma","questions":5,"unfinished":0}`)

	empty := b.send("POST", "/api/quizzes", ask{"title": "  Baru  "}, 201, `"title":"Baru","questions":0,"unfinished":0`)
	copied := b.send("POST", "/api/quizzes", ask{"title": "Salinan", "from": 0}, 201, `"questions":5,"unfinished":0`)
	again := b.send("POST", "/api/quizzes", ask{"title": "Salinan kedua", "from": copied}, 201, `"questions":5`)
	b.send("GET", fmt.Sprint("/api/quizzes/", again), nil, 200, `"title":"Salinan kedua"`)
	b.send("PATCH", fmt.Sprint("/api/quizzes/", copied), ask{"title": "Ujian"}, 200, `"title":"Ujian"`)
	b.send("GET", fmt.Sprint("/api/quizzes/", copied), nil, 200, `"title":"Ujian"`)
	b.send("GET", fmt.Sprint("/api/quizzes/", again), nil, 200, `"title":"Salinan kedua"`)

	b.send("POST", "/api/games", ask{"quiz": copied}, 201, "code")
	b.send("POST", "/api/games", ask{"quiz": empty}, 422, `{"error":"quiz_unfinished","issues":[]}`)
	b.send("GET", fmt.Sprint("/api/quizzes/", empty), nil, 200, `"issues":[]`)
	b.send("GET", "/api/quizzes/0", nil, 200, `"issues":[]`)
	b.send("GET", "/api/quiz", nil, 404, "") // gone since "My quizzes"
	b.send("DELETE", fmt.Sprint("/api/quizzes/", copied), nil, 200, "ok")
	b.send("POST", "/api/games", ask{"quiz": copied}, 404, "quiz_not_found")
	b.send("GET", fmt.Sprint("/api/quizzes/", again), nil, 200, `"questions":5`)

	for _, title := range []string{"", "  ", strings.Repeat("x", library.MaxTitle+1)} {
		b.send("POST", "/api/quizzes", ask{"title": title}, 400, "title_invalid")
		b.send("PATCH", fmt.Sprint("/api/quizzes/", again), ask{"title": title}, 400, "title_invalid")
	}
	b.send("POST", "/api/quizzes", ask{"title": "x", "from": 999}, 404, "quiz_not_found")
	b.send("POST", "/api/quizzes", ask{"title": 5}, 400, "bad_request")
	b.send("GET", "/api/quizzes/abc", nil, 404, "quiz_not_found")
	// Everyone shares the sample, so nobody can change it.
	b.send("PATCH", "/api/quizzes/0", ask{"title": "x"}, 404, "quiz_not_found")
	b.send("DELETE", "/api/quizzes/0", nil, 404, "quiz_not_found")
	b.send("GET", "/api/quizzes/0/questions", nil, 404, "quiz_not_found")
	b.send("PUT", "/api/quizzes/0/questions", ask{"questions": []ask{}}, 404, "quiz_not_found")
}

func TestQuizzesNeedTheirHost(t *testing.T) {
	srv, google := loginServer(t)
	admin, player, nobody := newTeacher(t, srv), newTeacher(t, srv), newTeacher(t, srv)
	admin.logIn(google, "admin@example.com")
	player.logIn(google, "someone@example.com")
	id := admin.send("POST", "/api/quizzes", ask{"title": "Rahasia", "from": 0}, 201, "id")
	one := fmt.Sprint("/api/quizzes/", id)
	for _, c := range []struct{ method, path string }{
		{"GET", "/api/quizzes"}, {"POST", "/api/quizzes"}, {"GET", one}, {"PATCH", one}, {"DELETE", one},
		{"GET", one + "/questions"}, {"PUT", one + "/questions"}, {"GET", one + "/settings"}, {"PUT", one + "/settings"},
	} {
		player.send(c.method, c.path, ask{"title": "x"}, 403, "not_host")
		nobody.send(c.method, c.path, ask{"title": "x"}, 401, "login_required")
	}
	// A teacher who lost access may finish a game, so every account can ask about one. Without its token the answer says nothing.
	g := admin.openGame()
	player.check(room{g.Code, "wrong"}, over)
	player.check(g, others) // on a shared laptop
	player.send("POST", "/api/games", ask{}, 403, "not_host")
	nobody.send("POST", "/api/games/check", ask{}, 401, "login_required")

	// Two hosts: the admin's list is not the other host's list.
	s := &server{quizzes: library.NewMemory()}
	mine, err := s.quizzes.AddQuiz(t.Context(), 1, game.Quiz{Title: "Milik 1"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.quiz(t.Context(), 2, mine); err != library.ErrNotFound {
		t.Errorf("host 2 reads the quiz of host 1: %v", err)
	}
	for what, c := range map[string]struct {
		handle hostHandler
		body   string
		own    int
	}{
		"read": {s.questions, "", 200}, "save": {s.saveQuestions, `{"questions":[]}`, 200}, "info": {s.quizInfo, "", 200},
		"read settings": {s.settings, "", 200}, "save settings": {s.saveSettings, `{"values":{}}`, 200},
		"open": {s.createGame, fmt.Sprintf(`{"quiz":%d}`, mine), 422},
	} {
		for host, want := range map[int64]int{1: c.own, 2: 404} {
			w, r := httptest.NewRecorder(), httptest.NewRequest("POST", "/", strings.NewReader(c.body))
			r.SetPathValue("id", fmt.Sprint(mine))
			if c.handle(w, r, host); w.Code != want || host == 2 && strings.Contains(w.Body.String(), "issues") {
				t.Errorf("host %d, %s: %d %s", host, what, w.Code, w.Body)
			}
		}
	}
	w := httptest.NewRecorder()
	if s.listQuizzes(w, httptest.NewRequest("GET", "/", nil), 2); !strings.Contains(w.Body.String(), `"quizzes":[]`) {
		t.Errorf("host 2 lists the quiz of host 1: %s", w.Body)
	}
}

func TestOtherSitesCannotChangeQuizzes(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	path := fmt.Sprint("/api/quizzes/", b.send("POST", "/api/quizzes", ask{"title": "Ada"}, 201, "id"))
	for _, method := range []string{"PATCH", "DELETE", "PUT"} {
		path := path
		if method == "PUT" {
			path += "/questions"
		}
		for origin, want := range map[string]bool{"https://evil.example": false, testSite: true} {
			req, _ := http.NewRequest("OPTIONS", srv.URL+path, nil)
			req.Header.Set("Origin", origin)
			req.Header.Set("Access-Control-Request-Method", method)
			res, err := b.c.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			if got := strings.Contains(res.Header.Get("Access-Control-Allow-Methods"), method); got != want {
				t.Errorf("%s from %s: allowed %v", method, origin, got)
			}
		}
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(`{"title":"Diganti"}`))
		req.Header.Set("Origin", "https://evil.example")
		res, err := b.c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 403 {
			t.Errorf("%s from another site: %d", method, res.StatusCode)
		}
	}
	b.send("GET", path, nil, 200, `"title":"Ada"`)
}

// A mistake in the quiz file must not hide the host's own quizzes.
func TestBrokenSample(t *testing.T) {
	file := filepath.Join(t.TempDir(), "rusak.json")
	if err := os.WriteFile(file, []byte(`{"title":"x","questions":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	srv, google := loginServer(t, file)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	b.send("POST", "/api/quizzes", ask{"title": "Ada"}, 201, "id")
	b.send("GET", "/api/quizzes", nil, 200, `"sample_error":"quiz has no questions"`)
	b.send("GET", "/api/quizzes", nil, 200, `"title":"Ada"`)
	b.send("POST", "/api/games", ask{"quiz": 0}, 422, `"detail":"quiz has no questions","error":"quiz_invalid"`)
	b.send("POST", "/api/quizzes", ask{"title": "x", "from": 0}, 422, "quiz_invalid")
}

// The start page and the server agree on which quizzes can be played.
func TestSampleWithLongText(t *testing.T) {
	file := filepath.Join(t.TempDir(), "panjang.json")
	long := strings.Repeat("x", library.MaxContent.Text+1)
	if err := os.WriteFile(file, []byte(`{"title":"x","questions":[{"type":"true_false","text":"`+long+`","options":["Benar","Salah"],"correct":1}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	srv, google := loginServer(t, file)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	issues := `"issues":[{"question":1,"code":"text_too_long"}]`
	b.send("GET", "/api/quizzes/0", nil, 200, issues)
	b.send("POST", "/api/games", ask{"quiz": 0}, 422, `{"error":"quiz_unfinished",`+issues)
}

func TestValueLimit(t *testing.T) {
	for text, values := range map[string]int{
		`{"a":[1,2,3]}`: 4, `["a,[{\",,","b\\",[[]]]`: 5, `"a"`: 0, `[{},{},{}]`: 6,
	} {
		for left, fits := range map[int]bool{values: true, values - 1: false} {
			for name, r := range map[string]io.Reader{"at once": strings.NewReader(text), "in pieces": iotest.OneByteReader(strings.NewReader(text))} {
				if left < 0 {
					continue
				}
				got, err := io.ReadAll(&valueLimit{Reader: r, left: left})
				if fits && (err != nil || string(got) != text) || !fits && err != errTooManyValues {
					t.Errorf("%s with a limit of %d, %s: %q, %v", text, left, name, got, err)
				}
			}
		}
	}
}

// Otherwise a browser would say that the connection was lost instead of what is wrong.
func TestTooLargeIsReadToTheEnd(t *testing.T) {
	s := &server{quizzes: library.NewMemory()}
	questions, settings := s.bounded(maxQuestionsBody, 0, s.saveQuestions), s.bounded(maxSettingsBody, 0, s.saveSettings)
	for name, c := range map[string]struct {
		save hostHandler
		text string
	}{
		"bytes":             {questions, `{"revision":"` + strings.Repeat("x", 2*maxQuestionsBody) + `"}`},
		"values":            {questions, `{"questions":[` + strings.Repeat("{},", maxQuestionsValues*10) + `{}]}`},
		"bytes in settings": {settings, `{"revision":"` + strings.Repeat("x", 2*maxSettingsBody) + `"}`},
		"many settings":     {settings, `{"values":{"x":[` + strings.Repeat("1,", maxSettingsValues*10) + `1]}}`},
	} {
		body := strings.NewReader(c.text)
		w, r := httptest.NewRecorder(), httptest.NewRequest("PUT", "/", body)
		if c.save(w, r, 1); w.Code != 413 || body.Len() != 0 {
			t.Errorf("%s: %d with %d bytes not read", name, w.Code, body.Len())
		}
	}
}

func TestHostEditsQuestions(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	quiz := b.send("POST", "/api/quizzes", ask{"title": "Baru"}, 201, "id")
	path := fmt.Sprintf("/api/quizzes/%d/questions", quiz)
	type page struct {
		Revision  string
		Questions []ask
	}
	read := func(path string) (p page) {
		t.Helper()
		_, text, _ := b.do("GET", path, nil)
		if err := json.Unmarshal([]byte(text), &p); err != nil || p.Revision == "" {
			t.Fatalf("%s: %v", text, err)
		}
		return p
	}
	b.send("GET", path, nil, 200, `"questions":[]`)
	b.send("GET", path, nil, 200, `"multiple_choice":{"min":2,"max":6}`)
	b.send("GET", path, nil, 200, fmt.Sprintf(`"limits":{"questions":%d,`, library.MaxContent.Questions))

	// A draft is saved, but a game waits until it is finished.
	empty := read(path).Revision
	draft := ask{"type": "multiple_choice", "text": "Ibu kota?", "options": []string{"Jakarta", ""}}
	b.send("PUT", path, ask{"revision": empty, "questions": []ask{draft}}, 200,
		`"issues":[{"question":1,"code":"option_empty","option":2},{"question":1,"code":"correct_missing"}]`)
	b.send("GET", path, nil, 200, `"code":"correct_missing"`)
	issues := `"issues":[{"question":1,"code":"option_empty","option":2},{"question":1,"code":"correct_missing"}]`
	b.send("POST", "/api/games", ask{"quiz": quiz}, 422, `{"error":"quiz_unfinished",`+issues+`}`)
	info := fmt.Sprint("/api/quizzes/", quiz)
	b.send("GET", info, nil, 200, issues)
	if _, text, _ := b.do("GET", info, nil); strings.Contains(text, "Jakarta") || strings.Contains(text, "Ibu kota") || strings.Contains(text, `"options"`) {
		t.Errorf("the start page gets the questions: %s", text)
	}
	b.send("GET", "/api/quizzes", nil, 200, `"title":"Baru","questions":1,"unfinished":1}`)
	b.send("POST", "/api/quizzes", ask{"title": "Salinan draf", "from": quiz}, 201, `"questions":1,"unfinished":1}`)
	now := read(path).Revision
	b.send("PUT", path, ask{"revision": empty, "questions": []ask{}}, 409, "quiz_changed")
	draft["options"], draft["correct"], draft["settings"] = []string{"Jakarta", "Bandung"}, 1, ask{"time_limit": nil}
	b.send("PUT", path, ask{"revision": now, "questions": []ask{draft}}, 200, `"issues":[]`)
	b.send("POST", "/api/games", ask{"quiz": quiz}, 201, "code")
	b.send("GET", info, nil, 200, `"issues":[]`)
	b.send("GET", "/api/quizzes", nil, 200, `"title":"Baru","questions":1,"unfinished":0}`)

	// Nothing is saved when one question can never be right, or the request is not whole.
	now = read(path).Revision
	b.send("PUT", path, ask{"revision": now, "questions": []ask{draft, {"type": "essay", "correct": 0}}}, 422, `"error":"questions_invalid","issues":[{"question":2,"code":"type_unknown"}`)
	tooMany := make([]ask, library.MaxContent.Questions+1)
	b.send("PUT", path, ask{"revision": now, "questions": tooMany}, 422, "question_limit")
	b.send("PUT", path, ask{"revision": now}, 400, "bad_request")
	b.send("PUT", path, nil, 400, "bad_request")
	b.send("PUT", path, ask{"revision": now, "questions": []ask{{"type": "true_false", "video": "x"}}}, 400, "bad_request")
	b.send("PUT", path, ask{"revision": now, "questions": []ask{{"text": strings.Repeat("x", maxQuestionsBody)}}}, 413, "quiz_too_large")
	b.send("PUT", "/api/quizzes/999/questions", ask{"questions": []ask{}}, 404, "quiz_not_found")
	if got := read(path); got.Revision != now || len(got.Questions) != 1 {
		t.Errorf("a refused save changed the quiz: %+v", got)
	}

	// Whatever a browser sends, the answer stays short.
	keys := func(n, size int) ask {
		m := ask{}
		for i := range n {
			m[fmt.Sprint(i, strings.Repeat("k", size))] = 1
		}
		return m
	}
	worst := ask{"type": "multiple_choice", "options": make([]string, 60), "correct": 99, "settings": keys(20, 200),
		"text": strings.Repeat(" ", library.MaxContent.Text+1), "explanation": strings.Repeat(" ", library.MaxContent.Explanation+1)}
	for name, c := range map[string]struct {
		questions []ask
		status    int
		part      string
	}{
		"seven options":    {[]ask{{"type": "multiple_choice", "options": make([]string, 7)}}, 422, "options_too_many"},
		"5000 options":     {[]ask{{"type": "multiple_choice", "options": make([]string, 5000)}}, 422, "options_too_many"},
		"5000 long ones":   {[]ask{{"type": "multiple_choice", "options": slices.Repeat([]string{strings.Repeat("x", library.MaxContent.Option+1)}, 5000)}}, 422, "option_too_long"},
		"a million":        {[]ask{{"type": "multiple_choice", "options": make([]int, 1_000_000)}}, 413, "quiz_too_large"},
		"5000 settings":    {[]ask{{"type": "true_false", "settings": keys(5000, 100)}}, 422, "setting_invalid"},
		"too many of them": {[]ask{{"type": "true_false", "settings": keys(20_000, 1)}}, 413, "quiz_too_large"},
		"long key":         {[]ask{{"type": "true_false", "settings": keys(1, 2_000_000)}}, 422, "setting_invalid"},
		"long value":       {[]ask{{"type": "true_false", "settings": ask{"time_limit": strings.Repeat("9", 2_000_000)}}}, 422, "setting_invalid"},
		"long type":        {[]ask{{"type": strings.Repeat("x", 2_000_000)}}, 422, "type_unknown"},
		"nested":           {[]ask{{"type": "true_false", "settings": ask{"time_limit": make([][]int, 20_000)}}}, 413, "quiz_too_large"},
		"all of it":        {slices.Repeat([]ask{worst}, library.MaxContent.Questions), 422, "options_too_many"},
	} {
		status, text, _ := b.do("PUT", path, ask{"revision": now, "questions": c.questions})
		if status != c.status || !strings.Contains(text, c.part) || len(text) > 1500*len(c.questions) {
			t.Errorf("%s: %d with %d bytes, %.200s", name, status, len(text), text)
		}
	}

	// The largest quiz fits, in the script that needs the most bytes.
	limits, long := library.MaxContent, func(n int) string { return strings.Repeat("🤠", n) }
	size := settings.Types["multiple_choice"].Max
	big := ask{"type": "multiple_choice", "text": long(limits.Text), "correct": 1, "explanation": long(limits.Explanation),
		"options": slices.Repeat([]string{long(limits.Option)}, size), "settings": ask{"time_limit": 40, "points.correct": 1, "points.wrong": 0, "points.multiplier": 2,
			"speed_bonus.max": 9, "confidence.enabled": false, "discussion.enabled": true, "discussion.duration": nil, "reveal.correct_answer": "at_end"}}
	b.send("PUT", path, ask{"revision": now, "questions": slices.Repeat([]ask{big}, limits.Questions)}, 200, `"issues":[]`)

	// Sent back as they were read, the questions of a copied quiz stay the same.
	copied := fmt.Sprintf("/api/quizzes/%d/questions", b.send("POST", "/api/quizzes", ask{"title": "Salinan", "from": 0}, 201, "id"))
	_, before, _ := b.do("GET", copied, nil)
	p := read(copied)
	b.send("PUT", copied, ask{"revision": p.Revision, "questions": p.Questions}, 200, p.Revision)
	if _, after, _ := b.do("GET", copied, nil); after != before || !strings.Contains(after, `"settings":{"time_limit":20}`) {
		t.Errorf("before %s\nafter  %s", before, after)
	}
}

func TestHostChangesSettings(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	quiz := b.send("POST", "/api/quizzes", ask{"title": "Baru", "from": 0}, 201, "id")
	info := fmt.Sprint("/api/quizzes/", quiz)
	path := info + "/settings"
	type page struct {
		Title    string
		Revision string
		Values   map[string]any
		Groups   []settings.Group
		Settings []map[string]any
		Ranges   []settings.Range
	}
	read := func(path string) (p page) {
		t.Helper()
		_, text, _ := b.do("GET", path, nil)
		if err := json.Unmarshal([]byte(text), &p); err != nil || p.Revision == "" || p.Values == nil {
			t.Fatalf("%s: %v", text, err)
		}
		return p
	}
	start := read(path)
	if start.Title != "Baru" || len(start.Values) != 0 || len(start.Groups) == 0 || len(start.Settings) != len(settings.Definitions) || start.Settings[0]["default"] != true || len(start.Ranges) != 3 {
		t.Errorf("the page gets %+v", start)
	}
	for _, part := range []string{`"problems":[]`, `"advice":[]`, `"label":"Setelah setiap soal"`, `"limits":{`, `"types":{`} {
		b.send("GET", path, nil, 200, part)
	}
	b.send("GET", info, nil, 200, `"changed":[]`)

	// What can be used is saved, and the rest is named.
	b.send("PUT", path, ask{"revision": start.Revision, "values": ask{"confidence.enabled": false, "time_limit": 60, "leaderboard.size": "banyak"}}, 200,
		`"problems":[{"code":"number_invalid","setting":"leaderboard.size"}]`)
	now := read(path)
	if len(now.Values) != 2 || now.Values["time_limit"] != 60.0 {
		t.Errorf("stored %v", now.Values)
	}
	b.send("GET", info, nil, 200, `"changed":[{"label":"Tanya keyakinan","on":false},{"label":"Batas waktu","number":60,"unit":"detik"}]`)
	b.send("GET", info, nil, 200, `"time_limit":60`)
	b.send("PUT", path, ask{"revision": start.Revision, "values": ask{"time_limit": 90}}, 409, "quiz_changed")
	b.send("PUT", path, ask{"revision": start.Revision, "values": ask{"confidence.enabled": false, "time_limit": 60}}, 200, now.Revision) // the first answer was lost
	b.send("PUT", path, ask{"revision": now.Revision, "values": ask{"discussion.show_distribution": true, "time_limit": 60}}, 200, `"advice":[{"setting":"discussion.show_distribution","code":"warn"}]`)

	now = read(path)
	b.send("PUT", path, ask{"revision": now.Revision}, 400, "bad_request")
	b.send("PUT", path, nil, 400, "bad_request")
	b.send("PUT", path, ask{"revision": now.Revision, "values": ask{}, "value": 1}, 400, "bad_request")
	b.send("PUT", path, ask{"revision": now.Revision, "values": ask{"discussion.prompt": strings.Repeat("x", maxSettingsBody)}}, 413, "quiz_too_large")
	b.send("PUT", path, ask{"revision": now.Revision, "values": ask{"confidence.levels": make([]int, maxSettingsValues+1)}}, 413, "quiz_too_large")
	b.send("PUT", "/api/quizzes/0/settings", ask{"values": ask{}}, 404, "quiz_not_found")
	b.send("GET", "/api/quizzes/0/settings", nil, 404, "quiz_not_found")
	if got := read(path); got.Revision != now.Revision {
		t.Errorf("a refused save changed the settings: %v", got.Values)
	}

	// The start page may be on the projector, so it never gets the warm-up question.
	long := func(n int) string { return strings.Repeat("\u0001", n) } // six bytes each on the way
	size, limits := settings.Types["multiple_choice"].Max, settings.Longest
	warmup := ask{"type": "multiple_choice", "text": "Rahasia" + long(limits.Text-7), "options": slices.Repeat([]string{long(limits.Option)}, size), "correct": 2, "explanation": long(limits.Explanation)}
	b.send("PUT", path, ask{"revision": now.Revision, "values": ask{"warmup.question": warmup}}, 200, `"problems":[]`)
	b.send("GET", path, nil, 200, "Rahasia")
	if _, text, _ := b.do("GET", info, nil); strings.Contains(text, "Rahasia") || !strings.Contains(text, `"changed":[{"label":"Isi soal pemanasan"}]`) {
		t.Errorf("the start page gets %.300s", text)
	}
	b.send("POST", "/api/games", ask{"quiz": quiz}, 201, "code")
}

func TestSettingsGoAlongInACopy(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	source := b.send("POST", "/api/quizzes", ask{"title": "Asal", "from": 0, "settings": ask{"time_limit": 60, "leaderboard.size": 99}}, 201, `"questions":5`)
	path := func(id int64, what string) string { return fmt.Sprintf("/api/quizzes/%d/%s", id, what) }
	has := func(id int64, want string) {
		t.Helper()
		b.send("GET", path(id, "settings"), nil, 200, `"values":`+want)
	}
	has(source, `{"time_limit":60}`)
	phone := func(id int64, limit int) {
		t.Helper()
		b.send("GET", path(id, "questions"), nil, 200, fmt.Sprintf(`"phone":{"time_limit":%d,`, limit))
	}
	phone(source, 60)
	b.send("GET", path(source, "questions"), nil, 200, `"settings":{"time_limit":60}`)
	has(b.send("POST", "/api/quizzes", ask{"title": "a", "from": source}, 201, `"questions":5`), `{"time_limit":60}`)
	has(b.send("POST", "/api/quizzes", ask{"title": "b", "from": source, "settings": ask{"add_time_step": 20}}, 201, `"questions":5`), `{"add_time_step":20}`)
	// The editor makes an empty copy and sends the questions after it.
	mine := ask{"time_limit": 90}
	made := b.send("POST", "/api/quizzes", ask{"title": "c", "settings_from": source, "settings": mine}, 201, `"questions":0`)
	has(made, `{"time_limit":60}`)
	phone(made, 60)
	b.send("DELETE", fmt.Sprint("/api/quizzes/", source), nil, 200, "ok")
	made = b.send("POST", "/api/quizzes", ask{"title": "d", "settings_from": source, "settings": mine}, 201, `"questions":0`)
	has(made, `{"time_limit":90}`)
	phone(made, 90)
	b.send("POST", "/api/quizzes", ask{"title": "e", "from": source, "settings": mine}, 404, "quiz_not_found")
	b.send("POST", "/api/quizzes", ask{"title": "e", "settings": ask{"x": strings.Repeat("x", maxSettingsBody)}}, 413, "quiz_too_large")
	// Settings can be larger than the other requests, up to a long warm-up question.
	long := strings.Repeat("\u0001", settings.Longest.Text) // six bytes each on the way
	warmup := ask{"type": "true_false", "text": long, "options": []string{"Benar", "Salah"}, "correct": 1, "explanation": long}
	if 6*2*len(long) < maxQuizBody {
		t.Error("the warm-up question is too short for this test")
	}
	b.send("GET", path(b.send("POST", "/api/quizzes", ask{"title": "f", "settings": ask{"warmup.question": warmup}}, 201, "id"), "settings"), nil, 200, `"explanation"`)
}

// A newer version, or an older one that is running again, may have stored settings that this one does not know.
func TestUnknownSettingsDoNotStopAQuiz(t *testing.T) {
	s := &server{quizzes: library.NewMemory(), hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json"}
	q, err := s.sample()
	if err != nil {
		t.Fatal(err)
	}
	q.Settings = settings.Values{"baru.sekali": json.RawMessage(`{"a":1}`), "time_limit": json.RawMessage("60")}
	strange, err := s.quizzes.AddQuiz(t.Context(), 1, q)
	if err != nil {
		t.Fatal(err)
	}
	q.Settings = settings.Values{"time_limit": json.RawMessage("4")}
	wrong, err := s.quizzes.AddQuiz(t.Context(), 1, q)
	if err != nil {
		t.Fatal(err)
	}
	try := func(handle hostHandler, id int64, body string, status int, part string) {
		t.Helper()
		w, r := httptest.NewRecorder(), httptest.NewRequest("POST", "/", strings.NewReader(body))
		r.SetPathValue("id", fmt.Sprint(id))
		if handle(w, r, 1); w.Code != status || !strings.Contains(w.Body.String(), part) {
			t.Errorf("%d %.400s, want %d with %s", w.Code, w.Body, status, part)
		}
	}
	try(s.settings, strange, "", 200, `"values":{"time_limit":60}`)
	try(s.quizInfo, strange, "", 200, `"time_limit":60`)
	try(s.createGame, strange, fmt.Sprintf(`{"quiz":%d}`, strange), 201, "code")
	// A value that is no longer allowed is shown and can be fixed, but never replaced silently.
	try(s.settings, wrong, "", 200, `"problems":[{"code":"out_of_range","setting":"time_limit"}]`)
	try(s.quizInfo, wrong, "", 422, "quiz_invalid")
	try(s.createGame, wrong, fmt.Sprintf(`{"quiz":%d}`, wrong), 422, "quiz_invalid")

	// What could be stored before a limit came still plays, so no page calls it broken, and other settings can be saved.
	levels := `[{"label":"` + strings.Repeat("x", 60) + `","correct":400,"wrong":0},{"label":"Yakin","correct":900,"wrong":-500}]`
	q.Settings = settings.Values{"confidence.levels": json.RawMessage(levels)}
	old, err := s.quizzes.AddQuiz(t.Context(), 1, q)
	if err != nil {
		t.Fatal(err)
	}
	revision, err := settings.Revision(q.Settings)
	if err != nil {
		t.Fatal(err)
	}
	try(s.settings, old, "", 200, `"problems":[]`)
	try(s.quizInfo, old, "", 200, `"changed":[{"label":"Tingkat keyakinan"}]`)
	try(s.saveSettings, old, fmt.Sprintf(`{"revision":%q,"values":{"confidence.levels":%s,"time_limit":50}}`, revision, levels), 200, `"problems":[]`)
	try(s.settings, old, "", 200, `"time_limit":50`)
	try(s.settings, old, "", 200, strings.Repeat("x", 60))
	try(s.createGame, old, fmt.Sprintf(`{"quiz":%d}`, old), 201, "code")
}

// The editor shows a question as a phone does, by the rules of its quiz.
func TestQuestionsHaveThePhoneRules(t *testing.T) {
	quizzes := library.NewMemory()
	s := &server{quizzes: quizzes}
	for name, c := range map[string]struct {
		settings settings.Values
		want     string
	}{
		"other rules": {settings.Values{"time_limit": json.RawMessage("75"), "points.multiplier": json.RawMessage("3"), "question_on_phone": json.RawMessage("false")},
			`{"time_limit":75,"multiplier":3,"question_on_phone":false}`},
		"no limit": {settings.Values{"time_limit": json.RawMessage("null"), "points.multiplier": json.RawMessage("0")}, `{"time_limit":null,"multiplier":0,"question_on_phone":true}`},
		// Only the default of the value that cannot be used is shown, and the other rules stay.
		"a mistake": {settings.Values{"time_limit": json.RawMessage("-1"), "points.multiplier": json.RawMessage("2")}, `{"time_limit":30,"multiplier":2,"question_on_phone":true}`},
		"elsewhere": {settings.Values{"time_limit": json.RawMessage("75"), "leaderboard.size": json.RawMessage("99")}, `{"time_limit":75,"multiplier":1,"question_on_phone":true}`},
		"unknown":   {settings.Values{"time_limit": json.RawMessage("75"), "gone": json.RawMessage("1")}, `{"time_limit":75,"multiplier":1,"question_on_phone":true}`},
	} {
		// The question has a limit of its own, which must not be mixed in.
		question := settings.Question{Type: "true_false", Text: "Benar?", Options: []string{"Benar", "Salah"}, Correct: 1, Settings: settings.Values{"time_limit": json.RawMessage("20")}}
		id, err := quizzes.AddQuiz(t.Context(), 1, game.Quiz{Title: name, Settings: c.settings, Questions: []settings.Question{question}})
		if err != nil {
			t.Fatal(err)
		}
		r, w := httptest.NewRequest("GET", "/", nil), httptest.NewRecorder()
		r.SetPathValue("id", fmt.Sprint(id))
		s.questions(w, r, 1)
		var answer struct {
			Phone     json.RawMessage
			Questions []ask
		}
		if err := json.Unmarshal(w.Body.Bytes(), &answer); err != nil || w.Code != 200 || len(answer.Questions) != 1 {
			t.Errorf("%s: %d %s", name, w.Code, w.Body)
		}
		if string(answer.Phone) != c.want {
			t.Errorf("%s: phone rules %s, want %s", name, answer.Phone, c.want)
		}
	}
}

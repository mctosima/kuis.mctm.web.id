package main

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

func TestHostKeepsPresets(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	const all = "/api/presets"
	b.send("GET", all, nil, 200, `"own":[],"own_max":20`)
	b.send("GET", all, nil, 200, `"builtin":[{"key":"classroom","label":"Kelas",`)
	b.send("GET", all, nil, 200, `"values":{}}`)

	exam := b.send("POST", all, ask{"name": "  Ujian  harian ", "values": ask{"time_limit": 60, "podium.enabled": true}}, 201, `"name":"Ujian harian","values":{"time_limit":60},"for_new":false`)
	one := fmt.Sprint(all, "/", exam)
	if again := b.send("POST", all, ask{"name": "ujian harian", "values": ask{"time_limit": 60}}, 201, `"name":"Ujian harian"`); again != exam {
		t.Errorf("saved again as %d, want %d", again, exam)
	}
	b.send("POST", all, ask{"name": "Ujian harian", "values": ask{"time_limit": 61}}, 409, `"error":"preset_name_taken"`)
	other := fmt.Sprint(all, "/", b.send("POST", all, ask{"name": "Lain", "values": ask{}, "for_new": true}, 201, `"values":{},"for_new":true`))
	b.send("PATCH", other, ask{"name": "UJIAN HARIAN"}, 409, "preset_name_taken")
	b.send("PATCH", other, ask{"name": "Bebas"}, 200, `"name":"Bebas","values":{},"for_new":true`)
	b.send("PATCH", one, ask{"for_new": true}, 200, `"name":"Ujian harian","values":{"time_limit":60},"for_new":true`)
	b.send("GET", all, nil, 200, `"name":"Bebas","values":{},"for_new":false`)

	// Nothing is stored when one value cannot be used.
	refused := `{"error":"preset_invalid","problems":[{"code":"out_of_range","setting":"time_limit"}]}`
	bad := ask{"time_limit": 4, "podium.enabled": false}
	b.send("PUT", one, ask{"values": bad}, 422, refused)
	b.send("POST", all, ask{"name": "Rusak", "values": bad}, 422, refused)
	b.send("POST", all, ask{"name": "Rusak", "values": ask{"baru": 1}}, 422, "setting_unknown")
	b.send("PUT", one, ask{"values": ask{"time_limit": 90}}, 200, `"values":{"time_limit":90},"for_new":true`)

	for _, name := range []string{"", " ", strings.Repeat("x", library.MaxPresetName+1)} {
		b.send("POST", all, ask{"name": name, "values": ask{}}, 400, "preset_name_invalid")
		b.send("PATCH", one, ask{"name": name}, 400, "preset_name_invalid")
	}
	b.send("POST", all, ask{"name": "Tanpa isi"}, 400, "bad_request")
	b.send("PUT", one, ask{}, 400, "bad_request")
	b.send("POST", all, ask{"name": "x", "values": ask{"discussion.prompt": strings.Repeat("x", maxSettingsBody)}}, 413, "quiz_too_large")
	for _, missing := range []string{all + "/999", all + "/abc"} {
		b.send("PUT", missing, ask{"values": ask{}}, 404, "preset_not_found")
		b.send("PATCH", missing, ask{"name": "x"}, 404, "preset_not_found")
		b.send("DELETE", missing, nil, 404, "preset_not_found")
	}

	for n := range library.MaxPresets - 2 {
		b.send("POST", all, ask{"name": fmt.Sprint("Nomor ", n), "values": ask{}}, 201, "id")
	}
	b.send("POST", all, ask{"name": "Satu lagi", "values": ask{}}, 409, "preset_limit")
	b.send("DELETE", other, nil, 200, "ok")
	b.send("DELETE", other, nil, 404, "preset_not_found")
	b.send("POST", all, ask{"name": "Satu lagi", "values": ask{}}, 201, "id")
}

func TestPresetsNeedTheirHost(t *testing.T) {
	srv, google := loginServer(t)
	player, nobody := newTeacher(t, srv), newTeacher(t, srv)
	player.logIn(google, "someone@example.com")
	for _, c := range []struct{ method, path string }{
		{"GET", "/api/presets"}, {"POST", "/api/presets"}, {"PUT", "/api/presets/1"}, {"PATCH", "/api/presets/1"}, {"DELETE", "/api/presets/1"},
	} {
		player.send(c.method, c.path, ask{"name": "x"}, 403, "not_host")
		nobody.send(c.method, c.path, ask{"name": "x"}, 401, "login_required")
	}

	s := &server{quizzes: library.NewMemory()}
	mine, err := s.quizzes.AddPreset(t.Context(), 1, library.Preset{Name: "Rahasia", Values: settings.Values{"time_limit": json.RawMessage("60")}, ForNew: true})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		handle hostHandler
		body   string
	}{{s.replacePreset, `{"values":{}}`}, {s.editPreset, `{"name":"Dicuri"}`}, {s.editPreset, `{"for_new":false}`}, {s.deletePreset, ""}} {
		w, r := httptest.NewRecorder(), httptest.NewRequest("POST", "/", strings.NewReader(c.body))
		r.SetPathValue("id", fmt.Sprint(mine.ID))
		if c.handle(w, r, 2); w.Code != 404 {
			t.Errorf("host 2 sends %s to the preset of host 1: %d %s", c.body, w.Code, w.Body)
		}
	}
	w := httptest.NewRecorder()
	if s.presets(w, httptest.NewRequest("GET", "/", nil), 2); !strings.Contains(w.Body.String(), `"own":[]`) {
		t.Errorf("host 2 lists the preset of host 1: %s", w.Body)
	}
	w = httptest.NewRecorder()
	if s.addQuiz(w, httptest.NewRequest("POST", "/", strings.NewReader(`{"title":"Milik 2"}`)), 2); w.Code != 201 {
		t.Fatal(w.Body)
	}
	if q := onlyQuiz(t, s, 2); len(q.Settings) != 0 {
		t.Errorf("a new quiz of host 2 starts with the preset of host 1: %s", q.Settings)
	}
}

// The settings page of one teacher can still be open when the next one logs in on the same laptop.
func TestPresetsRefuseThePageOfAnotherHost(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	quiz := b.send("POST", "/api/quizzes", ask{"title": "Milikku"}, 201, "id")
	var page struct{ Host int64 }
	res, err := b.c.Get(fmt.Sprintf("%s/api/quizzes/%d/settings", srv.URL, quiz))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if err := json.NewDecoder(res.Body).Decode(&page); err != nil || page.Host == 0 {
		t.Fatal(page, err)
	}
	mine, other := fmt.Sprint("?host=", page.Host), fmt.Sprint("?host=", page.Host+1)
	id := b.send("POST", "/api/presets"+mine, ask{"name": "Milikku", "values": ask{}}, 201, "id")
	one := fmt.Sprint("/api/presets/", id)
	for _, c := range []struct{ method, path string }{{"GET", "/api/presets"}, {"POST", "/api/presets"}, {"PUT", one}, {"PATCH", one}, {"DELETE", one}} {
		b.send(c.method, c.path+other, ask{"name": "Titipan", "values": ask{}}, 403, `"error":"other_account"`)
	}
	b.send("GET", "/api/presets"+mine, nil, 200, fmt.Sprintf(`"own":[{"id":%d,"name":"Milikku","values":{},"for_new":false}]`, id))
	b.send("DELETE", one+mine, nil, 200, "ok")
}

func onlyQuiz(t *testing.T, s *server, host int64) game.Quiz {
	t.Helper()
	list, err := s.quizzes.Quizzes(t.Context(), host)
	if err != nil || len(list) != 1 {
		t.Fatal(list, err)
	}
	q, err := s.quizzes.Quiz(t.Context(), host, list[0].ID)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func TestNewQuizStartsWithTheMarkedPreset(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	has := func(id int64, want string) {
		t.Helper()
		b.send("GET", fmt.Sprintf("/api/quizzes/%d/settings", id), nil, 200, `"values":`+want)
	}
	add := func(more ask) int64 {
		t.Helper()
		body := ask{"title": "Baru"}
		for key, value := range more {
			body[key] = value
		}
		return b.send("POST", "/api/quizzes", body, 201, "id")
	}
	before := add(nil)
	preset := b.send("POST", "/api/presets", ask{"name": "Awal", "for_new": true, "values": ask{"time_limit": 60, "discussion.prompt": "Ayo"}}, 201, "id")
	quiz := add(nil)
	has(quiz, `{"discussion.prompt":"Ayo","time_limit":60}`)
	has(before, `{}`)

	// A copy keeps its own settings, also when it has none.
	has(add(ask{"from": 0}), `{}`)
	has(add(ask{"from": before}), `{}`)
	has(add(ask{"settings_from": before}), `{}`)
	has(add(ask{"settings_from": 999}), `{}`)
	has(add(ask{"settings": ask{}}), `{}`)

	// What happens to the preset later does not reach the quiz.
	path := fmt.Sprint("/api/presets/", preset)
	b.send("PUT", path, ask{"values": ask{"time_limit": 90}}, 200, "id")
	has(quiz, `{"discussion.prompt":"Ayo","time_limit":60}`)
	has(add(nil), `{"time_limit":90}`)
	b.send("PATCH", path, ask{"for_new": false}, 200, `"for_new":false`)
	has(add(nil), `{}`)
	b.send("PATCH", path, ask{"for_new": true}, 200, `"for_new":true`)
	b.send("DELETE", path, nil, 200, "ok")
	has(add(nil), `{}`)
	has(quiz, `{"discussion.prompt":"Ayo","time_limit":60}`)
}

// Values from a newer or an older version must not break the list, or keep a host from making a quiz.
func TestPresetWithABadStoredValue(t *testing.T) {
	s := &server{quizzes: library.NewMemory()}
	_, err := s.quizzes.AddPreset(t.Context(), 1, library.Preset{Name: "Versi lain", ForNew: true, Values: settings.Values{
		"time_limit": json.RawMessage("4"), "leaderboard.show": json.RawMessage(`"sometimes"`), "baru.sekali": json.RawMessage("1"), "podium.enabled": json.RawMessage("false"),
	}})
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	if s.presets(w, httptest.NewRequest("GET", "/", nil), 1); w.Code != 200 || !strings.Contains(w.Body.String(), `"name":"Versi lain","values":{"podium.enabled":false},"for_new":true`) {
		t.Errorf("%d %s", w.Code, w.Body)
	}
	w = httptest.NewRecorder()
	if s.addQuiz(w, httptest.NewRequest("POST", "/", strings.NewReader(`{"title":"Baru"}`)), 1); w.Code != 201 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if got, _ := json.Marshal(onlyQuiz(t, s, 1).Settings); string(got) != `{"podium.enabled":false}` {
		t.Errorf("the new quiz has %s", got)
	}
}

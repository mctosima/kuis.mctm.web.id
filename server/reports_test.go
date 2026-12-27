package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

// fakeReports has one finished game of one host. The filter of the real one is tested in internal/store.
type fakeReports struct {
	host, id int64
	count    int
	broken   bool
	saving   bool
	asked    []string
}

func (f *fakeReports) FinishedGames(_ context.Context, host, before int64, limit int) (list []library.FinishedGame, err error) {
	f.asked = append(f.asked, fmt.Sprint(host, before, limit))
	if host == f.host {
		for i := range min(f.count, limit) {
			list = append(list, library.FinishedGame{ID: int64(1000 - i), Title: "Uji", Players: 3})
		}
	}
	return list, nil
}

func (f *fakeReports) FinishedGame(_ context.Context, host, id int64) (game.SavedGame, error) {
	if host != f.host || id != f.id {
		return game.SavedGame{}, library.ErrNoReport
	}
	if f.saving {
		return game.SavedGame{}, library.ErrReportSaving
	}
	q := settings.Question{Type: "true_false", Text: "Uji", Options: []string{"Benar", "Salah"}, Correct: 1}
	g := game.SavedGame{
		ID: id, Title: "Uji", Settings: settings.Values{"join.student_id": json.RawMessage(`"required"`)},
		Items:    []game.ItemRecord{{Question: q, Order: []int{0, 1}}},
		Progress: game.ProgressRecord{Phase: "finished", Finished: true, Items: []game.ItemProgress{{Revealed: true, Rounds: []game.RoundProgress{{}}}}},
		Players:  []game.PlayerRecord{{ID: "a", Name: "Ani", StudentID: "00RAHASIA"}},
		Answers:  []game.AnswerRecord{{PlayerID: "a"}},
	}
	if f.broken {
		g.Answers[0].Option = 9
	}
	return g, nil
}

func getReport(s *server, handle hostHandler, host int64, id, query string) (int, string) {
	w, r := httptest.NewRecorder(), httptest.NewRequest("GET", "/"+query, nil)
	r.SetPathValue("id", id)
	handle(w, r, host)
	return w.Code, w.Body.String()
}

func TestReportsNeedTheirHost(t *testing.T) {
	out := catchLog(t)
	srv, google := loginServer(t)
	player, nobody := newTeacher(t, srv), newTeacher(t, srv)
	player.logIn(google, "someone@example.com")
	for _, path := range []string{"/api/reports", "/api/reports/12"} {
		player.want("GET", path, 403, "not_host")
		nobody.want("GET", path, 401, "login_required")
	}

	s := &server{reports: &fakeReports{host: 1, id: 12, count: 1}}
	if code, body := getReport(s, s.report, 1, "12", ""); code != 200 || !strings.Contains(body, `"student_id":"00RAHASIA","correct":1,"blank":0,"points":400,"marks":["+"]`) {
		t.Errorf("own report: %d %s", code, body)
	}
	const missing = `{"error":"report_not_found"}`
	for _, c := range []struct {
		host int64
		id   string
	}{{2, "12"}, {1, "13"}, {1, "x"}, {0, "12"}} {
		if code, body := getReport(s, s.report, c.host, c.id, ""); code != 404 || strings.TrimSpace(body) != missing {
			t.Errorf("host %d, report %s: %d %s", c.host, c.id, code, body)
		}
	}
	if _, body := getReport(s, s.listReports, 2, "", ""); !strings.Contains(body, `"reports":[]`) {
		t.Errorf("host 2 lists %s", body)
	}
	s.reports = &fakeReports{host: 1, id: 12, saving: true}
	if code, body := getReport(s, s.report, 1, "12", ""); code != 409 || strings.TrimSpace(body) != `{"error":"report_saving"}` {
		t.Errorf("still saving: %d %s", code, body)
	}
	if code, body := getReport(s, s.report, 2, "12", ""); code != 404 || strings.TrimSpace(body) != missing {
		t.Errorf("still saving, for another host: %d %s", code, body)
	}
	s.reports = &fakeReports{host: 1, id: 12, broken: true}
	if code, body := getReport(s, s.report, 1, "12", ""); code != 422 || !strings.Contains(body, "report_broken") {
		t.Errorf("damaged game: %d %s", code, body)
	}
	if strings.Contains(out.String(), "RAHASIA") || strings.Contains(out.String(), "Ani") {
		t.Error("the log has what a player typed")
	}
}

func TestReportsComeInPages(t *testing.T) {
	f := &fakeReports{host: 1, count: library.ReportsPerPage}
	s := &server{reports: f}
	for query, want := range map[string]string{"": `"more":false`, "?before=9": `"more":false`, "?before=x": "bad_request", "?before=-1": "bad_request"} {
		if _, body := getReport(s, s.listReports, 1, "", query); !strings.Contains(body, want) {
			t.Errorf("%q: %s", query, body)
		}
	}
	f.count++
	if _, body := getReport(s, s.listReports, 1, "", ""); !strings.Contains(body, `"more":true`) || strings.Count(body, `"id"`) != library.ReportsPerPage {
		t.Errorf("more than a page: %s", body)
	}
	if got := f.asked[len(f.asked)-1]; got != fmt.Sprint(1, 0, library.ReportsPerPage+1) {
		t.Errorf("asked for %s", got)
	}
}

// Without a database the page can say why there is nothing, and only this computer gets that far.
func TestReportsWithoutADatabase(t *testing.T) {
	srv := testServer(t)
	for path, want := range map[string]string{"/api/reports": `{"database":false,"more":false,"reports":[]}`, "/api/reports/1": `{"error":"report_not_found"}`} {
		res, err := http.Get(srv.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		var body strings.Builder
		_ = res.Write(&body)
		if !strings.Contains(body.String(), want) {
			t.Errorf("%s: %s", path, body.String())
		}
	}
}

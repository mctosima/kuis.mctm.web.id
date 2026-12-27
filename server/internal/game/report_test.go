package game

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	"kuis/internal/settings"
)

func reportOf(t *testing.T, tb *table, rec *fakeRecorder, change func(*SavedGame)) Report {
	t.Helper()
	list, err := rec.LoadGames(t.Context(), tb.clock)
	if err != nil || !list[0].Progress.Finished {
		t.Fatalf("not a finished game: %v", err)
	}
	if change != nil {
		change(&list[0])
	}
	r, err := NewReport(list[0], "https://gambar/")
	if err != nil {
		t.Fatal(err)
	}
	return r
}

// joinWith joins with an ID number.
func (tb *table) joinWith(name, number string) {
	tb.t.Helper()
	c := &fakeConn{}
	s, err := tb.hub.Join(Message{Code: tb.code, Name: name, StudentID: &number}, c)
	if err != nil {
		tb.t.Fatal(err)
	}
	tb.conns[name], tb.ses[name] = c, s
}

type line struct {
	name, id               string
	correct, blank, points int
	marks                  string
}

func lines(r Report) (list []line) {
	for _, p := range r.Players {
		list = append(list, line{p.Name, p.StudentID, p.Correct, p.Blank, p.Points, strings.Join(p.Marks, " ")})
	}
	return list
}

func same(t *testing.T, what string, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%s:\n got %+v\nwant %+v", what, got, want)
	}
}

// Three rounds of answers, a player who joins late, one who never answers, and two with the same ID number.
func TestReport(t *testing.T) {
	tb, rec := playRecorded(t, `{"join.student_id":"optional","join.student_id_label":"NIM"}`)
	tb.joinWith("Ani", "007")
	tb.joinWith("Budi", "007")
	tb.joinWith("Cici", "")
	tb.press("start")
	tb.pick("Ani", 2, 2) // the warm-up, correct, and it counts nowhere
	tb.press("close", "reveal", "next")
	tb.pick("Ani", 1, 2)  // +1000
	tb.pick("Budi", 0, 1) // -200
	tb.press("close", "discuss", "revote")
	tb.pick("Budi", 1, 0) // +400; Ani does not answer again
	tb.press("close", "reveal", "next")
	tb.joinWith("Dodi", "X-1")
	tb.pick("Dodi", 1, 2)
	tb.pick("Ani", 0, 0)
	tb.press("close", "reveal", "next")
	tb.phase(finished)
	if tb.host.last.Host.Report != 7 {
		t.Errorf("the final screen leads to report %d", tb.host.last.Host.Report)
	}

	r := reportOf(t, tb, rec, nil)
	same(t, "players", lines(r), []line{
		{"Ani", "007", 0, 0, 500, "+- x"}, {"Budi", "007", 1, 1, 100, "x+ -"}, {"Cici", "", 0, 2, 0, "-- -"}, {"Dodi", "X-1", 1, 1, 1000, "-- +"},
	})
	same(t, "questions", r.Questions, []QuestionReport{
		{Number: 1, Text: "Satu", Image: "https://gambar/" + picture, Options: []string{"a1", "b1", "c1", "d1"}, Correct: 1, Multiplier: 1, Rounds: []RoundReport{
			{Counts: []int{1, 1, 0, 0}, Answered: 2, Percent: 50}, {Counts: []int{0, 1, 0, 0}, Answered: 1, Percent: 100}}},
		{Number: 2, Text: "Dua", Image: "https://gambar/" + picture, Options: []string{"a2", "b2", "c2"}, Correct: 1, Multiplier: 1, Rounds: []RoundReport{
			{Counts: []int{1, 1, 0}, Answered: 2, Percent: 50}}},
	})
	if r.IDLabel != "NIM" || r.GradeRound != "last" || !r.Warmup || r.Total != 2 || len(r.Changed) != 2 {
		t.Errorf("%+v", r)
	}
	// The points are those of the final screen.
	for _, p := range r.Players {
		tb.total(p.Name, p.Points)
	}

	// The same game with the other rounds. The points stay.
	for round, want := range map[string][]int{"first": {1, 0, 0, 1}, "last": {0, 1, 0, 1}, "best": {1, 1, 0, 1}, "": {0, 1, 0, 1}} {
		other := reportOf(t, tb, rec, func(s *SavedGame) {
			if s.Settings["report.grade_round"] = json.RawMessage(`"` + round + `"`); round == "" {
				delete(s.Settings, "report.grade_round") // a game from before this setting
			}
		})
		for i, p := range other.Players {
			if p.Correct != want[i] || p.Points != r.Players[i].Points {
				t.Errorf("%q: %s has %d correct, want %d, and %d points", round, p.Name, p.Correct, want[i], p.Points)
			}
		}
	}
}

// The round that counts is a setting of the quiz, and is stored with the game.
func TestReportUsesTheRoundOfTheQuiz(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`,"report.grade_round":"first"}`, "Ani")
	tb.press("start")
	tb.pick("Ani", 1, 0)
	tb.wait(0)
	tb.press("discuss", "revote")
	tb.pick("Ani", 0, 0)
	tb.wait(0)
	tb.press("reveal", "end")
	if r := reportOf(t, tb, rec, nil); r.GradeRound != "first" || r.Players[0].Correct != 1 || r.Players[0].Marks[0] != "+x" {
		t.Errorf("%+v", r)
	}
}

func TestReportLeavesOutWhatWasNotShown(t *testing.T) {
	tb, rec := playRecorded(t, `{}`, "Ani")
	tb.press("start")
	tb.pick("Ani", 2, 2)
	tb.press("close", "reveal", "next")
	tb.pick("Ani", 1, 2)
	tb.press("close", "end") // closed, but the result was never shown
	r := reportOf(t, tb, rec, nil)
	if len(r.Questions) != 0 || r.Total != 2 || !r.Warmup {
		t.Errorf("%+v", r)
	}
	same(t, "players", lines(r), []line{{"Ani", "", 0, 0, 0, ""}})
	if raw, _ := json.Marshal(r); strings.Contains(string(raw), "b1") || !strings.Contains(string(raw), `"questions":[]`) {
		t.Errorf("sent %s", raw)
	}
}

// Without confidence, with a bonus, a multiplier, a floor, and an answer that is never shown to the class.
func TestReportWithOtherRules(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`,"confidence.enabled":false,"points.wrong":-300,"points.multiplier":2,"score.floor_at_zero":true,"reveal.correct_answer":"never"}`, "Ani", "Budi")
	tb.press("start")
	tb.pick("Ani", 1, -1)
	tb.pick("Budi", 0, -1)
	tb.wait(0)
	tb.press("reveal", "end")
	r := reportOf(t, tb, rec, nil)
	same(t, "players", lines(r), []line{{"Ani", "", 1, 0, 2000, "+"}, {"Budi", "", 0, 0, 0, "x"}})
	if r.Questions[0].Multiplier != 2 || r.Questions[0].Correct != 1 || !r.Questions[0].Secret || r.IDLabel != "" {
		t.Errorf("%+v", r)
	}
}

// The setting is per question, and only "never" keeps the answer from the class for good.
func TestReportSaysWhichAnswersTheClassNeverSaw(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`,"reveal.correct_answer":"never"}`, "Ani")
	tb.press("start", "close", "reveal", "next", "close", "reveal", "end")
	for own, want := range map[string]bool{"": true, "never": true, "at_end": false, "after_each": false} {
		r := reportOf(t, tb, rec, func(s *SavedGame) {
			s.Items = slices.Clone(s.Items)
			if own != "" {
				s.Items[1].Question.Settings = settings.Values{"reveal.correct_answer": json.RawMessage(`"` + own + `"`)}
			}
		})
		if len(r.Questions) != 2 || !r.Questions[0].Secret || r.Questions[1].Secret != want {
			t.Errorf("%q: %+v", own, r.Questions)
		}
	}
}

func TestReportNeverSendsAnIDNumberThatWasNotAskedFor(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`}`, "Ani")
	tb.press("start", "end")
	rec.players[0].StudentID = "RAHASIA"
	if raw, _ := json.Marshal(reportOf(t, tb, rec, nil)); strings.Contains(string(raw), "RAHASIA") || strings.Contains(string(raw), "id_label") {
		t.Errorf("sent %s", raw)
	}
}

// The letters of a report are those that the class saw.
func TestReportKeepsTheOrderOfTheProjector(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`,"shuffle_options":"same_for_all"}`, "Ani")
	tb.press("start")
	options := tb.host.last.Question.Options
	tb.pick("Ani", 0, 0)
	tb.wait(0)
	tb.press("reveal")
	correct := *tb.host.last.Reveal.Correct
	tb.press("end")
	r := reportOf(t, tb, rec, nil)
	if q := r.Questions[0]; !reflect.DeepEqual(q.Options, options) || q.Correct != correct || q.Rounds[0].Counts[0] != 1 || !r.Letters {
		t.Errorf("%+v, want %v with %d", q, options, correct)
	}
	tb, rec = playRecorded(t, `{`+noWarmup+`,"shuffle_options":"per_player"}`, "Ani")
	tb.press("start", "end")
	if reportOf(t, tb, rec, nil).Letters {
		t.Error("letters, although every phone had its own")
	}
}

func TestReportSkipsSettingsOfANewerVersion(t *testing.T) {
	tb, rec := playRecorded(t, `{}`, "Ani")
	tb.press("start", "end")
	reportOf(t, tb, rec, func(s *SavedGame) {
		s.Settings["nanti.ada"] = json.RawMessage(`1`)
		s.Items[1].Question.Settings = settings.Values{"nanti.ada": json.RawMessage(`1`)}
	})
}

func TestFinalScreenWithoutADatabaseHasNoReport(t *testing.T) {
	tb := play(t, `{}`, "Ani")
	tb.press("start", "end")
	if raw := tb.host.all[len(tb.host.all)-1]; strings.Contains(raw, `"report"`) {
		t.Errorf("sent %s", raw)
	}
}

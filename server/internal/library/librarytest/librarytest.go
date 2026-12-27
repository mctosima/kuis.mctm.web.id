// Package librarytest checks that every Library behaves the same.
package librarytest

import (
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strconv"
	"sync"
	"testing"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

// Run needs two hosts without quizzes or presets, the key of an image that is stored, and one of an image that is not
// stored completely. It leaves no quizzes or presets behind.
func Run(t *testing.T, lib library.Library, host, other int64, image, halfway string) {
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	titles := func(host int64) (list []string) {
		t.Helper()
		entries, err := lib.Quizzes(ctx, host)
		must(err)
		if entries == nil {
			t.Error("an empty list must not become null in JSON")
		}
		for _, e := range entries {
			list = append(list, e.Title)
		}
		return list
	}
	full := game.Quiz{Title: "Dua soal", Source: "ignored.json", Settings: settings.Values{"time_limit": json.RawMessage("null")}, Questions: []settings.Question{
		{Type: "multiple_choice", Text: "Satu\n\"é\"", Options: []string{"a", "b", "c"}, Correct: 3, Explanation: "Karena.", Settings: settings.Values{"time_limit": json.RawMessage("40")}},
		{Type: "true_false", Text: "Dua", Options: []string{"Benar", "Salah"}, Correct: 1},
	}}

	if got := titles(host); got != nil {
		t.Fatalf("starts with %q", got)
	}
	empty, err := lib.AddQuiz(ctx, host, game.Quiz{Title: "Kosong"})
	must(err)
	id, err := lib.AddQuiz(ctx, host, full)
	must(err)
	entries, err := lib.Quizzes(ctx, host)
	must(err)
	if want := []library.Entry{{ID: id, Title: "Dua soal", Questions: 2}, {ID: empty, Title: "Kosong"}}; !reflect.DeepEqual(entries, want) {
		t.Errorf("list %+v, want %+v", entries, want)
	}

	got, err := lib.Quiz(ctx, host, id)
	must(err)
	if got.ID != id || got.Source != "" || got.Title != full.Title || string(got.Settings["time_limit"]) != "null" || len(got.Questions) != 2 {
		t.Fatalf("read back %+v", got)
	}
	for i, q := range got.Questions {
		want := full.Questions[i]
		if string(q.Settings["time_limit"]) != string(want.Settings["time_limit"]) {
			t.Errorf("question %d: settings %s", i+1, q.Settings)
		}
		q.Settings, want.Settings = nil, nil
		if !reflect.DeepEqual(q, want) {
			t.Errorf("question %d: %+v, want %+v", i+1, q, want)
		}
	}
	if q, err := lib.Quiz(ctx, host, empty); err != nil || len(q.Questions) != 0 {
		t.Errorf("empty quiz: %+v, %v", q, err)
	}

	saveQuestions(t, lib, host, id)
	saveImages(t, lib, host, image, halfway)
	saveSettings(t, lib, host, id)

	// Another host cannot see, change, or delete it.
	_, readErr := lib.Quiz(ctx, other, id)
	saveAs := func(host, id int64) error {
		current, err := library.Revision(got.Questions)
		must(err)
		_, err = lib.SaveQuestions(ctx, host, id, current, nil)
		return err
	}
	saveSettingsAs := func(host, id int64) error {
		current, err := settings.Revision(got.Settings)
		must(err)
		_, err = lib.SaveSettings(ctx, host, id, current, nil)
		return err
	}
	for what, err := range map[string]error{
		"save settings": saveSettingsAs(other, id), "save settings of unknown": saveSettingsAs(host, 1<<60), "save settings of the sample": saveSettingsAs(host, 0),
		"read": readErr, "rename": lib.RenameQuiz(ctx, other, id, "Dicuri"), "delete": lib.DeleteQuiz(ctx, other, id),
		"rename unknown": lib.RenameQuiz(ctx, host, 1<<60, "x"), "delete unknown": lib.DeleteQuiz(ctx, host, 1<<60),
		"save": saveAs(other, id), "save unknown": saveAs(host, 1<<60), "save the sample": saveAs(host, 0),
	} {
		if !errors.Is(err, library.ErrNotFound) {
			t.Errorf("%s: %v, want ErrNotFound", what, err)
		}
	}
	if got := titles(other); got != nil {
		t.Errorf("another host sees %q", got)
	}

	if q, err := lib.Quiz(ctx, host, id); err != nil || len(q.Questions) != 2 {
		t.Errorf("another host changed the quiz: %+v, %v", q, err)
	}

	must(lib.RenameQuiz(ctx, host, empty, "Baru"))
	if got := titles(host); !reflect.DeepEqual(got, []string{"Dua soal", "Baru"}) {
		t.Errorf("after renaming: %q", got)
	}
	must(lib.DeleteQuiz(ctx, host, id))
	if _, err := lib.Quiz(ctx, host, id); !errors.Is(err, library.ErrNotFound) {
		t.Errorf("read a deleted quiz: %v", err)
	}
	if err := saveAs(host, id); !errors.Is(err, library.ErrNotFound) {
		t.Errorf("save a deleted quiz: %v", err)
	}

	for range library.MaxQuizzes - 1 {
		_, err := lib.AddQuiz(ctx, host, game.Quiz{Title: "x"})
		must(err)
	}
	if _, err := lib.AddQuiz(ctx, host, full); !errors.Is(err, library.ErrFull) {
		t.Errorf("one too many: %v, want ErrFull", err)
	}
	entries, err = lib.Quizzes(ctx, host)
	must(err)
	if len(entries) != library.MaxQuizzes {
		t.Errorf("%d quizzes, want %d", len(entries), library.MaxQuizzes)
	}
	otherID, err := lib.AddQuiz(ctx, other, full) // the limit is per host
	must(err)
	must(lib.DeleteQuiz(ctx, other, otherID))
	for _, e := range entries {
		must(lib.DeleteQuiz(ctx, host, e.ID))
	}
	presets(t, lib, host, other)
}

// saveQuestions needs a quiz with two questions, and leaves it as it was.
func saveQuestions(t *testing.T, lib library.Library, host, id int64) {
	ctx := t.Context()
	read := func() (game.Quiz, string) {
		t.Helper()
		q, err := lib.Quiz(ctx, host, id)
		if err != nil {
			t.Fatal(err)
		}
		revision, err := library.Revision(q.Questions)
		if err != nil {
			t.Fatal(err)
		}
		return q, revision
	}
	save := func(from string, questions []settings.Question) string {
		t.Helper()
		revision, err := lib.SaveQuestions(ctx, host, id, from, questions)
		if err != nil {
			t.Fatal(err)
		}
		if _, now := read(); now != revision {
			t.Errorf("save returned revision %s, but reading gives %s", revision, now)
		}
		return revision
	}
	before, first := read()

	// Turned around, with a draft in between. What is not edited stays the same.
	draft := settings.Question{Type: "multiple_choice", Text: "\tif x {\r\n\t}  ", Options: []string{"", "🤠"}}
	edited := []settings.Question{before.Questions[1], draft, before.Questions[0]}
	second := save(first, edited)
	if list, err := lib.Quizzes(ctx, host); err != nil || list[0].ID != id || list[0].Questions != 3 || list[0].Unfinished != 1 {
		t.Errorf("list with a draft: %+v, %v", list, err) // the draft has two issues, but is one question
	}
	after, _ := read()
	if after.Title != before.Title || !reflect.DeepEqual(after.Settings, before.Settings) || len(after.Questions) != 3 {
		t.Fatalf("after saving: %+v", after)
	}
	for i, want := range edited {
		got, _ := json.Marshal(after.Questions[i])
		if want, _ := json.Marshal(want); string(got) != string(want) {
			t.Errorf("question %d: %s, want %s", i+1, got, want)
		}
	}

	// A window that still shows the old questions cannot replace the new ones.
	for _, stale := range []string{first, "", "made up"} {
		if _, err := lib.SaveQuestions(ctx, host, id, stale, edited[:1]); !errors.Is(err, library.ErrChanged) {
			t.Errorf("save from revision %q: %v, want ErrChanged", stale, err)
		}
	}
	if _, now := read(); now != second {
		t.Error("a refused save changed the questions")
	}
	// But the same save again is fine: the answer to the first one may have been lost.
	if again := save(first, edited); again != second {
		t.Errorf("the same questions got another revision: %s, want %s", again, second)
	}
	// The title is separate.
	if err := lib.RenameQuiz(ctx, host, id, "Sementara"); err != nil {
		t.Fatal(err)
	}
	none := save(second, nil)
	if err := lib.RenameQuiz(ctx, host, id, before.Title); err != nil {
		t.Fatal(err)
	}
	if q, _ := read(); len(q.Questions) != 0 {
		t.Errorf("%d questions left", len(q.Questions))
	}

	// Of several windows that save at the same moment, one wins and the others are told.
	var wg sync.WaitGroup
	won := make(chan int, 6)
	for n := range cap(won) {
		wg.Go(func() {
			_, err := lib.SaveQuestions(ctx, host, id, none, slices.Repeat(before.Questions[:1], n+1))
			if err == nil {
				won <- n + 1
			} else if !errors.Is(err, library.ErrChanged) {
				t.Errorf("saving at the same moment: %v", err)
			}
		})
	}
	wg.Wait()
	close(won)
	q, now := read()
	if len(won) != 1 {
		t.Fatalf("%d windows saved, want 1", len(won))
	}
	if n := <-won; len(q.Questions) != n {
		t.Errorf("%d questions stored, want the %d of the winner", len(q.Questions), n)
	}
	if save(now, before.Questions) != first {
		t.Error("the old questions got a new revision")
	}
}

// saveImages leaves nothing behind.
func saveImages(t *testing.T, lib library.Library, host int64, image, halfway string) {
	ctx := t.Context()
	id, err := lib.AddQuiz(ctx, host, game.Quiz{Title: "Bergambar"})
	if err != nil {
		t.Fatal(err)
	}
	plain := settings.Question{Type: "true_false", Text: "Tanpa gambar", Options: []string{"Benar", "Salah"}, Correct: 1}
	with := func(key string) settings.Question {
		q := plain
		q.Text, q.Image = "Dengan gambar", key
		return q
	}
	empty, err := library.Revision(nil)
	if err != nil {
		t.Fatal(err)
	}
	// Nothing is stored when one image cannot be used.
	questions := []settings.Question{with(image), with(halfway), plain, with("unknown.png")}
	_, err = lib.SaveQuestions(ctx, host, id, empty, questions)
	var missing library.MissingImages
	if !errors.As(err, &missing) {
		t.Fatalf("images that are not stored: %v", err)
	}
	if got := fmt.Sprint(missing.Issues(questions)); got != fmt.Sprint(library.MissingImages{halfway, "unknown.png"}.Issues(questions)) || len(missing) != 2 {
		t.Errorf("missing %q: %s", missing, got)
	}
	if q, err := lib.Quiz(ctx, host, id); err != nil || len(q.Questions) != 0 {
		t.Errorf("a refused save stored %+v, %v", q.Questions, err)
	}
	// Two questions can have the same one, and a copy of the quiz has them too.
	questions = []settings.Question{with(image), plain, with(image)}
	revision, err := lib.SaveQuestions(ctx, host, id, empty, questions)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := lib.SaveQuestions(ctx, host, id, "old", []settings.Question{with("unknown.png")}); !errors.Is(err, library.ErrChanged) {
		t.Errorf("an old window with a missing image: %v, want ErrChanged", err)
	}
	q, err := lib.Quiz(ctx, host, id)
	if err != nil {
		t.Fatal(err)
	}
	copied, err := lib.AddQuiz(ctx, host, q)
	if err != nil {
		t.Fatal(err)
	}
	for _, one := range []int64{id, copied} {
		q, err := lib.Quiz(ctx, host, one)
		if err != nil || len(q.Questions) != 3 || q.Questions[0].Image != image || q.Questions[1].Image != "" || q.Questions[2].Image != image {
			t.Errorf("quiz %d has %+v, %v", one, q.Questions, err)
		}
	}
	if _, err := lib.SaveQuestions(ctx, host, id, revision, []settings.Question{plain}); err != nil {
		t.Error(err)
	}
	if q, err := lib.Quiz(ctx, host, id); err != nil || q.Questions[0].Image != "" {
		t.Errorf("the image was not taken away: %+v, %v", q.Questions, err)
	}
	for _, one := range []int64{id, copied} {
		if err := lib.DeleteQuiz(ctx, host, one); err != nil {
			t.Error(err)
		}
	}
}

// saveSettings needs a quiz with settings, and leaves it as it was.
func saveSettings(t *testing.T, lib library.Library, host, id int64) {
	ctx := t.Context()
	read := func() (game.Quiz, string) {
		t.Helper()
		q, err := lib.Quiz(ctx, host, id)
		if err != nil {
			t.Fatal(err)
		}
		revision, err := settings.Revision(q.Settings)
		if err != nil {
			t.Fatal(err)
		}
		return q, revision
	}
	save := func(from string, sent settings.Values) library.SavedSettings {
		t.Helper()
		saved, err := lib.SaveSettings(ctx, host, id, from, sent)
		if err != nil {
			t.Fatal(err)
		}
		if _, now := read(); now != saved.Revision {
			t.Errorf("save returned revision %s, but reading gives %s", saved.Revision, now)
		}
		return saved
	}
	raw := func(s string) json.RawMessage { return json.RawMessage(s) }
	before, first := read()

	// Every type of value, one that is the default, and one that cannot be used.
	sent := settings.Values{
		"confidence.enabled": raw("false"), "time_limit": raw("60"), "leaderboard.show": raw(`"never"`), "discussion.prompt": raw(`"<Ayo> & \"diskusi\" 🤠"`),
		"confidence.levels": raw(`[{"wrong":0, "label":"Ragu","correct":1},{"label":"Yakin\u0000","correct":2,"wrong":-1}]`),
		"warmup.question":   raw(`{"type":"true_false","text":"Uji\u0000","options":["Benar","Salah"],"correct":1,"explanation":""}`),
		"auto_advance":      raw("null"), "leaderboard.size": raw("99"),
	}
	saved := save(first, sent)
	if len(saved.Problems) != 1 || saved.Problems[0].Setting != "leaderboard.size" {
		t.Errorf("problems %+v", saved.Problems)
	}
	after, second := read()
	if len(after.Settings) != 6 || string(after.Settings["time_limit"]) != "60" || len(after.Questions) != len(before.Questions) || after.Title != before.Title {
		t.Errorf("after saving: %+v", after)
	}
	rules, err := settings.Resolve(after.Settings)
	if err != nil || rules.ConfidenceEnabled || rules.ConfidenceLevels[1].Label != "Yakin" || rules.WarmupQuestion.Text != "Uji" || rules.DiscussionPrompt != `<Ayo> & "diskusi" 🤠` {
		t.Errorf("the rules are %+v, %v", rules, err)
	}

	// A window that still shows the old settings cannot replace the new ones, but the same save again is fine.
	for _, stale := range []string{first, "", "made up"} {
		if _, err := lib.SaveSettings(ctx, host, id, stale, settings.Values{"time_limit": raw("90")}); !errors.Is(err, library.ErrChanged) {
			t.Errorf("save from revision %q: %v, want ErrChanged", stale, err)
		}
	}
	good := maps.Clone(sent)
	delete(good, "leaderboard.size")
	if again := save(first, good); again.Revision != second || len(again.Problems) != 0 {
		t.Errorf("the same settings again: %+v, want revision %s", again, second)
	}
	// A refused value leaves the stored one in place, so an old window seems to send what another one just saved.
	// With the new revision, its next save would overwrite that. It gets none, also when it only repeats a lost save.
	stale := maps.Clone(good)
	stale["time_limit"] = raw("4") // the other window saved 60
	for name, values := range map[string]settings.Values{"stale": stale, "repeated": sent} {
		if got, err := lib.SaveSettings(ctx, host, id, first, values); !errors.Is(err, library.ErrChanged) || got.Revision != "" {
			t.Errorf("%s save with a refused value: %+v, %v, want ErrChanged", name, got, err)
		}
	}
	if q, now := read(); now != second || string(q.Settings["time_limit"]) != "60" {
		t.Errorf("a refused save changed the settings: %v", q.Settings)
	}
	// When only refused values were sent, nothing was stored the first time, so a repeat is no conflict.
	for range 2 {
		if again := save(second, stale); again.Revision != second || len(again.Problems) != 1 {
			t.Errorf("only a refused value: %+v, want revision %s", again, second)
		}
	}
	// Editing the questions in another window is no conflict, and leaves the settings alone.
	questions, err := library.Revision(before.Questions)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := lib.SaveQuestions(ctx, host, id, questions, before.Questions); err != nil {
		t.Error(err)
	}
	if _, now := read(); now != second {
		t.Error("saving the questions changed the settings")
	}

	// Settings that this version does not know stay stored, also when everything is reset.
	strange, err := lib.AddQuiz(ctx, host, game.Quiz{Title: "Versi lain", Settings: settings.Values{"baru.sekali": raw(`{"b":1.50, "a":[ ]}`), "time_limit": raw("60")}})
	if err != nil {
		t.Fatal(err)
	}
	q, err := lib.Quiz(ctx, host, strange)
	if err != nil {
		t.Fatal(err)
	}
	revision, err := settings.Revision(q.Settings)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := lib.SaveSettings(ctx, host, strange, revision, settings.Values{}); err != nil {
		t.Fatal(err)
	}
	if q, err = lib.Quiz(ctx, host, strange); err != nil || len(q.Settings) != 1 || q.Settings["baru.sekali"] == nil {
		t.Errorf("after a reset: %+v, %v", q.Settings, err)
	}
	if err := lib.DeleteQuiz(ctx, host, strange); err != nil {
		t.Fatal(err)
	}

	// Of several windows that save at the same moment, one wins and the others are told.
	var wg sync.WaitGroup
	won := make(chan string, 6)
	for n := range cap(won) {
		wg.Go(func() {
			value := strconv.Itoa(100 + n)
			_, err := lib.SaveSettings(ctx, host, id, second, settings.Values{"time_limit": raw(value)})
			if err == nil {
				won <- value
			} else if !errors.Is(err, library.ErrChanged) {
				t.Errorf("saving at the same moment: %v", err)
			}
		})
	}
	wg.Wait()
	close(won)
	q, now := read()
	if len(won) != 1 {
		t.Fatalf("%d windows saved, want 1", len(won))
	}
	if value := <-won; string(q.Settings["time_limit"]) != value {
		t.Errorf("stored %s, want the %s of the winner", q.Settings["time_limit"], value)
	}
	if save(now, before.Settings).Revision != first {
		t.Error("the old settings got a new revision")
	}
}

func presets(t *testing.T, lib library.Library, host, other int64) {
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	// "Ujian*" is the one for new quizzes.
	names := func(host int64) string {
		t.Helper()
		list, err := lib.Presets(ctx, host)
		must(err)
		if list == nil {
			t.Error("an empty list must not become null in JSON")
		}
		text := ""
		for _, p := range list {
			text += p.Name + map[bool]string{true: "* ", false: " "}[p.ForNew]
		}
		return text
	}
	is := func(host int64, want string) {
		t.Helper()
		if got := names(host); got != want {
			t.Errorf("presets %q, want %q", got, want)
		}
	}
	forNew := func(host int64, want string) {
		t.Helper()
		values, err := lib.ForNewQuizzes(ctx, host)
		must(err)
		if got := string(values["time_limit"]); got != want || values == nil != (want == "") {
			t.Errorf("a new quiz starts with %s, want time_limit %q", values, want)
		}
	}
	limit := func(seconds string) settings.Values { return settings.Values{"time_limit": json.RawMessage(seconds)} }
	add := func(host int64, name, seconds string, mark bool) library.Preset {
		t.Helper()
		p, err := lib.AddPreset(ctx, host, library.Preset{ID: 7, Name: name, Values: limit(seconds), ForNew: mark})
		must(err)
		return p
	}
	fails := func(what string, err, want error) {
		t.Helper()
		if !errors.Is(err, want) {
			t.Errorf("%s: %v, want %v", what, err, want)
		}
	}
	change := func(id int64, c library.PresetChange) error {
		_, err := lib.ChangePreset(ctx, host, id, c)
		return err
	}
	yes, no := true, false

	is(host, "")
	forNew(host, "")
	exam := add(host, "Ujian", "60", false)
	quick := add(host, "Cepat", "10", true)
	is(host, "Ujian Cepat* ")
	forNew(host, "10")
	forNew(other, "")
	is(other, "")

	// The same save again is fine, also with other capitals. It can set the mark, but not take it away.
	if again := add(host, "UJIAN", "60", true); again.ID != exam.ID || again.Name != "Ujian" || !again.ForNew {
		t.Errorf("saved again: %+v", again)
	}
	if again := add(host, "Ujian", "60", false); again.ID != exam.ID || !again.ForNew {
		t.Errorf("saved once more: %+v", again)
	}
	is(host, "Ujian* Cepat ")
	_, err := lib.AddPreset(ctx, host, library.Preset{Name: "ujian", Values: limit("61"), ForNew: true})
	fails("another content with a taken name", err, library.ErrPresetTaken)

	// Every change on its own.
	taken, own, free := "cepat", "uJIAN", "Kuis Jumat é"
	fails("rename to a taken name", change(exam.ID, library.PresetChange{Name: &taken}), library.ErrPresetTaken)
	must(change(exam.ID, library.PresetChange{Name: &own}))
	must(change(exam.ID, library.PresetChange{Name: &free}))
	is(host, "Kuis Jumat é* Cepat ")
	must(change(quick.ID, library.PresetChange{ForNew: &yes}))
	is(host, "Kuis Jumat é Cepat* ")
	next := settings.Values{"time_limit": json.RawMessage("20"), "leaderboard.size": json.RawMessage("5"), "podium.enabled": json.RawMessage("false")}
	must(change(quick.ID, library.PresetChange{Values: &next}))
	forNew(host, "20")
	if list, err := lib.Presets(ctx, host); err != nil || len(list[1].Values) != 2 || string(list[1].Values["podium.enabled"]) != "false" || string(list[0].Values["time_limit"]) != "60" {
		t.Errorf("after replacing: %+v, %v", list, err)
	}
	bad := settings.Values{"time_limit": json.RawMessage("4"), "podium.enabled": json.RawMessage("true")}
	var refused library.Refused
	if err := change(quick.ID, library.PresetChange{Values: &bad}); !errors.As(err, &refused) || len(refused.Problems) != 1 {
		t.Errorf("a value that cannot be used: %v", err)
	}
	forNew(host, "20")
	must(change(quick.ID, library.PresetChange{ForNew: &no}))
	forNew(host, "")

	// Another host has the same names, and cannot reach these.
	theirs := add(other, "Cepat", "30", true)
	is(host, "Kuis Jumat é Cepat ")
	for what, id := range map[string]int64{"another host's": theirs.ID, "an unknown one": 1 << 60} {
		fails("rename "+what, change(id, library.PresetChange{Name: &free}), library.ErrNoPreset)
		fails("replace "+what, change(id, library.PresetChange{Values: &next}), library.ErrNoPreset)
		fails("mark "+what, change(id, library.PresetChange{ForNew: &yes}), library.ErrNoPreset)
		fails("delete "+what, lib.DeletePreset(ctx, host, id), library.ErrNoPreset)
	}
	is(other, "Cepat* ")
	must(lib.DeletePreset(ctx, other, theirs.ID))
	forNew(other, "")

	// What this version does not know stays stored, as in a quiz.
	strange, err := lib.AddPreset(ctx, host, library.Preset{Name: "Versi lain", Values: settings.Values{"baru.sekali": json.RawMessage("1")}})
	must(err)
	must(change(strange.ID, library.PresetChange{Values: &next}))
	if list, err := lib.Presets(ctx, host); err != nil || string(list[2].Values["baru.sekali"]) != "1" || len(list[2].Values) != 3 {
		t.Errorf("a setting of another version: %+v, %v", list, err)
	}

	// Many windows at the same moment: the limit holds, one name is there once, and one mark is left.
	must(change(quick.ID, library.PresetChange{ForNew: &yes}))
	var wg sync.WaitGroup
	for n := range library.MaxPresets + 5 {
		wg.Go(func() {
			_, err := lib.AddPreset(ctx, host, library.Preset{Name: fmt.Sprint("Banyak ", n/2), Values: limit("50"), ForNew: true})
			if err != nil && !errors.Is(err, library.ErrPresetsFull) {
				t.Errorf("saving at the same moment: %v", err)
			}
		})
	}
	wg.Wait()
	for n := range library.MaxPresets {
		if _, err := lib.AddPreset(ctx, host, library.Preset{Name: fmt.Sprint("Lagi ", n), Values: limit("50")}); err != nil {
			fails("one too many", err, library.ErrPresetsFull)
		}
	}
	list, err := lib.Presets(ctx, host)
	must(err)
	marks, seen := 0, map[string]bool{}
	for _, p := range list {
		if p.ForNew {
			marks++
		}
		if seen[p.Name] {
			t.Errorf("%q is there twice", p.Name)
		}
		seen[p.Name] = true
	}
	if len(list) != library.MaxPresets || marks != 1 {
		t.Errorf("%d presets with %d marks", len(list), marks)
	}
	if again := add(host, list[0].Name, "60", false); again.ID != list[0].ID { // a repeat is not one more
		t.Errorf("saved again when it is full: %+v", again)
	}
	for _, p := range list {
		must(lib.DeletePreset(ctx, host, p.ID))
	}
	is(host, "")
}

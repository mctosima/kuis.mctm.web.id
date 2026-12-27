package store

import (
	"context"
	"testing"

	"kuis/internal/game"
	"kuis/internal/images"
	"kuis/internal/library"
	"kuis/internal/library/librarytest"
	"kuis/internal/settings"
)

func TestQuizLibrary(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	user := func(sub string) int64 {
		t.Cleanup(func() { _, _ = db.Exec(context.Background(), `delete from kuis.users where google_sub = $1`, sub) })
		return one[int64](t, db, `insert into kuis.users (google_sub, email, name) values ($1, $1, $1) returning id`, sub)
	}
	host, other := user("library-a"), user("library-b")
	const image, halfway = "library-stored.png", "library-halfway.png"
	t.Cleanup(func() { _, _ = db.Exec(context.Background(), `delete from kuis.images where key like 'library-%'`) })
	if _, err := db.Exec(t.Context(), `insert into kuis.images (key, host_id, type, bytes, width, height, stored_at)
		values ($1, $3, 'image/png', 1, 1, 1, now()), ($2, $3, 'image/png', 1, 1, 1, null)`, image, halfway, host); err != nil {
		t.Fatal(err)
	}
	librarytest.Run(t, s, host, other, image, halfway)
	if one[bool](t, db, `select exists (select from kuis.quizzes where source is null and host_id is null) or exists (select from kuis.presets where host_id is null)`) {
		t.Skip("someone tried the app with this database, and their quizzes and presets are not for a test to delete")
	}
	newGame(t, s)                                  // stores a quiz file, which belongs to nobody
	librarytest.Run(t, s, 0, host, image, halfway) // 0 is the computer that runs the server, when login is off
}

// Editing or deleting a quiz must not touch the games that were played with it.
func TestGameOutlivesItsQuiz(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	q := game.Quiz{Title: "Milik sendiri", Questions: []settings.Question{{Type: "true_false", Text: "Uji", Options: []string{"Benar", "Salah"}, Correct: 1}}}
	var err error
	if q.ID, err = s.AddQuiz(t.Context(), 0, q); err != nil {
		t.Fatal(err)
	}
	rules, err := settings.Resolve()
	if err != nil {
		t.Fatal(err)
	}
	quizzes := one[int](t, db, `select count(*) from kuis.quizzes`)
	id, err := s.CreateGame(t.Context(), game.GameRecord{Quiz: q, Code: "654321", HostTokenHash: []byte("h"), Rules: rules,
		Items: []game.ItemRecord{{Question: q.Questions[0], Order: []int{0, 1}}}})
	if err != nil {
		t.Fatal(err)
	}
	revision, err := library.Revision(q.Questions)
	if err != nil {
		t.Fatal(err)
	}
	broken := []settings.Question{q.Questions[0], {Type: "true_false", Text: "Uji", Options: []string{"a", "b"}, Correct: 99999}}
	if _, err := s.SaveQuestions(t.Context(), 0, q.ID, revision, broken); err == nil {
		t.Error("stored a number that does not fit")
	}
	if got, err := s.Quiz(t.Context(), 0, q.ID); err != nil || len(got.Questions) != 1 || got.Questions[0].Text != "Uji" {
		t.Errorf("a save that failed halfway left %+v, %v", got.Questions, err)
	}
	if _, err := s.SaveQuestions(t.Context(), 0, q.ID, revision, nil); err != nil {
		t.Error(err)
	}
	if n := one[int](t, db, `select count(*) from kuis.quizzes`); n != quizzes {
		t.Errorf("opening a game changed the number of quizzes from %d to %d", quizzes, n)
	}
	if got := one[int64](t, db, `select quiz_id from kuis.games where id = $1`, id); got != q.ID {
		t.Errorf("the game belongs to quiz %d, want %d", got, q.ID)
	}
	if err := s.DeleteQuiz(t.Context(), 0, q.ID); err != nil {
		t.Fatal(err)
	}
	if !one[bool](t, db, `select quiz_id is null and title = 'Milik sendiri' and jsonb_array_length(items) = 1 from kuis.games where id = $1`, id) {
		t.Error("the game changed when its quiz was edited and deleted")
	}
	if n := one[int](t, db, `select count(*) from kuis.questions where quiz_id = $1`, q.ID); n != 0 {
		t.Errorf("%d questions left behind", n)
	}
}

// The check of a save and the deleting of unused images (K-019d) can happen at the same moment. Then the database refuses one of them.
func TestDatabaseKeepsUsedImages(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	const key = "used-image.png"
	id, err := s.AddQuiz(t.Context(), 0, game.Quiz{Title: "Bergambar"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = db.Exec(context.Background(), `delete from kuis.quizzes where id = $1`, id) // the store is closed by now
		_, _ = db.Exec(context.Background(), `delete from kuis.images where key = $1`, key)
	})
	add := func() error {
		_, err := s.desk.Exec(t.Context(), `insert into kuis.questions (quiz_id, position, type, text, options, correct, explanation, settings, image)
			values ($1, 1, 'true_false', '', '[]', 0, '', '{}', $2)`, id, key)
		return err
	}
	if add() == nil {
		t.Error("a question has an image that nobody knows")
	}
	if err := s.ReserveImage(t.Context(), 0, images.Image{Key: key, Type: "image/png", Bytes: 1, Width: 1, Height: 1}); err != nil {
		t.Fatal(err)
	}
	if err := add(); err != nil {
		t.Fatal(err)
	}
	if s.ForgetImage(t.Context(), key) == nil {
		t.Error("an image was deleted while a question has it")
	}
}

// The database keeps these rules by itself too, and forgets a host's presets with the account.
func TestPresetRules(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	host := one[int64](t, db, `insert into kuis.users (google_sub, email, name) values ('preset', 'preset', 'preset') returning id`)
	t.Cleanup(func() { _, _ = db.Exec(context.Background(), `delete from kuis.users where id = $1`, host) })
	add := func(host int64, name string, mark bool) error {
		_, err := s.desk.Exec(t.Context(), `insert into kuis.presets (host_id, name, settings, for_new) values (nullif($1::bigint, 0), $2, '{}', $3)`, host, name, mark)
		return err
	}
	for _, id := range []int64{host, 0} {
		if id == 0 {
			t.Cleanup(func() {
				_, _ = db.Exec(context.Background(), `delete from kuis.presets where host_id is null and name = 'Uji aturan'`)
			})
		}
		if err := add(id, "Uji aturan", false); err != nil {
			t.Fatal(err)
		}
		if err := add(id, "uji ATURAN", false); err == nil {
			t.Errorf("host %d has a name twice", id)
		}
	}
	if err := add(host, "Satu", true); err != nil {
		t.Fatal(err)
	}
	if err := add(host, "Dua", true); err == nil {
		t.Error("two presets are for new quizzes")
	}
	if _, err := s.desk.Exec(t.Context(), `update kuis.presets set host_id = null where host_id = $1`, host); err == nil {
		t.Error("the server can give a preset to another host")
	}
	if _, err := db.Exec(t.Context(), `delete from kuis.users where id = $1`, host); err != nil {
		t.Fatal(err)
	}
	if n := one[int](t, db, `select count(*) from kuis.presets where host_id = $1`, host); n != 0 {
		t.Errorf("%d presets left behind", n)
	}
}

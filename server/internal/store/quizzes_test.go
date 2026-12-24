package store

import (
	"context"
	"testing"

	"kuis/internal/game"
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
	librarytest.Run(t, s, host, other)
	if one[bool](t, db, `select exists (select from kuis.quizzes where source is null and host_id is null)`) {
		t.Skip("someone tried the app with this database, and their quizzes are not for a test to delete")
	}
	newGame(t, s)                  // stores a quiz file, which belongs to nobody
	librarytest.Run(t, s, 0, host) // 0 is the computer that runs the server, when login is off
}

// Deleting a quiz must not touch the games that were played with it.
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
		t.Error("the game changed when its quiz was deleted")
	}
	if n := one[int](t, db, `select count(*) from kuis.questions where quiz_id = $1`, q.ID); n != 0 {
		t.Errorf("%d questions left behind", n)
	}
}

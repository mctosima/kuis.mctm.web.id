// Package store saves games in Postgres. Writes wait in a queue, so the game
// never waits for the database.
package store

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"kuis/internal/game"
)

const (
	writers      = 4 // each uses one connection; the free Supabase pooler allows few
	maxLanes     = 50
	writeTimeout = 3 * time.Second
	firstPause   = 250 * time.Millisecond
	longestPause = 4 * time.Second
	// A connection that hangs while opening keeps its place in the pool until this ends.
	connectTimeout = 4 * time.Second
)

// errOffline means that there was no connection, so no write is to blame.
var errOffline = errors.New("no connection")

// errSetup means that someone has to change the database or its address.
var errSetup = errors.New("wrong setup")

// write is one statement. It may run twice when a connection breaks at the wrong
// moment, so every statement must be safe to repeat.
type write struct {
	sql  string
	args []any
	done func()
	// score is stored only when nothing before it in its lane was given up. So a finished game in which a player
	// has no score may miss something, and its report says so.
	score bool
}

// Store queues writes in lanes: one per player and one per game. A lane keeps its
// order. Different lanes are written side by side, so a slow one does not hold up
// the rest, and whatever is waiting goes out together in one round trip.
type Store struct {
	pool   *pgxpool.Pool
	desk   *pgxpool.Pool   // accounts and "My quizzes", see accounts.go
	ctx    context.Context // ends when Close gives up
	giveUp context.CancelFunc
	busy   sync.WaitGroup

	accounts *accounts

	mu      sync.Mutex
	changed *sync.Cond
	lanes   map[string][]write       // a lane exists while it has work, queued or running
	ready   []string                 // lanes that no writer is working on
	failed  map[string]time.Duration // lanes whose last try failed, and their next pause
	damaged map[string]bool          // lanes in which a write was given up
	closing bool
}

var _ game.Recorder = (*Store)(nil)

// Open connects and refuses a setup that would be unsafe.
func Open(ctx context.Context, address, password string) (*Store, error) {
	cfg, err := pgxpool.ParseConfig(address)
	if err != nil {
		return nil, errors.New("the address is not valid") // the original error may repeat it
	}
	if password != "" {
		cfg.ConnConfig.Password = password
	}
	if err := checkTLS(cfg.ConnConfig); err != nil {
		return nil, err
	}
	cfg.MaxConns = writers + 1 // one for opening games
	cfg.MinConns = 1
	cfg.ConnConfig.ConnectTimeout = connectTimeout
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	var reason error
	var known *accounts
	for {
		err := checkRole(ctx, pool)
		if err == nil {
			known, err = loadAccounts(ctx, pool)
		}
		if err == nil {
			break
		}
		if reason == nil || ctx.Err() == nil {
			reason = err // not "deadline exceeded", which hides the cause
		}
		if lasting(err) || ctx.Err() != nil {
			pool.Close()
			return nil, reason
		}
		log.Printf("database: %v; trying again", err)
		select {
		case <-time.After(firstPause):
		case <-ctx.Done():
		}
	}
	cfg = cfg.Copy()
	cfg.MaxConns, cfg.MinConns = 2, 0
	desk, err := pgxpool.NewWithConfig(context.WithoutCancel(ctx), cfg)
	if err != nil {
		pool.Close()
		return nil, err
	}
	s := &Store{pool: pool, lanes: map[string][]write{}, failed: map[string]time.Duration{}, damaged: map[string]bool{}, accounts: known, desk: desk}
	s.ctx, s.giveUp = context.WithCancel(context.Background())
	s.changed = sync.NewCond(&s.mu)
	for range writers {
		s.busy.Go(s.work)
	}
	return s, nil
}

// lasting reports whether starting again would give the same error. Postgres
// uses class 08 for a lost connection, 53 when it is full, and 57 while it
// restarts; those pass.
func lasting(err error) bool {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return !slices.Contains([]string{"08", "53", "57"}, pg.Code[:2])
	}
	return errors.Is(err, errSetup)
}

// checkTLS refuses addresses over a network unless the connection is encrypted
// and the certificate proves that the other side is the real database. Postgres
// clients check neither unless sslmode says so.
func checkTLS(c *pgx.ConnConfig) error {
	safe := func(host string, t *tls.Config) bool {
		local := host == "localhost" || host == "127.0.0.1" || host == "::1" || strings.HasPrefix(host, "/")
		return local || t != nil && !t.InsecureSkipVerify
	}
	ok := safe(c.Host, c.TLSConfig)
	for _, f := range c.Fallbacks {
		ok = ok && safe(f.Host, f.TLSConfig)
	}
	if !ok {
		return errors.New("the address needs sslmode=verify-full, and sslrootcert with the certificate from Supabase")
	}
	return nil
}

// checkRole makes sure that the tables exist and that the server does not run
// with a role that could change or drop them.
func checkRole(ctx context.Context, pool *pgxpool.Pool) error {
	var migrated, powerful bool // migrated: what the newest migrations add is there
	err := pool.QueryRow(ctx, `
		select exists (select from pg_attribute where attrelid = to_regclass('kuis.players') and attname = 'student_id') and to_regclass('kuis.presets') is not null
				and exists (select from pg_attribute where attrelid = to_regclass('kuis.images') and attname = 'unused_since') and to_regclass('kuis.host_requests') is not null,
			rolsuper or rolcreaterole or coalesce(has_schema_privilege(to_regnamespace('kuis')::oid, 'create'), false)
		from pg_roles where rolname = current_user`).Scan(&migrated, &powerful)
	switch {
	case err != nil:
		return err
	case powerful:
		return fmt.Errorf("%w: this role has too many rights: use kuis_server", errSetup)
	case !migrated:
		return fmt.Errorf("%w: tables or columns are missing: apply supabase/migrations first", errSetup)
	}
	return nil
}

// Close waits until everything is stored or ctx ends, and returns how many
// writes were lost.
func (s *Store) Close(ctx context.Context) int {
	s.mu.Lock()
	s.closing = true
	s.changed.Broadcast()
	s.mu.Unlock()
	stop := context.AfterFunc(ctx, func() {
		s.giveUp()
		s.mu.Lock()
		defer s.mu.Unlock()
		s.changed.Broadcast()
	})
	s.busy.Wait()
	stop()
	s.giveUp()
	s.pool.Close()
	s.desk.Close()
	s.mu.Lock()
	defer s.mu.Unlock()
	left := 0
	for _, writes := range s.lanes {
		left += len(writes)
	}
	return left
}

func (s *Store) add(lane string, w write) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.lanes[lane]; !exists {
		s.ready = append(s.ready, lane)
		s.changed.Signal()
	}
	s.lanes[lane] = append(s.lanes[lane], w)
}

// take hands a writer the work that is ready: a group of lanes, or one lane that
// failed before. It returns nil when the store is closed.
func (s *Store) take() map[string][]write {
	s.mu.Lock()
	defer s.mu.Unlock()
	for len(s.ready) == 0 || s.ctx.Err() != nil {
		if s.ctx.Err() != nil || s.closing && len(s.lanes) == 0 {
			return nil
		}
		s.changed.Wait()
	}
	n := 1
	if s.failed[s.ready[0]] == 0 {
		for n < min(len(s.ready), maxLanes) && s.failed[s.ready[n]] == 0 {
			n++
		}
	}
	taken := make(map[string][]write, n)
	for _, lane := range s.ready[:n] {
		taken[lane] = s.lanes[lane]
		s.lanes[lane] = nil
	}
	s.ready = s.ready[n:]
	return taken
}

// giveBack releases the lanes. What is left in them goes first next time. When
// blame is set, the lanes that still have work go alone from now on, each after
// its own pause, so the one that causes the trouble cannot hold up the others.
func (s *Store) giveBack(taken map[string][]write, blame bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for lane, left := range taken {
		s.lanes[lane] = append(left, s.lanes[lane]...)
		switch {
		case len(left) > 0 && blame:
			pause := s.failed[lane] // none the first time
			s.failed[lane] = min(max(firstPause, 2*pause), longestPause)
			time.AfterFunc(pause, func() { s.release(lane) })
			continue
		case len(left) == 0:
			delete(s.failed, lane)
		}
		if len(s.lanes[lane]) == 0 {
			delete(s.lanes, lane)
		} else {
			s.ready = append(s.ready, lane)
		}
	}
	s.changed.Broadcast()
}

// forgive lets all lanes go in groups again. An unreachable database explains
// most failures just before it. A lane that is really bad is soon found again.
func (s *Store) forgive() {
	s.mu.Lock()
	defer s.mu.Unlock()
	clear(s.failed)
}

func (s *Store) release(lane string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ready = append(s.ready, lane)
	s.changed.Signal()
}

func (s *Store) work() {
	pause := firstPause
	for {
		taken := s.take()
		if taken == nil {
			return
		}
		err := s.save(taken)
		if !errors.Is(err, errOffline) {
			if err != nil {
				log.Printf("database: %v; trying again", err)
			}
			pause = firstPause
			s.giveBack(taken, err != nil)
			continue
		}
		log.Printf("database: %v; trying again in %v", err, pause)
		select {
		case <-time.After(pause):
		case <-s.ctx.Done():
		}
		pause = min(2*pause, longestPause)
		s.forgive()
		s.giveBack(taken, false)
	}
}

// save stores all taken lanes at once and empties the ones that succeeded.
func (s *Store) save(taken map[string][]write) error {
	var all []write
	for lane, writes := range taken {
		if s.isDamaged(lane) {
			writes = slices.DeleteFunc(writes, func(w write) bool { return w.score })
			taken[lane] = writes
		}
		all = append(all, writes...)
	}
	err := s.send(all)
	if err == nil {
		for lane := range taken {
			taken[lane] = nil
		}
		return nil
	}
	if !refused(err) || len(taken) > 1 {
		return err
	}
	// One write of this lane can never succeed. Skip it, but not the others.
	for lane, writes := range taken {
		for i, w := range writes {
			if w.score && s.isDamaged(lane) {
				continue
			}
			err := s.send([]write{w})
			if err != nil && !refused(err) {
				taken[lane] = writes[i:]
				return err
			}
			if err != nil {
				log.Printf("database: gave up on one write: %v", err)
				s.damage(lane)
			}
		}
		taken[lane] = nil
	}
	return nil
}

func (s *Store) damage(lane string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.damaged[lane] = true
}

func (s *Store) isDamaged(lane string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.damaged[lane]
}

// saving reports whether something about a player of this game still waits to be written.
func (s *Store) saving(game int64) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for lane := range s.lanes {
		if strings.HasPrefix(lane, playerLane(game, "")) {
			return true
		}
	}
	return false
}

// send runs the writes in one round trip and one transaction.
func (s *Store) send(writes []write) error {
	batch := &pgx.Batch{}
	for _, w := range writes {
		batch.Queue(w.sql, w.args...)
	}
	wait, cancel := context.WithTimeout(s.ctx, connectTimeout)
	defer cancel()
	conn, err := s.pool.Acquire(wait)
	if err != nil {
		return fmt.Errorf("%w: %w", errOffline, err)
	}
	ctx, cancel := context.WithTimeout(s.ctx, writeTimeout)
	defer cancel()
	err = conn.SendBatch(ctx, batch).Close()
	conn.Release()
	if err != nil {
		return err
	}
	for _, w := range writes {
		if w.done != nil {
			w.done()
		}
	}
	return nil
}

// refused reports whether Postgres rejected the data itself, so that trying
// again is useless. Class 22 is invalid data and 23 a broken constraint.
func refused(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && (strings.HasPrefix(pg.Code, "22") || strings.HasPrefix(pg.Code, "23"))
}

// CreateGame stores the game with its own copy of the quiz. A quiz file is also
// stored as it is now; a quiz made in the app already is.
func (s *Store) CreateGame(ctx context.Context, g game.GameRecord) (int64, error) {
	rules, err := json.Marshal(g.Rules)
	if err != nil {
		return 0, err
	}
	items, err := json.Marshal(g.Items)
	if err != nil {
		return 0, err
	}
	batch := &pgx.Batch{}
	if g.Quiz.ID == 0 {
		if err := queueQuizFile(batch, g.Quiz); err != nil {
			return 0, err
		}
	}
	var id int64
	batch.Queue(`
		insert into kuis.games (quiz_id, code, host_token_hash, title, settings, items, host_id)
		values ((select id from kuis.quizzes where id = $8 or source = $1), $2, $3, $4, $5, $6, nullif($7::bigint, 0)) returning id`,
		g.Quiz.Source, g.Code, g.HostTokenHash, g.Quiz.Title, rules, items, g.Host, g.Quiz.ID,
	).QueryRow(func(row pgx.Row) error { return row.Scan(&id) })
	err = s.pool.SendBatch(ctx, batch).Close()
	return id, err
}

func queueQuizFile(batch *pgx.Batch, q game.Quiz) error {
	own, err := object(q.Settings)
	if err != nil {
		return err
	}
	batch.Queue(`
		insert into kuis.quizzes (source, title, settings) values ($1, $2, $3)
		on conflict (source) do update set title = excluded.title, settings = excluded.settings, updated_at = now()`,
		q.Source, q.Title, own)
	batch.Queue(`delete from kuis.questions where quiz_id = (select id from kuis.quizzes where source = $1)`, q.Source)
	for i, question := range q.Questions {
		options, err := json.Marshal(question.Options)
		if err != nil {
			return err
		}
		own, err := object(question.Settings)
		if err != nil {
			return err
		}
		batch.Queue(`
			insert into kuis.questions (quiz_id, position, type, text, options, correct, explanation, settings)
			select id, $2, $3, $4, $5, $6, $7, $8 from kuis.quizzes where source = $1`,
			q.Source, i+1, question.Type, question.Text, options, question.Correct, question.Explanation, own)
	}
	return nil
}

// LoadGames reads all games that can still be opened, with their players and
// answers, as they were at one moment.
func (s *Store) LoadGames(ctx context.Context, finishedAfter time.Time) (list []game.SavedGame, err error) {
	snapshot := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err = pgx.BeginTxFunc(ctx, s.pool, snapshot, func(tx pgx.Tx) error {
		list, err = loadGames(ctx, tx, `finished_at is null or finished_at > $1`, finishedAfter)
		return err
	})
	return list, err
}

func loadGames(ctx context.Context, tx pgx.Tx, which string, args ...any) ([]game.SavedGame, error) {
	rows, err := tx.Query(ctx, `
		select id, title, code, coalesce(host_id, 0), host_token_hash, settings, items, phase, item, locked, progress, created_at, finished_at,
			extract(epoch from now() - greatest(updated_at, -- by the database's clock alone
				(select max(joined_at) from kuis.players where game_id = games.id),
				(select max(saved_at) from kuis.answers where game_id = games.id)))::float8
		from kuis.games where `+which+` order by id`, args...)
	if err != nil {
		return nil, err
	}
	var ids []int64
	games := map[int64]*game.SavedGame{}
	for rows.Next() {
		var g game.SavedGame
		var values, items, progress []byte
		var finishedAt *time.Time
		var idle float64
		if err := rows.Scan(&g.ID, &g.Title, &g.Code, &g.Host, &g.HostTokenHash, &values, &items,
			&g.Progress.Phase, &g.Progress.Item, &g.Progress.Locked, &progress, &g.OpenedAt, &finishedAt, &idle); err != nil {
			rows.Close()
			return nil, err
		}
		g.Idle = time.Duration(idle * float64(time.Second))
		if finishedAt != nil {
			g.FinishedAt, g.Progress.Finished = *finishedAt, true
		}
		// One unreadable game must not keep the server from starting.
		if err := errors.Join(json.Unmarshal(values, &g.Settings), json.Unmarshal(items, &g.Items),
			json.Unmarshal(progress, &g.Progress.Items)); err != nil {
			log.Printf("database: game %d cannot be read: %v", g.ID, err)
			continue
		}
		ids = append(ids, g.ID)
		games[g.ID] = &g
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	rows, err = tx.Query(ctx, `
		select game_id, id, token_hash, name from kuis.players where game_id = any($1) order by joined_at, id`, ids)
	if err != nil {
		return nil, err
	}
	var id int64
	var p game.PlayerRecord
	if _, err := pgx.ForEachRow(rows, []any{&id, &p.ID, &p.TokenHash, &p.Name}, func() error {
		games[id].Players = append(games[id].Players, p)
		p = game.PlayerRecord{} // the next row must not write into the same hash
		return nil
	}); err != nil {
		return nil, err
	}

	rows, err = tx.Query(ctx, `
		select game_id, player_id, item, round, option, level, took_ms from kuis.answers where game_id = any($1)`, ids)
	if err != nil {
		return nil, err
	}
	var a game.AnswerRecord
	var tookMS int64
	if _, err := pgx.ForEachRow(rows, []any{&id, &a.PlayerID, &a.Item, &a.Round, &a.Option, &a.Level, &tookMS}, func() error {
		a.Took = time.Duration(tookMS) * time.Millisecond
		games[id].Answers = append(games[id].Answers, a)
		a = game.AnswerRecord{} // the next row must not write into the same level
		return nil
	}); err != nil {
		return nil, err
	}

	list := make([]game.SavedGame, len(ids))
	for i, id := range ids {
		list[i] = *games[id]
	}
	return list, nil
}

// object writes missing settings as {} instead of null.
func object[M ~map[string]json.RawMessage](m M) ([]byte, error) {
	if m == nil {
		return []byte("{}"), nil
	}
	return json.Marshal(m)
}

func gameLane(id int64) string                  { return fmt.Sprint(id) }
func playerLane(id int64, player string) string { return fmt.Sprint(id, "/", player) }

func (s *Store) AddPlayer(id int64, p game.PlayerRecord) {
	s.add(playerLane(id, p.ID), write{sql: `
		insert into kuis.players (game_id, id, token_hash, name, student_id) values ($1, $2, $3, $4, nullif($5, '')) on conflict do nothing`,
		args: []any{id, p.ID, p.TokenHash, p.Name, p.StudentID}})
}

// RemovePlayer also removes the player's answers, through the foreign key.
func (s *Store) RemovePlayer(id int64, player string) {
	s.add(playerLane(id, player), write{
		sql: `delete from kuis.players where game_id = $1 and id = $2`, args: []any{id, player}})
}

func (s *Store) AddAnswer(id int64, a game.AnswerRecord, saved func()) {
	s.add(playerLane(id, a.PlayerID), write{sql: `
		insert into kuis.answers (game_id, player_id, item, round, option, level, took_ms, points)
		values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing`,
		args: []any{id, a.PlayerID, a.Item, a.Round, a.Option, a.Level, a.Took.Milliseconds(), a.Points}, done: saved})
}

func (s *Store) SetScore(id int64, player string, score int) {
	s.add(playerLane(id, player), write{
		sql: `update kuis.players set score = $3 where game_id = $1 and id = $2`, args: []any{id, player, score}, score: true})
}

func (s *Store) SetProgress(id int64, p game.ProgressRecord) {
	items, err := json.Marshal(p.Items)
	if err != nil {
		log.Printf("database: %v", err)
		return
	}
	s.add(gameLane(id), write{sql: `
		update kuis.games set phase = $2, item = $3, locked = $4, progress = $5, updated_at = now(),
			finished_at = case when $6 then coalesce(finished_at, now()) end
		where id = $1`,
		args: []any{id, p.Phase, p.Item, p.Locked, items, p.Finished}})
}

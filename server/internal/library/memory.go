package library

import (
	"context"
	"slices"
	"sync"

	"kuis/internal/game"
	"kuis/internal/settings"
)

// Memory keeps quizzes and presets until the server stops, for development without a database.
type Memory struct {
	// HasImage tells whether an image can be used. Without it, none can.
	HasImage func(key string) bool

	mu     sync.Mutex
	lastID int64
	hosts  map[int64][]game.Quiz // oldest first

	presets map[int64][]Preset // oldest first
}

func NewMemory() *Memory {
	return &Memory{hosts: map[int64][]game.Quiz{}, presets: map[int64][]Preset{}}
}

// find needs the lock.
func (m *Memory) find(host, id int64) (int, error) {
	i := slices.IndexFunc(m.hosts[host], func(q game.Quiz) bool { return q.ID == id })
	if i < 0 {
		return 0, ErrNotFound
	}
	return i, nil
}

func (m *Memory) Quizzes(_ context.Context, host int64) ([]Entry, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := []Entry{}
	for _, q := range slices.Backward(m.hosts[host]) {
		list = append(list, NewEntry(q))
	}
	return list, nil
}

func (m *Memory) Quiz(_ context.Context, host, id int64) (game.Quiz, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	i, err := m.find(host, id)
	if err != nil {
		return game.Quiz{}, err
	}
	return m.hosts[host][i], nil
}

func (m *Memory) AddQuiz(_ context.Context, host int64, q game.Quiz) (int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.hosts[host]) >= MaxQuizzes {
		return 0, ErrFull
	}
	m.lastID++
	q.ID, q.Source = m.lastID, ""
	m.hosts[host] = append(m.hosts[host], q)
	return q.ID, nil
}

func (m *Memory) RenameQuiz(_ context.Context, host, id int64, title string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	i, err := m.find(host, id)
	if err != nil {
		return err
	}
	m.hosts[host][i].Title = title
	return nil
}

func (m *Memory) SaveQuestions(_ context.Context, host, id int64, revision string, questions []settings.Question) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	i, err := m.find(host, id)
	if err != nil {
		return "", err
	}
	stored, err := Revision(m.hosts[host][i].Questions)
	if err != nil {
		return "", err
	}
	sent, err := Revision(questions)
	if err != nil {
		return "", err
	}
	if err := MaySave(stored, revision, sent); err != nil {
		return "", err
	}
	if err := Missing(questions, func(key string) bool { return m.HasImage != nil && m.HasImage(key) }); err != nil {
		return "", err
	}
	m.hosts[host][i].Questions = questions
	return sent, nil
}

func (m *Memory) SaveSettings(_ context.Context, host, id int64, revision string, sent settings.Values) (SavedSettings, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	i, err := m.find(host, id)
	if err != nil {
		return SavedSettings{}, err
	}
	saved, err := ChangeSettings(m.hosts[host][i].Settings, revision, sent)
	if err != nil {
		return SavedSettings{}, err
	}
	m.hosts[host][i].Settings = saved.Values
	return saved, nil
}

func (m *Memory) DeleteQuiz(_ context.Context, host, id int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	i, err := m.find(host, id)
	if err != nil {
		return err
	}
	m.hosts[host] = slices.Delete(m.hosts[host], i, i+1)
	return nil
}

func (m *Memory) Presets(_ context.Context, host int64) ([]Preset, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]Preset{}, m.presets[host]...), nil
}

func (m *Memory) AddPreset(_ context.Context, host int64, p Preset) (Preset, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p, err := AddTo(m.presets[host], p)
	if err != nil {
		return Preset{}, err
	}
	if p.ID == 0 {
		m.lastID++
		p.ID = m.lastID
		m.presets[host] = append(m.presets[host], p)
	}
	m.putPreset(host, p)
	return p, nil
}

func (m *Memory) ChangePreset(_ context.Context, host, id int64, change PresetChange) (Preset, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	p, err := ChangeIn(m.presets[host], id, change)
	if err != nil {
		return Preset{}, err
	}
	m.putPreset(host, p)
	return p, nil
}

// putPreset needs the lock.
func (m *Memory) putPreset(host int64, p Preset) {
	for i, other := range m.presets[host] {
		if other.ID == p.ID {
			m.presets[host][i] = p
		} else if p.ForNew {
			m.presets[host][i].ForNew = false
		}
	}
}

func (m *Memory) DeletePreset(_ context.Context, host, id int64) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	i := slices.IndexFunc(m.presets[host], func(p Preset) bool { return p.ID == id })
	if i < 0 {
		return ErrNoPreset
	}
	m.presets[host] = slices.Delete(m.presets[host], i, i+1)
	return nil
}

func (m *Memory) ForNewQuizzes(_ context.Context, host int64) (settings.Values, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, p := range m.presets[host] {
		if p.ForNew {
			return p.Values, nil
		}
	}
	return nil, nil
}

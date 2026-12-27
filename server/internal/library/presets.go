package library

import (
	"context"
	"errors"
	"slices"
	"strings"

	"kuis/internal/settings"
)

// Preset is a host's own named set of values. A quiz gets a copy of them, so changing or deleting a preset never changes a quiz.
type Preset struct {
	ID     int64           `json:"id"`
	Name   string          `json:"name"`
	Values settings.Values `json:"values"`
	// ForNew marks the one that a new, empty quiz starts with.
	ForNew bool `json:"for_new"`
}

// PresetChange has only what changes.
type PresetChange struct {
	Name   *string
	ForNew *bool
	Values *settings.Values
}

var (
	// ErrNoPreset also covers another host's preset.
	ErrNoPreset    = errors.New("this host has no such preset")
	ErrPresetsFull = errors.New("this host has too many presets")
	ErrPresetName  = errors.New("the name of the preset is empty or too long")
	ErrPresetTaken = errors.New("another preset of this host has this name")
)

// Refused says which values cannot be used. Nothing is stored then.
type Refused struct{ Problems []settings.Problem }

func (r Refused) Error() string { return r.Problems[0].Error() }

// PresetLibrary is the part of a Library that stores a host's own presets.
type PresetLibrary interface {
	// Presets returns the oldest first. It is never nil.
	Presets(ctx context.Context, host int64) ([]Preset, error)
	// AddPreset stores what AddTo returns. The name and the values must have passed CleanPresetName and settings.Merge.
	AddPreset(ctx context.Context, host int64, p Preset) (Preset, error)
	// ChangePreset stores what ChangeIn returns.
	ChangePreset(ctx context.Context, host, id int64, change PresetChange) (Preset, error)
	DeletePreset(ctx context.Context, host, id int64) error
	// ForNewQuizzes returns the values of the marked preset, or nil.
	ForNewQuizzes(ctx context.Context, host int64) (settings.Values, error)
}

// CleanPresetName removes what cannot be seen and checks the length.
func CleanPresetName(name string) (string, error) {
	return cleanLine(name, MaxPresetName, ErrPresetName)
}

func taken(own []Preset, name string, except int64) int {
	return slices.IndexFunc(own, func(p Preset) bool { return p.ID != except && strings.ToLower(p.Name) == strings.ToLower(name) })
}

// AddTo decides what to store when a host with these presets saves another one. An ID in the answer means that it is already
// there: the answer to the first save may have been lost. When it is marked, the mark of any other preset goes.
func AddTo(own []Preset, p Preset) (Preset, error) {
	p.ID = 0
	if i := taken(own, p.Name, 0); i >= 0 {
		was, err := settings.Revision(own[i].Values)
		if err != nil {
			return p, err
		}
		is, err := settings.Revision(p.Values)
		if err != nil {
			return p, err
		}
		if was != is {
			return p, ErrPresetTaken
		}
		there := own[i]
		there.ForNew = there.ForNew || p.ForNew
		return there, nil
	}
	if len(own) >= MaxPresets {
		return p, ErrPresetsFull
	}
	return p, nil
}

// ChangeIn decides what to store when a host with these presets changes one. Like a quiz, a preset keeps settings that this version does not know.
func ChangeIn(own []Preset, id int64, change PresetChange) (Preset, error) {
	i := slices.IndexFunc(own, func(p Preset) bool { return p.ID == id })
	if i < 0 {
		return Preset{}, ErrNoPreset
	}
	p := own[i]
	if change.Name != nil {
		if taken(own, *change.Name, id) >= 0 {
			return p, ErrPresetTaken
		}
		p.Name = *change.Name
	}
	if change.ForNew != nil {
		p.ForNew = *change.ForNew
	}
	if change.Values != nil {
		next, problems := settings.Merge(p.Values, *change.Values)
		if len(problems) > 0 {
			return p, Refused{problems}
		}
		p.Values = next
	}
	return p, nil
}

package main

import (
	"net/http"
	"strconv"

	"kuis/internal/library"
	"kuis/internal/settings"
)

// Room for the answer with all presets of a host.
const maxPresetsAnswer = library.MaxPresets * maxSettingsBody

// sameHost refuses a request from the page of another host. A settings page can still be open when the next teacher logs in on the same
// laptop. It names the host whose quiz it shows, so it never gets, changes, or adds to the presets of whoever is logged in now. The question
// editor does the same when it sends an image, which would count toward the limit of the wrong host.
func sameHost(next hostHandler) hostHandler {
	return func(w http.ResponseWriter, r *http.Request, host int64) {
		if of := r.URL.Query().Get("host"); of != "" && of != strconv.FormatInt(host, 10) {
			reply(w, http.StatusForbidden, map[string]string{"error": "other_account"})
			return
		}
		next(w, r, host)
	}
}

// presets sends the built-in ones and the host's own. Those can have a warm-up question with its answer, so they are only for their host.
func (s *server) presets(w http.ResponseWriter, r *http.Request, host int64) {
	own, err := s.quizzes.Presets(r.Context(), host)
	if err != nil {
		refuse(w, "list presets", err)
		return
	}
	for i := range own {
		own[i] = usable(own[i])
	}
	reply(w, http.StatusOK, map[string]any{"builtin": settings.Presets, "own": own, "own_max": library.MaxPresets, "name_max": library.MaxPresetName})
}

// usable leaves out values that this version cannot use, so one of them never stands in the way of the rest.
func usable(p library.Preset) library.Preset {
	p.Values = settings.Usable(p.Values)
	return p
}

func (s *server) addPreset(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Name   string           `json:"name"`
		Values *settings.Values `json:"values"` // missing values must not look like the defaults
		ForNew bool             `json:"for_new"`
	}
	if !readContent(w, r, &ask, maxSettingsBody, maxSettingsValues) {
		return
	}
	if ask.Values == nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
		return
	}
	name, err := library.CleanPresetName(ask.Name)
	p := library.Preset{Name: name, ForNew: ask.ForNew}
	if err == nil {
		var problems []settings.Problem
		if p.Values, problems = settings.Merge(nil, *ask.Values); len(problems) > 0 {
			err = library.Refused{Problems: problems}
		}
	}
	if err == nil {
		p, err = s.quizzes.AddPreset(r.Context(), host, p)
	}
	if err != nil {
		refuse(w, "add a preset", err)
		return
	}
	reply(w, http.StatusCreated, usable(p))
}

// replacePreset gives a preset other values. Its name and mark stay.
func (s *server) replacePreset(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Values *settings.Values `json:"values"`
	}
	if !readContent(w, r, &ask, maxSettingsBody, maxSettingsValues) {
		return
	}
	if ask.Values == nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
		return
	}
	s.changePreset(w, r, host, library.PresetChange{Values: ask.Values})
}

// editPreset changes the name, the mark for new quizzes, or both.
func (s *server) editPreset(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Name   *string `json:"name"`
		ForNew *bool   `json:"for_new"`
	}
	if !readBody(w, r, &ask) {
		return
	}
	if ask.Name != nil {
		name, err := library.CleanPresetName(*ask.Name)
		if err != nil {
			refuse(w, "rename a preset", err)
			return
		}
		ask.Name = &name
	}
	s.changePreset(w, r, host, library.PresetChange{Name: ask.Name, ForNew: ask.ForNew})
}

func (s *server) changePreset(w http.ResponseWriter, r *http.Request, host int64, change library.PresetChange) {
	id, err := presetID(r)
	var p library.Preset
	if err == nil {
		p, err = s.quizzes.ChangePreset(r.Context(), host, id, change)
	}
	if err != nil {
		refuse(w, "change a preset", err)
		return
	}
	reply(w, http.StatusOK, usable(p))
}

func (s *server) deletePreset(w http.ResponseWriter, r *http.Request, host int64) {
	id, err := presetID(r)
	if err == nil {
		err = s.quizzes.DeletePreset(r.Context(), host, id)
	}
	if err != nil {
		refuse(w, "delete a preset", err)
		return
	}
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

func presetID(r *http.Request) (int64, error) {
	id, err := quizID(r)
	if err != nil {
		return 0, library.ErrNoPreset
	}
	return id, nil
}

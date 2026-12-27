package main

import (
	"log"
	"net/http"
	"strconv"

	"kuis/internal/game"
	"kuis/internal/library"
)

// Room for the questions of a full quiz, and for the names, ID numbers, and marks of a full server.
const maxReport = maxQuestionsBody + 1<<18

// listReports tells a page without a database so, because then there are never any.
func (s *server) listReports(w http.ResponseWriter, r *http.Request, host int64) {
	if s.reports == nil {
		reply(w, http.StatusOK, map[string]any{"database": false, "reports": []library.FinishedGame{}, "more": false})
		return
	}
	var before int64
	if text := r.URL.Query().Get("before"); text != "" {
		var err error
		if before, err = strconv.ParseInt(text, 10, 64); err != nil || before <= 0 {
			reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
			return
		}
	}
	list, err := s.reports.FinishedGames(r.Context(), host, before, library.ReportsPerPage+1)
	if err != nil {
		refuse(w, "list reports", err)
		return
	}
	more := len(list) > library.ReportsPerPage
	if more {
		list = list[:library.ReportsPerPage]
	}
	if list == nil {
		list = []library.FinishedGame{}
	}
	reply(w, http.StatusOK, map[string]any{"database": true, "reports": list, "more": more})
}

// report sends correct answers and ID numbers, so it is only for the host who opened the game, once it is finished.
func (s *server) report(w http.ResponseWriter, r *http.Request, host int64) {
	id, err := quizID(r)
	if err != nil || s.reports == nil {
		refuse(w, "read a report", library.ErrNoReport)
		return
	}
	saved, err := s.reports.FinishedGame(r.Context(), host, id)
	if err != nil {
		refuse(w, "read a report", err)
		return
	}
	report, err := game.NewReport(saved, s.imageBase())
	if err != nil {
		// Trying again does not help.
		log.Printf("the report of game %d cannot be made: %v", id, err)
		reply(w, http.StatusUnprocessableEntity, map[string]string{"error": "report_broken"})
		return
	}
	reply(w, http.StatusOK, report)
}

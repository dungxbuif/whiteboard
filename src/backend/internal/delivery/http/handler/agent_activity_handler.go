package handler

import (
	"devtool/internal/domain"
	"github.com/go-chi/chi/v5"
	"net/http"
	"strconv"
)

const defaultAgentActivityPageSize = 25
const maxAgentActivityPageSize = 50

func (h *AgentHandler) registerFeatureActivityRoutes(r chi.Router) {
	r.Get("/workspaces/{workspaceId}/activity", h.agentFeatureActivity)
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/feature-activity", h.agentFeatureActivity)
}

func (h *AgentHandler) agentFeatureActivity(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	limit := defaultAgentActivityPageSize
	// Invalid values reach the audited service boundary as an invalid page size.
	if values, ok := r.URL.Query()["limit"]; ok {
		limit = 0
		if len(values) == 1 {
			limit, err = strconv.Atoi(values[0])
			if err != nil {
				limit = 0
			}
		}
	}
	if limit > maxAgentActivityPageSize {
		limit = 0
	}
	cursor := r.URL.Query().Get("cursor")
	if len(r.URL.Query()["cursor"]) > 1 {
		limit = 0
	}
	var page domain.ActivityPage
	if chi.URLParam(r, "sceneId") != "" {
		page, err = h.agents.ListSceneFeatureActivity(r.Context(), agentPrincipal(r), ref, cursor, limit)
	} else {
		page, err = h.agents.ListWorkspaceActivity(r.Context(), agentPrincipal(r), ref.WorkspaceID, cursor, limit)
	}
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, page)
}

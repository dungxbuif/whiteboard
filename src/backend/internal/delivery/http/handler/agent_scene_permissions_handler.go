package handler

import (
	"encoding/json"
	"net/http"

	"devtool/internal/domain"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *AgentHandler) registerScenePermissionRoutes(r chi.Router) {
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/overrides", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		cursor, limit, err := agentPageInput(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		out, err := h.agents.ListSceneOverrides(r.Context(), agentPrincipal(r), ref, cursor, limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusOK, out)
	})
	r.Put("/workspaces/{workspaceId}/scenes/{sceneId}/overrides/{userId}", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		user, err := uuid.Parse(chi.URLParam(r, "userId"))
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in struct {
			Role json.RawMessage `json:"role"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		if len(in.Role) == 0 {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var role *domain.WorkspaceRole
		if string(in.Role) != "null" {
			var value domain.WorkspaceRole
			if err = json.Unmarshal(in.Role, &value); err != nil {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
			role = &value
		}
		out, err := h.agents.SetSceneOverride(r.Context(), agentPrincipal(r), ref, user, role)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusOK, out)
	})
}

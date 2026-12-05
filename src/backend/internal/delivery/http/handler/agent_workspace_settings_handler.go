package handler

import (
	"net/http"
	"strconv"

	"devtool/internal/domain"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *AgentHandler) registerWorkspaceSettingsRoutes(r chi.Router) {
	r.Put("/workspaces/{workspaceId}/name", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		var input struct {
			Name string `json:"name"`
		}
		if !decodeSharing(w, r, &input) {
			return
		}
		out, err := h.agents.RenameWorkspace(r.Context(), agentPrincipal(r), ref.WorkspaceID, input.Name)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusOK, out)
	})
	r.Put("/workspaces/{workspaceId}/policy", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		var input struct {
			RequestID        string                             `json:"requestId" validate:"required,uuid"`
			ExpectedRevision string                             `json:"expectedRevision" validate:"required"`
			Patch            domain.WorkspaceFeaturePolicyPatch `json:"patch"`
		}
		if !decodeSharing(w, r, &input) {
			return
		}
		requestID, requestError := uuid.Parse(input.RequestID)
		revision, revisionError := strconv.ParseInt(input.ExpectedRevision, 10, 64)
		if requestError != nil || requestID == uuid.Nil || revisionError != nil || revision < 1 || strconv.FormatInt(revision, 10) != input.ExpectedRevision || input.Patch.Empty() {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.UpdateWorkspacePolicy(r.Context(), agentPrincipal(r), ref.WorkspaceID, requestID, revision, input.Patch)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusOK, featurePolicyPayload(out))
	})
}

package handler

import (
	"net/http"

	"devtool/internal/domain"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *AgentHandler) registerInvitationRoutes(r chi.Router) {
	r.Get("/workspaces/{workspaceId}/invitations", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		cursor, limit, err := agentPageInput(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		out, err := h.agents.ListInvites(r.Context(), agentPrincipal(r), ref.WorkspaceID, cursor, limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusOK, out)
	})
	r.Post("/workspaces/{workspaceId}/invitations", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			Email string               `json:"email"`
			Role  domain.WorkspaceRole `json:"role"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		out, err := h.agents.CreateEmailInvite(r.Context(), agentPrincipal(r), ref.WorkspaceID, in.Email, in.Role)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusCreated, out)
	})
	r.Post("/workspaces/{workspaceId}/invitations/{inviteId}/revoke", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		id, err := uuid.Parse(chi.URLParam(r, "inviteId"))
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.RevokeInvite(r.Context(), agentPrincipal(r), ref.WorkspaceID, id)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, http.StatusOK, out)
	})
}

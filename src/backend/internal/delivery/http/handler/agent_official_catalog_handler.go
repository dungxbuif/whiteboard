package handler

import (
	"devtool/internal/domain"
	"net/http"
	"slices"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *AgentHandler) registerOfficialCatalogRoutes(r chi.Router) {
	r.Get("/workspaces/{workspaceId}/library-catalog", h.agentListCatalogLibraryItems)
	r.Post("/workspaces/{workspaceId}/library-catalog/install", h.agentInstallCatalogLibraryItem)
	r.Get("/workspaces/{workspaceId}/libraries", h.agentListWorkspaceLibraries)
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/library-insertions", h.agentInsertWorkspaceLibraryItem)
}

func (h *AgentHandler) agentInsertWorkspaceLibraryItem(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil || ref.SceneID == uuid.Nil {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	var in domain.LibraryInsertInput
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err = decodeLibraryRequest(w, r, &in); err != nil {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	out, err := h.agents.InsertWorkspaceLibraryItem(r.Context(), agentPrincipal(r), ref, in)
	if err != nil {
		agentError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, http.StatusOK, out)
}
func validAgentCatalogQuery(r *http.Request, allowed ...string) bool {
	for name, values := range r.URL.Query() {
		if !slices.Contains(allowed, name) || len(values) != 1 || values[0] == "" && name != "q" {
			return false
		}
	}
	return true
}

func (h *AgentHandler) agentListCatalogLibraryItems(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	offset, limit := 0, 50
	if raw := r.URL.Query().Get("offset"); raw != "" {
		offset, err = strconv.Atoi(raw)
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
	}
	if raw := r.URL.Query().Get("limit"); raw != "" {
		limit, err = strconv.Atoi(raw)
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
	}
	if !validAgentCatalogQuery(r, "offset", "limit") {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	out, err := h.agents.ListCatalogLibraryItems(r.Context(), agentPrincipal(r), ref.WorkspaceID, offset, limit)
	if err != nil {
		agentError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, http.StatusOK, out)
}
func (h *AgentHandler) agentInstallCatalogLibraryItem(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	var in domain.CatalogInstallInput
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err = decodeLibraryRequest(w, r, &in); err != nil {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	out, err := h.agents.InstallCatalogLibraryItem(r.Context(), agentPrincipal(r), ref.WorkspaceID, in)
	if err != nil {
		agentError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, http.StatusCreated, out)
}
func (h *AgentHandler) agentListWorkspaceLibraries(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		limit, err = strconv.Atoi(raw)
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
	}
	if !validAgentCatalogQuery(r, "q", "limit") {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	out, err := h.agents.ListWorkspaceLibraries(r.Context(), agentPrincipal(r), ref.WorkspaceID, r.URL.Query().Get("q"), limit)
	if err != nil {
		agentError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, http.StatusOK, out)
}

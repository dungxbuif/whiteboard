package handler

import (
	"devtool/internal/domain"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func (h *AgentHandler) registerCollectionRoutes(r chi.Router) {
	r.Post("/workspaces/{workspaceId}/collections", h.agentCreateCollection)
	r.Put("/workspaces/{workspaceId}/collections/{collectionId}", h.agentUpdateCollection)
	r.Delete("/workspaces/{workspaceId}/collections/{collectionId}", h.agentDeleteCollection)
	r.Post("/workspaces/{workspaceId}/collections/{collectionId}/scenes", h.agentAddCollectionScene)
	r.Delete("/workspaces/{workspaceId}/collections/{collectionId}/scenes/{sceneId}", h.agentRemoveCollectionScene)
	r.Put("/workspaces/{workspaceId}/collections/{collectionId}/order", h.agentReorderCollection)
}

func agentCollectionRef(r *http.Request) (uuid.UUID, uuid.UUID, error) {
	ref, err := agentRef(r)
	if err != nil || ref.WorkspaceID == uuid.Nil {
		return uuid.Nil, uuid.Nil, domain.ErrAgentInput
	}
	id, err := collectionID(r)
	if err != nil {
		return uuid.Nil, uuid.Nil, domain.ErrAgentInput
	}
	return ref.WorkspaceID, id, nil
}

func (h *AgentHandler) agentCreateCollection(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	var body struct {
		RequestID string `json:"requestId"`
		Name      string `json:"name"`
	}
	if err := decodeCollectionRequest(w, r, &body); err != nil {
		agentError(w, r, err)
		return
	}
	id, err := uuid.Parse(body.RequestID)
	if err != nil {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	out, err := h.agents.CreateCollection(r.Context(), agentPrincipal(r), ref.WorkspaceID, id, body.Name)
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusCreated, out)
}

func (h *AgentHandler) agentUpdateCollection(w http.ResponseWriter, r *http.Request) {
	workspaceID, id, err := agentCollectionRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	var body struct {
		RequestID        string `json:"requestId"`
		ExpectedRevision string `json:"expectedRevision"`
		Name             string `json:"name"`
	}
	if err := decodeCollectionRequest(w, r, &body); err != nil {
		agentError(w, r, err)
		return
	}
	requestID, revision, err := requestRevision(body.RequestID, body.ExpectedRevision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	out, err := h.agents.UpdateCollection(r.Context(), agentPrincipal(r), workspaceID, id, requestID, revision, body.Name)
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, out)
}

func (h *AgentHandler) agentDeleteCollection(w http.ResponseWriter, r *http.Request) {
	workspaceID, id, err := agentCollectionRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	var body struct {
		RequestID        string `json:"requestId"`
		ExpectedRevision string `json:"expectedRevision"`
	}
	if err := decodeCollectionRequest(w, r, &body); err != nil {
		agentError(w, r, err)
		return
	}
	requestID, revision, err := requestRevision(body.RequestID, body.ExpectedRevision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	out, err := h.agents.DeleteCollection(r.Context(), agentPrincipal(r), workspaceID, id, requestID, revision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, out)
}

func (h *AgentHandler) agentAddCollectionScene(w http.ResponseWriter, r *http.Request) {
	workspaceID, id, err := agentCollectionRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	var body struct {
		RequestID        string    `json:"requestId"`
		ExpectedRevision string    `json:"expectedRevision"`
		SceneID          uuid.UUID `json:"sceneId"`
	}
	if err := decodeCollectionRequest(w, r, &body); err != nil {
		agentError(w, r, err)
		return
	}
	requestID, revision, err := requestRevision(body.RequestID, body.ExpectedRevision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	out, err := h.agents.AddSceneToCollection(r.Context(), agentPrincipal(r), workspaceID, id, body.SceneID, requestID, revision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, out)
}

func (h *AgentHandler) agentRemoveCollectionScene(w http.ResponseWriter, r *http.Request) {
	workspaceID, id, err := agentCollectionRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	sceneID, err := uuid.Parse(chi.URLParam(r, "sceneId"))
	if err != nil {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	var body struct {
		RequestID        string `json:"requestId"`
		ExpectedRevision string `json:"expectedRevision"`
	}
	if err := decodeCollectionRequest(w, r, &body); err != nil {
		agentError(w, r, err)
		return
	}
	requestID, revision, err := requestRevision(body.RequestID, body.ExpectedRevision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	out, err := h.agents.RemoveSceneFromCollection(r.Context(), agentPrincipal(r), workspaceID, id, sceneID, requestID, revision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, out)
}

func (h *AgentHandler) agentReorderCollection(w http.ResponseWriter, r *http.Request) {
	workspaceID, id, err := agentCollectionRef(r)
	if err != nil {
		agentError(w, r, err)
		return
	}
	var body struct {
		RequestID        string      `json:"requestId"`
		ExpectedRevision string      `json:"expectedRevision"`
		SceneIDs         []uuid.UUID `json:"sceneIds"`
	}
	if err := decodeCollectionRequest(w, r, &body); err != nil {
		agentError(w, r, err)
		return
	}
	requestID, revision, err := requestRevision(body.RequestID, body.ExpectedRevision)
	if err != nil {
		agentError(w, r, err)
		return
	}
	out, err := h.agents.ReorderCollectionScenes(r.Context(), agentPrincipal(r), workspaceID, id, requestID, revision, body.SceneIDs)
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, out)
}

package handler

import (
	"context"
	"devtool/internal/delivery/http/middleware"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"errors"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"io"
	"net/http"
	"strconv"
	"strings"
)

type AgentHandler struct {
	agents       *usecase.AgentService
	rooms        domain.RoomService
	access       domain.AccessService
	bridge       *usecase.AgentBridge
	exportAssets *usecase.ExportAssets
}

func NewAgentHandler(a *usecase.AgentService, r domain.RoomService, access domain.AccessService) *AgentHandler {
	return &AgentHandler{agents: a, rooms: r, access: access}
}
func (h *AgentHandler) SetExportAssets(s *usecase.ExportAssets) { h.exportAssets = s }
func (h *AgentHandler) SetBridge(b *usecase.AgentBridge)        { h.bridge = b }
func agentError(w http.ResponseWriter, r *http.Request, e error) {
	var remote *domain.AgentCollabError
	var cleanup *domain.DuplicateCleanupError
	var uncertain *domain.DuplicateStateError
	switch {
	case errors.As(e, &remote):
		writeSharingError(w, r, remote.Status, remote.Code, "Collaboration request failed; retain original mutation")
	case errors.Is(e, domain.ErrAgentAuditCompletionUncertain):
		writeSharingError(w, r, 503, "AUDIT_COMPLETION_UNCERTAIN", "Operation may have completed; retain original mutation")
	case errors.Is(e, domain.ErrAssetConflict):
		writeSharingError(w, r, http.StatusConflict, "ASSET_CONFLICT", "File ID already has incompatible image metadata")
	case errors.Is(e, domain.ErrInvalidCapability):
		writeSharingError(w, r, 400, "INVALID_INPUT", "Invalid command")
	case errors.Is(e, domain.ErrAgentCredential):
		writeSharingError(w, r, 401, "UNAUTHENTICATED", "Invalid or revoked agent key")
	case errors.Is(e, domain.ErrAgentInput):
		writeSharingError(w, r, 400, "INVALID_INPUT", "Invalid agent request")
	case errors.Is(e, domain.ErrInvalidWorkspaceName), errors.Is(e, domain.ErrInvalidFeatureInput):
		writeSharingError(w, r, 400, "INVALID_INPUT", "Invalid workspace settings request")
	case errors.Is(e, domain.ErrInvitationInput):
		writeSharingError(w, r, 400, "INVALID_INPUT", "Invalid invitation request")
	case errors.Is(e, domain.ErrInvalidCollection):
		writeSharingError(w, r, 400, "INVALID_INPUT", "Invalid collection request")
	case errors.Is(e, domain.ErrInvalidLibrary):
		writeSharingError(w, r, 400, "INVALID_LIBRARY", "Invalid or unsupported library item")
	case errors.Is(e, domain.ErrLibraryNameConflict):
		writeSharingError(w, r, 409, "LIBRARY_NAME_CONFLICT", "Library name already exists")
	case errors.Is(e, domain.ErrRevisionConflict):
		writeSharingError(w, r, 409, "REVISION_CONFLICT", "Resource changed; reload and retry")
	case errors.Is(e, domain.ErrCollectionNameConflict):
		writeSharingError(w, r, 409, "COLLECTION_NAME_CONFLICT", "Collection name already exists")
	case errors.Is(e, domain.ErrFeatureDisabled):
		writeSharingError(w, r, 403, "FEATURE_DISABLED", "Workspace feature is disabled")
	case errors.Is(e, domain.ErrRequestIDReused):
		writeSharingError(w, r, 409, "REQUEST_ID_REUSED", "Request ID already used with different input")
	case errors.Is(e, domain.ErrAgentProjection):
		writeSharingError(w, r, 413, "PROJECTION_TOO_LARGE", "Agent projection exceeds its limit; request a smaller page")
	case errors.Is(e, domain.ErrAgentDuplicateInProgress):
		writeSharingError(w, r, 409, "DUPLICATE_IN_PROGRESS", "Duplicate request is still running; retry the same request later")
	case errors.Is(e, domain.ErrAgentDuplicateRepair):
		writeSharingError(w, r, 503, "DUPLICATE_REPAIR_REQUIRED", "Duplicate request needs operator reconciliation")
	case errors.Is(e, domain.ErrInvalidVersionInput):
		writeSharingError(w, r, 400, "INVALID_INPUT", "Invalid scene duplicate source")
	case errors.As(e, &cleanup), errors.As(e, &uncertain):
		writeSharingError(w, r, 503, "DUPLICATE_STATE_UNCERTAIN", "Duplicate request needs reconciliation; retry the same request ID")
	default:
		middleware.WriteAccessError(w, r, e)
	}
}
func (h *AgentHandler) management(r *http.Request) (uuid.UUID, uuid.UUID, error) {
	u, ok := middleware.UserIDFromContext(r.Context())
	if !ok {
		return uuid.Nil, uuid.Nil, domain.ErrAccessDenied
	}
	w, e := h.access.ResolveWorkspaceID(r.Context(), chi.URLParam(r, "id"))
	return u, w, e
}
func (h *AgentHandler) Create(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Scopes   []string    `json:"scopes"`
		SceneIDs []uuid.UUID `json:"sceneIds"`
	}
	if !decodeSharing(w, r, &in) {
		return
	}
	u, id, e := h.management(r)
	if e != nil {
		agentError(w, r, e)
		return
	}
	out, e := h.agents.CreateAgentKey(r.Context(), u, in.Scopes, domain.AgentTargets{WorkspaceID: id, SceneIDs: in.SceneIDs})
	if e != nil {
		agentError(w, r, e)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, 201, out)
}
func (h *AgentHandler) List(w http.ResponseWriter, r *http.Request) {
	u, id, e := h.management(r)
	if e != nil {
		agentError(w, r, e)
		return
	}
	out, e := h.agents.ListKeys(r.Context(), u, id)
	if e != nil {
		agentError(w, r, e)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, 200, out)
}
func (h *AgentHandler) Revoke(w http.ResponseWriter, r *http.Request) {
	u, id, e := h.management(r)
	if e != nil {
		agentError(w, r, e)
		return
	}
	key, e := uuid.Parse(chi.URLParam(r, "keyId"))
	if e != nil {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	if e = h.agents.RevokeKey(r.Context(), u, id, key); e != nil {
		agentError(w, r, e)
		return
	}
	w.WriteHeader(204)
}

type agentContextKey struct{}

func agentPrincipal(r *http.Request) domain.Principal {
	return r.Context().Value(agentContextKey{}).(domain.Principal)
}
func (h *AgentHandler) Authenticate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(r.Header.Get("Authorization"), " ")
		if len(parts) != 2 || parts[0] != "Bearer" {
			agentError(w, r, domain.ErrAgentCredential)
			return
		}
		p, e := h.agents.AuthenticateAgent(r.Context(), parts[1])
		if e != nil {
			agentError(w, r, e)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), agentContextKey{}, p)))
	})
}
func agentPageInput(r *http.Request) (string, int, error) {
	limit := 50
	var e error
	if raw := r.URL.Query().Get("limit"); raw != "" {
		limit, e = strconv.Atoi(raw)
	}
	if e != nil || limit < 1 || limit > 50 {
		return "", 0, domain.ErrAgentInput
	}
	return r.URL.Query().Get("cursor"), limit, nil
}
func agentRef(r *http.Request) (domain.SceneRef, error) {
	w, e := uuid.Parse(chi.URLParam(r, "workspaceId"))
	if e != nil {
		return domain.SceneRef{}, domain.ErrAgentInput
	}
	id := uuid.Nil
	if raw := chi.URLParam(r, "sceneId"); raw != "" {
		id, e = uuid.Parse(raw)
		if e != nil {
			return domain.SceneRef{}, domain.ErrAgentInput
		}
	}
	return domain.SceneRef{WorkspaceID: w, SceneID: id}, nil
}
func agentFolderRef(r *http.Request) (uuid.UUID, uuid.UUID, error) {
	ref, err := agentRef(r)
	if err != nil || ref.WorkspaceID == uuid.Nil {
		return uuid.Nil, uuid.Nil, domain.ErrAgentInput
	}
	id, err := uuid.Parse(chi.URLParam(r, "folderId"))
	if err != nil || id == uuid.Nil {
		return uuid.Nil, uuid.Nil, domain.ErrAgentInput
	}
	return ref.WorkspaceID, id, nil
}
func (h *AgentHandler) Routes() http.Handler {
	r := chi.NewRouter()
	r.Use(agentCorrelation, h.Authenticate)
	h.registerFeatureActivityRoutes(r)
	h.registerImageUploadRoutes(r)
	h.registerCollectionRoutes(r)
	h.registerOfficialCatalogRoutes(r)
	h.registerInvitationRoutes(r)
	h.registerScenePermissionRoutes(r)
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/share-links", func(w http.ResponseWriter, r *http.Request) {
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
		out, err := h.agents.ListShareLinks(r.Context(), agentPrincipal(r), ref, cursor, limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/share-links", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in agentCreateShareLinkRequest
		if !decodeAgentCreateShareLink(w, r, &in) {
			return
		}
		out, err := h.agents.CreateShareLink(r.Context(), agentPrincipal(r), strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), ref, in.RequestID, domain.CreateShareLink{Access: in.Access, AllowComments: in.AllowComments, Password: in.Password, ExpiresAt: in.ExpiresAt})
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 201, out)
	})
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/share-links/{linkId}/revoke", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		id, parseErr := uuid.Parse(chi.URLParam(r, "linkId"))
		if err != nil || ref.SceneID == uuid.Nil || parseErr != nil || id == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.RevokeShareLink(r.Context(), agentPrincipal(r), ref, id)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/auth", func(w http.ResponseWriter, r *http.Request) {
		p := agentPrincipal(r)
		writeJSONResponse(w, 200, map[string]string{"principalId": p.ID, "keyId": p.GrantID})
	})
	r.Get("/workspaces", func(w http.ResponseWriter, r *http.Request) {
		c, n, e := agentPageInput(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.agents.ListWorkspaces(r.Context(), agentPrincipal(r), c, n)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.agents.GetWorkspace(r.Context(), agentPrincipal(r), ref.WorkspaceID)
		if e != nil {
			agentError(w, r, e)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/policy", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.agents.GetWorkspacePolicy(r.Context(), agentPrincipal(r), ref.WorkspaceID)
		if e != nil {
			agentError(w, r, e)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, 200, featurePolicyPayload(out))
	})
	h.registerWorkspaceSettingsRoutes(r)
	r.Get("/workspaces/{workspaceId}/members", func(w http.ResponseWriter, r *http.Request) {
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
		out, err := h.agents.ListWorkspaceMembers(r.Context(), agentPrincipal(r), ref.WorkspaceID, cursor, limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/members/{userId}/role", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		userID, err := uuid.Parse(chi.URLParam(r, "userId"))
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in struct {
			Role domain.WorkspaceRole `json:"role"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		out, err := h.agents.SetWorkspaceMemberRole(r.Context(), agentPrincipal(r), ref.WorkspaceID, userID, in.Role)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/members/{userId}/remove", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		userID, err := uuid.Parse(chi.URLParam(r, "userId"))
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.RemoveWorkspaceMember(r.Context(), agentPrincipal(r), ref.WorkspaceID, userID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/collections", func(w http.ResponseWriter, r *http.Request) {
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
		out, err := h.agents.ListCollections(r.Context(), agentPrincipal(r), ref.WorkspaceID, cursor, limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/collections/{collectionId}", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		id, err := uuid.Parse(chi.URLParam(r, "collectionId"))
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.GetCollection(r.Context(), agentPrincipal(r), ref.WorkspaceID, id)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/folders", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		c, n, e := agentPageInput(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.agents.ListFolders(r.Context(), agentPrincipal(r), ref.WorkspaceID, c, n)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/trashed-folders", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.WorkspaceID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		cursor, limit, err := agentPageInput(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		out, err := h.agents.ListTrashedFolders(r.Context(), agentPrincipal(r), ref.WorkspaceID, cursor, limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/folders", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.WorkspaceID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in struct {
			RequestID string          `json:"requestId"`
			Name      string          `json:"name"`
			ParentID  json.RawMessage `json:"parentId"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		requestID, err := uuid.Parse(in.RequestID)
		if err != nil || requestID == uuid.Nil || requestID.String() != in.RequestID || in.ParentID == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var parent *uuid.UUID
		if string(in.ParentID) != "null" {
			var id uuid.UUID
			if err = json.Unmarshal(in.ParentID, &id); err != nil || id == uuid.Nil {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
			parent = &id
		}
		out, err := h.agents.CreateFolder(r.Context(), agentPrincipal(r), ref.WorkspaceID, requestID, in.Name, parent)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 201, out)
	})
	r.Post("/workspaces/{workspaceId}/folders/{folderId}/trash", func(w http.ResponseWriter, r *http.Request) {
		workspaceID, folderID, err := agentFolderRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		out, err := h.agents.TrashFolder(r.Context(), agentPrincipal(r), workspaceID, folderID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/folders/{folderId}/restore", func(w http.ResponseWriter, r *http.Request) {
		workspaceID, folderID, err := agentFolderRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		out, err := h.agents.RestoreFolder(r.Context(), agentPrincipal(r), workspaceID, folderID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/folders/{folderId}/name", func(w http.ResponseWriter, r *http.Request) {
		workspaceID, folderID, err := agentFolderRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			Name string `json:"name"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		out, err := h.agents.RenameFolder(r.Context(), agentPrincipal(r), workspaceID, folderID, in.Name)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/folders/{folderId}/parent", func(w http.ResponseWriter, r *http.Request) {
		workspaceID, folderID, err := agentFolderRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			ParentID json.RawMessage `json:"parentId"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		if in.ParentID == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var parent *uuid.UUID
		if string(in.ParentID) != "null" {
			var id uuid.UUID
			if err = json.Unmarshal(in.ParentID, &id); err != nil || id == uuid.Nil {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
			parent = &id
		}
		out, err := h.agents.MoveFolder(r.Context(), agentPrincipal(r), workspaceID, folderID, parent)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/folders/{folderId}/star", func(w http.ResponseWriter, r *http.Request) {
		workspaceID, folderID, err := agentFolderRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			IsStarred *bool `json:"isStarred"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		if in.IsStarred == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.SetFolderStar(r.Context(), agentPrincipal(r), workspaceID, folderID, *in.IsStarred)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/duplicate", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in struct {
			RequestID uuid.UUID       `json:"requestId"`
			Title     string          `json:"title"`
			FolderID  json.RawMessage `json:"folderId"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		if in.RequestID == uuid.Nil || in.FolderID == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var folderID *uuid.UUID
		if string(in.FolderID) != "null" {
			var id uuid.UUID
			if err = json.Unmarshal(in.FolderID, &id); err != nil || id == uuid.Nil {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
			folderID = &id
		}
		out, err := h.agents.DuplicateScene(r.Context(), agentPrincipal(r), ref, in.RequestID, in.Title, folderID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/scenes", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		c, n, e := agentPageInput(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.agents.ListScenes(r.Context(), agentPrincipal(r), ref.WorkspaceID, c, n)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/scene-search", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		c, n, e := agentPageInput(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.agents.SearchScenes(r.Context(), agentPrincipal(r), ref.WorkspaceID, r.URL.Query().Get("query"), c, n)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/trashed-scenes", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		c, n, e := agentPageInput(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.agents.ListTrashedScenes(r.Context(), agentPrincipal(r), ref.WorkspaceID, c, n)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/scenes", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		var in struct {
			Title string `json:"title"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		out, e := h.agents.CreateScene(r.Context(), agentPrincipal(r), ref.WorkspaceID, in.Title)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 201, out)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		if h.bridge == nil {
			writeSharingError(w, r, 503, "UNAVAILABLE", "Durable scene service unavailable")
			return
		}
		out, e := h.bridge.Projection(r.Context(), agentPrincipal(r), ref, false)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/content-search", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		if h.bridge == nil {
			writeSharingError(w, r, 503, "UNAVAILABLE", "Durable scene service unavailable")
			return
		}
		params := r.URL.Query()
		for key := range params {
			if key != "query" && key != "type" && key != "frameId" && key != "cursor" && key != "limit" || len(params[key]) != 1 && key != "type" {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
		}
		limit := 25
		if params.Has("limit") {
			limit, err = strconv.Atoi(params.Get("limit"))
			if err != nil {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
		}
		out, err := h.bridge.SearchContent(r.Context(), agentPrincipal(r), ref, usecase.AgentSearchContentInput{
			Query: params.Get("query"), Types: params["type"], FrameID: params.Get("frameId"), Cursor: params.Get("cursor"), Limit: limit,
		})
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/scenes/{sceneId}/folder", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in struct {
			FolderID json.RawMessage `json:"folderId"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		if in.FolderID == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var folderID *uuid.UUID
		if string(in.FolderID) != "null" {
			var id uuid.UUID
			if e = json.Unmarshal(in.FolderID, &id); e != nil || id == uuid.Nil {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
			folderID = &id
		}
		out, e := h.agents.MoveScene(r.Context(), agentPrincipal(r), ref, folderID)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/scenes/{sceneId}/title", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in struct {
			Title string `json:"title"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		out, e := h.agents.RenameScene(r.Context(), agentPrincipal(r), ref, in.Title)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/scenes/{sceneId}/star", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		var in struct {
			IsStarred *bool `json:"isStarred"`
		}
		if !decodeSharing(w, r, &in) {
			return
		}
		if in.IsStarred == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, e := h.agents.SetSceneStar(r.Context(), agentPrincipal(r), ref, *in.IsStarred)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/scenes/{sceneId}/trash", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, e := h.agents.TrashScene(r.Context(), agentPrincipal(r), ref)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put("/workspaces/{workspaceId}/scenes/{sceneId}/restore", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, e := h.agents.RestoreScene(r.Context(), agentPrincipal(r), ref)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/commands", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		if h.bridge == nil {
			writeSharingError(w, r, 503, "UNAVAILABLE", "Durable scene service unavailable")
			return
		}
		var in usecase.AgentCommandInput
		r.Body = http.MaxBytesReader(w, r.Body, 1500000)
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, e := h.bridge.Commands(r.Context(), agentPrincipal(r), ref, in)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/activity", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		if h.bridge == nil {
			writeSharingError(w, r, 503, "UNAVAILABLE", "Durable scene service unavailable")
			return
		}
		cursor, limit, e := agentPageInput(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.bridge.Activity(r.Context(), agentPrincipal(r), ref, cursor, limit)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/versions", h.CreateSceneVersion)
	r.Patch("/workspaces/{workspaceId}/scenes/{sceneId}/versions/{versionId}", h.UpdateSceneVersion)
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/versions/{versionId}/restore", h.RestoreSceneVersion)
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/versions", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		if err != nil || ref.SceneID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		for key, values := range r.URL.Query() {
			if (key != "cursor" && key != "limit") || len(values) != 1 {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
		}
		cursor, limit, err := agentPageInput(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		if !r.URL.Query().Has("limit") {
			limit = 20
		}
		page, err := h.agents.ListSceneVersions(r.Context(), agentPrincipal(r), ref, cursor, limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, http.StatusOK, page)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/versions/{versionId}", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		versionID, parseErr := uuid.Parse(chi.URLParam(r, "versionId"))
		if err != nil || ref.SceneID == uuid.Nil || parseErr != nil || versionID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		version, err := h.agents.GetSceneVersion(r.Context(), agentPrincipal(r), ref, versionID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(http.StatusOK)
		encoder := json.NewEncoder(w)
		encoder.SetEscapeHTML(false)
		_ = encoder.Encode(version)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/versions/{versionId}/diff", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		versionID, parseErr := uuid.Parse(chi.URLParam(r, "versionId"))
		if err != nil || ref.SceneID == uuid.Nil || parseErr != nil || versionID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		for key, values := range r.URL.Query() {
			if (key != "againstSequence" && key != "cursor" && key != "limit") || len(values) != 1 {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
		}
		limit := 20
		if raw := r.URL.Query().Get("limit"); raw != "" {
			limit, err = strconv.Atoi(raw)
			if err != nil {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
		}
		page, err := h.agents.DiffSceneVersion(r.Context(), agentPrincipal(r), ref, versionID, r.URL.Query().Get("againstSequence"), r.URL.Query().Get("cursor"), limit)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, http.StatusOK, page)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/versions/{versionId}/authority", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		versionID, parseErr := uuid.Parse(chi.URLParam(r, "versionId"))
		if err != nil || ref.SceneID == uuid.Nil || parseErr != nil || versionID == uuid.Nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		hash, err := h.agents.CheckSceneVersion(r.Context(), agentPrincipal(r), ref, versionID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		writeJSONResponse(w, http.StatusOK, map[string]string{"hash": hash})
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/versions/{versionId}/assets/{fileId}", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentRef(r)
		versionID, parseErr := uuid.Parse(chi.URLParam(r, "versionId"))
		fileID := chi.URLParam(r, "fileId")
		if err != nil || ref.SceneID == uuid.Nil || parseErr != nil || versionID == uuid.Nil || fileID == "" || len(fileID) > 128 || len(r.URL.Query()) != 0 {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		asset, err := h.agents.GetSceneVersionAsset(r.Context(), agentPrincipal(r), ref, versionID, fileID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		w.Header().Set("Content-Type", asset.MimeType)
		w.Header().Set("Content-Length", strconv.Itoa(len(asset.Bytes)))
		w.Header().Set("X-Asset-SHA256", asset.SHA256)
		w.Header().Set("X-Version-Hash", asset.VersionHash)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(asset.Bytes)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/export-projection", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		if h.bridge == nil {
			writeSharingError(w, r, 503, "UNAVAILABLE", "Durable scene service unavailable")
			return
		}
		out, e := h.bridge.Projection(r.Context(), agentPrincipal(r), ref, true)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/layout-projection", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		if h.bridge == nil {
			writeSharingError(w, r, 503, "UNAVAILABLE", "Durable scene service unavailable")
			return
		}
		out, e := h.bridge.LayoutProjection(r.Context(), agentPrincipal(r), ref)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Get("/workspaces/{workspaceId}/scenes/{sceneId}/export-assets/{fileId}", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		if h.exportAssets == nil {
			writeSharingError(w, r, 503, "UNAVAILABLE", "Export assets unavailable")
			return
		}
		out, e := h.agents.RunAuditedRemoteOperation(r.Context(), agentPrincipal(r), "export_scene", ref, func(ctx domain.Context) (any, error) {
			return h.exportAssets.Get(ctx, agentPrincipal(r), ref, chi.URLParam(r, "fileId"), r.URL.Query().Get("assetId"))
		})
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/room-token", func(w http.ResponseWriter, r *http.Request) {
		ref, e := agentRef(r)
		if e != nil {
			agentError(w, r, e)
			return
		}
		out, e := h.rooms.MintRoomToken(r.Context(), agentPrincipal(r), ref)
		if e != nil {
			agentError(w, r, e)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	h.registerCommentRoutes(r)
	return r
}

// The caller may correlate an event but cannot supply its principal or result.
func agentCorrelation(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := uuid.New()
		if raw := r.Header.Get("X-Agent-Call-ID"); raw != "" {
			parsed, e := uuid.Parse(raw)
			if e != nil || parsed == uuid.Nil || parsed.String() != raw {
				agentError(w, r, domain.ErrAgentInput)
				return
			}
			id = parsed
		}
		w.Header().Set("X-Agent-Call-ID", id.String())
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), domain.AgentAuditCorrelationKey{}, id)))
	})
}

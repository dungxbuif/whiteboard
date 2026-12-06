package handler

import (
	"devtool/internal/domain"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
	"io"
	"net/http"
	"time"
)

const agentImageRequestMaxBytes = 4096

type agentImageUploadRequest struct {
	FileID   string `json:"fileId" validate:"required,max=128"`
	MimeType string `json:"mimeType" validate:"required,oneof=image/png image/jpeg image/gif image/webp"`
	ByteSize int64  `json:"byteSize" validate:"gt=0,lte=10485760"`
	SHA256   string `json:"sha256" validate:"required,len=64,hexadecimal,lowercase"`
	Width    *int   `json:"width,omitempty" validate:"omitempty,min=1,max=32768"`
	Height   *int   `json:"height,omitempty" validate:"omitempty,min=1,max=32768"`
}

type agentImageUploadResponse struct {
	AssetID   uuid.UUID         `json:"assetId"`
	AttemptID *uuid.UUID        `json:"attemptId,omitempty"`
	UploadURL string            `json:"uploadUrl,omitempty"`
	Headers   map[string]string `json:"headers,omitempty"`
	ExpiresAt time.Time         `json:"expiresAt"`
	Ready     bool              `json:"ready"`
}

func decodeAgentImage(w http.ResponseWriter, r *http.Request, body any) bool {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, agentImageRequestMaxBytes))
	decoder.DisallowUnknownFields()
	if decoder.Decode(body) != nil || decoder.Decode(new(any)) != io.EOF || validator.New().Struct(body) != nil {
		agentError(w, r, domain.ErrInvalidCapability)
		return false
	}
	return true
}

func (h *AgentHandler) registerImageUploadRoutes(r chi.Router) {
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/image-uploads", h.RequestImageUpload)
	r.Post("/workspaces/{workspaceId}/scenes/{sceneId}/image-uploads/finalize", h.FinalizeImageUpload)
}
func (h *AgentHandler) RequestImageUpload(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil || ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil || len(r.URL.Query()) != 0 {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	var body agentImageUploadRequest
	if !decodeAgentImage(w, r, &body) {
		return
	}
	result, err := h.agents.RequestImageUpload(r.Context(), agentPrincipal(r), ref, domain.AssetUploadRequest{FileID: body.FileID, MimeType: body.MimeType, ByteSize: body.ByteSize, SHA256: &body.SHA256, Width: body.Width, Height: body.Height})
	if err != nil {
		agentError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, http.StatusOK, agentImageUploadResponse{AssetID: result.AssetID, AttemptID: result.AttemptID, UploadURL: result.UploadUrl, Headers: result.Headers, ExpiresAt: result.ExpiresAt, Ready: result.Ready})
}
func (h *AgentHandler) FinalizeImageUpload(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil || ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil || len(r.URL.Query()) != 0 {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	var body domain.AssetFinalizeRequest
	if !decodeAgentImage(w, r, &body) {
		return
	}
	result, err := h.agents.FinalizeImageUpload(r.Context(), agentPrincipal(r), ref, body)
	if err != nil {
		agentError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, http.StatusOK, result)
}

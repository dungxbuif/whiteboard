package handler

import (
	"devtool/internal/domain"
	"encoding/json"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
	"io"
	"net/http"
)

type agentCreateVersionRequest struct {
	RequestID        uuid.UUID       `json:"requestId" validate:"required"`
	ExpectedSequence string          `json:"expectedSequence" validate:"required"`
	Label            *string         `json:"label,omitempty" validate:"omitempty,min=1,max=255"`
	Pinned           json.RawMessage `json:"pinned"`
}

func (h *AgentHandler) CreateSceneVersion(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	if err != nil || ref.SceneID == uuid.Nil || len(r.URL.Query()) != 0 {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	var body agentCreateVersionRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, versionRequestMaxBytes))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&body) != nil || decoder.Decode(new(any)) != io.EOF || validator.New().Struct(body) != nil {
		agentError(w, r, domain.ErrInvalidVersionInput)
		return
	}
	var pinned bool
	if len(body.Pinned) > 0 {
		if string(body.Pinned) != "true" && string(body.Pinned) != "false" {
			agentError(w, r, domain.ErrInvalidVersionInput)
			return
		}
		pinned = string(body.Pinned) == "true"
	}
	version, err := h.agents.CreateSceneVersion(r.Context(), agentPrincipal(r), ref, domain.CreateVersionInput{RequestID: body.RequestID, ExpectedSequence: body.ExpectedSequence, Label: body.Label, Pinned: pinned})
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusCreated, version)
}

package handler

import (
	"devtool/internal/domain"
	"encoding/json"
	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
	"io"
	"net/http"
	"strconv"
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

type agentVersionMetadataRequest struct {
	RequestID        uuid.UUID       `json:"requestId" validate:"required"`
	ExpectedRevision string          `json:"expectedRevision" validate:"required"`
	Label            json.RawMessage `json:"label"`
	Pinned           json.RawMessage `json:"pinned"`
}

func (h *AgentHandler) UpdateSceneVersion(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	id, idErr := uuid.Parse(chi.URLParam(r, "versionId"))
	if err != nil || ref.SceneID == uuid.Nil || idErr != nil || id == uuid.Nil || len(r.URL.Query()) != 0 {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	var body agentVersionMetadataRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, versionRequestMaxBytes))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&body) != nil || decoder.Decode(new(any)) != io.EOF || validator.New().Struct(body) != nil {
		agentError(w, r, domain.ErrInvalidVersionInput)
		return
	}
	revision, err := strconv.ParseInt(body.ExpectedRevision, 10, 64)
	if err != nil || revision < 1 || strconv.FormatInt(revision, 10) != body.ExpectedRevision {
		agentError(w, r, domain.ErrInvalidVersionInput)
		return
	}
	input := domain.VersionMetadataInput{RequestID: body.RequestID, ExpectedRevision: revision}
	if len(body.Label) > 0 {
		var label string
		if string(body.Label) == "null" || json.Unmarshal(body.Label, &label) != nil {
			agentError(w, r, domain.ErrInvalidVersionInput)
			return
		}
		input.Label = &label
	}
	if len(body.Pinned) > 0 {
		if string(body.Pinned) != "true" && string(body.Pinned) != "false" {
			agentError(w, r, domain.ErrInvalidVersionInput)
			return
		}
		pinned := string(body.Pinned) == "true"
		input.Pinned = &pinned
	}
	version, err := h.agents.UpdateSceneVersion(r.Context(), agentPrincipal(r), ref, id, input)
	if err != nil {
		agentError(w, r, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, version)
}

type agentRestoreVersionRequest struct {
	RequestID        string `json:"requestId" validate:"required,uuid4"`
	ExpectedSequence string `json:"expectedSequence" validate:"required"`
}

func (h *AgentHandler) RestoreSceneVersion(w http.ResponseWriter, r *http.Request) {
	ref, err := agentRef(r)
	versionID := chi.URLParam(r, "versionId")
	validate := validator.New()
	if err != nil || ref.SceneID == uuid.Nil || len(r.URL.Query()) != 0 || validate.Var(versionID, "required,uuid4") != nil {
		agentError(w, r, domain.ErrAgentInput)
		return
	}
	var body agentRestoreVersionRequest
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, versionRequestMaxBytes))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&body) != nil || decoder.Decode(new(any)) != io.EOF || validate.Struct(body) != nil || !validHTTPSequence(body.ExpectedSequence) {
		agentError(w, r, domain.ErrInvalidVersionInput)
		return
	}
	id, _ := uuid.Parse(versionID)
	requestID, _ := uuid.Parse(body.RequestID)
	result, err := h.agents.RestoreSceneVersion(r.Context(), agentPrincipal(r), ref, domain.RestoreVersionInput{VersionID: id, RequestID: requestID, ExpectedSequence: body.ExpectedSequence})
	if err != nil {
		agentError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSONResponse(w, http.StatusOK, result)
}

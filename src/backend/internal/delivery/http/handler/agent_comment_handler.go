package handler

import (
	"devtool/internal/domain"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
)

func agentCommentRef(r *http.Request) (domain.SceneRef, error) {
	ref, err := agentRef(r)
	if err != nil || ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil {
		return domain.SceneRef{}, domain.ErrAgentInput
	}
	return ref, nil
}

func agentCommentID(r *http.Request, key string) (uuid.UUID, error) {
	id, err := uuid.Parse(chi.URLParam(r, key))
	if err != nil || id == uuid.Nil {
		return uuid.Nil, domain.ErrAgentInput
	}
	return id, nil
}

func agentCommentBody(w http.ResponseWriter, r *http.Request, out any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, commentRequestMaxBytes))
	d.DisallowUnknownFields()
	if err := d.Decode(out); err != nil {
		agentError(w, r, domain.ErrAgentInput)
		return false
	}
	var extra any
	if err := d.Decode(&extra); err != io.EOF {
		agentError(w, r, domain.ErrAgentInput)
		return false
	}
	return true
}

func agentCommentError(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, domain.ErrRequestIDReused) || errors.Is(err, domain.ErrRevisionConflict) ||
		errors.Is(err, domain.ErrCommentRateLimited) || errors.Is(err, domain.ErrFeatureDisabled) ||
		errors.Is(err, domain.ErrInvalidCommentInput) {
		writeCommentError(w, r, err)
		return
	}
	agentError(w, r, err)
}

func agentCommentRequestID(raw string) (uuid.UUID, error) {
	id, err := uuid.Parse(raw)
	if err != nil || id == uuid.Nil || id.String() != raw {
		return uuid.Nil, domain.ErrAgentInput
	}
	return id, nil
}

func (h *AgentHandler) registerCommentRoutes(r chi.Router) {
	base := "/workspaces/{workspaceId}/scenes/{sceneId}/comment-threads"
	r.Get(base, func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentCommentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		cursor, limit, err := agentPageInput(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		page, err := h.agents.ListCommentThreads(r.Context(), agentPrincipal(r), ref, cursor, limit)
		if err != nil {
			agentCommentError(w, r, err)
			return
		}
		items := make([]commentThreadResponse, len(page.Items))
		for i, thread := range page.Items {
			items[i] = threadPayload(thread)
		}
		writeJSONResponse(w, 200, map[string]any{"items": items, "nextCursor": page.NextCursor})
	})
	r.Post(base, func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentCommentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			RequestID string                `json:"requestId"`
			Anchor    *domain.CommentAnchor `json:"anchor"`
			Body      string                `json:"body"`
		}
		if !agentCommentBody(w, r, &in) {
			return
		}
		id, err := agentCommentRequestID(in.RequestID)
		if err != nil || in.Anchor == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.CreateCommentThread(r.Context(), agentPrincipal(r), ref, domain.CreateThreadInput{RequestID: id, Anchor: *in.Anchor, Body: in.Body})
		if err != nil {
			agentCommentError(w, r, err)
			return
		}
		writeJSONResponse(w, 201, threadPayload(out))
	})
	r.Get(base+"/{threadId}", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentCommentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		id, err := agentCommentID(r, "threadId")
		if err != nil {
			agentError(w, r, err)
			return
		}
		cursor, limit, err := agentPageInput(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		out, err := h.agents.GetCommentThread(r.Context(), agentPrincipal(r), ref, id, cursor, limit)
		if err != nil {
			agentCommentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, threadPayload(out))
	})
	r.Post(base+"/{threadId}/replies", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentCommentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		threadID, err := agentCommentID(r, "threadId")
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			RequestID string `json:"requestId"`
			Body      string `json:"body"`
		}
		if !agentCommentBody(w, r, &in) {
			return
		}
		id, err := agentCommentRequestID(in.RequestID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		out, err := h.agents.ReplyCommentThread(r.Context(), agentPrincipal(r), ref, threadID, domain.ReplyInput{RequestID: id, Body: in.Body})
		if err != nil {
			agentCommentError(w, r, err)
			return
		}
		writeJSONResponse(w, 201, commentPayload(out))
	})
	r.Put(base+"/{threadId}/messages/{messageId}", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentCommentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		threadID, err := agentCommentID(r, "threadId")
		if err != nil {
			agentError(w, r, err)
			return
		}
		messageID, err := agentCommentID(r, "messageId")
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			RequestID        string `json:"requestId"`
			ExpectedRevision string `json:"expectedRevision"`
			Body             string `json:"body"`
		}
		if !agentCommentBody(w, r, &in) {
			return
		}
		id, err := agentCommentRequestID(in.RequestID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		revision, err := parseCommentRevision(in.ExpectedRevision)
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.EditCommentMessage(r.Context(), agentPrincipal(r), ref, threadID, messageID, domain.CommentEditInput{RequestID: id, ExpectedRevision: revision, Body: in.Body})
		if err != nil {
			agentCommentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, commentPayload(out))
	})
	r.Post(base+"/{threadId}/messages/{messageId}/delete", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentCommentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		threadID, err := agentCommentID(r, "threadId")
		if err != nil {
			agentError(w, r, err)
			return
		}
		messageID, err := agentCommentID(r, "messageId")
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			RequestID        string `json:"requestId"`
			ExpectedRevision string `json:"expectedRevision"`
		}
		if !agentCommentBody(w, r, &in) {
			return
		}
		id, err := agentCommentRequestID(in.RequestID)
		if err != nil {
			agentError(w, r, err)
			return
		}
		revision, err := parseCommentRevision(in.ExpectedRevision)
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.DeleteCommentMessage(r.Context(), agentPrincipal(r), ref, threadID, messageID, domain.RevisionInput{RequestID: id, ExpectedRevision: revision})
		if err != nil {
			agentCommentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, out)
	})
	r.Put(base+"/{threadId}/resolved", func(w http.ResponseWriter, r *http.Request) {
		ref, err := agentCommentRef(r)
		if err != nil {
			agentError(w, r, err)
			return
		}
		threadID, err := agentCommentID(r, "threadId")
		if err != nil {
			agentError(w, r, err)
			return
		}
		var in struct {
			RequestID        string `json:"requestId"`
			ExpectedRevision string `json:"expectedRevision"`
			Resolved         *bool  `json:"resolved"`
		}
		if !agentCommentBody(w, r, &in) {
			return
		}
		id, err := agentCommentRequestID(in.RequestID)
		if err != nil || in.Resolved == nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		revision, err := parseCommentRevision(in.ExpectedRevision)
		if err != nil {
			agentError(w, r, domain.ErrAgentInput)
			return
		}
		out, err := h.agents.SetCommentThreadResolved(r.Context(), agentPrincipal(r), ref, threadID, domain.ThreadEditInput{RequestID: id, ExpectedRevision: revision, Resolved: in.Resolved})
		if err != nil {
			agentCommentError(w, r, err)
			return
		}
		writeJSONResponse(w, 200, threadPayload(out))
	})
}

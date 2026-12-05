package usecase

import (
	"devtool/internal/domain"
	"encoding/json"
	"slices"

	"github.com/google/uuid"
)

func boundedCommentProjection(value any) error {
	encoded, err := json.Marshal(value)
	if err != nil {
		return err
	}
	if len(encoded) > 240*1024 {
		return domain.ErrAgentProjection
	}
	return nil
}

func (s *AgentService) commentAuthority(ctx domain.Context, p domain.Principal, ref domain.SceneRef, scope string) error {
	if s.comments == nil || ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil {
		return domain.ErrAgentInput
	}
	k, err := s.key(ctx, p, ref.WorkspaceID, scope)
	if err != nil {
		return err
	}
	if len(k.SceneIDs) > 0 && !slices.Contains(k.SceneIDs, ref.SceneID) {
		return domain.ErrInaccessible
	}
	checker, ok := s.access.(interface {
		RequireAgentScope(domain.Context, domain.Principal, domain.SceneRef, string) error
	})
	if !ok {
		return domain.ErrAccessDenied
	}
	return checker.RequireAgentScope(ctx, p, ref, scope)
}

func (s *AgentService) ListCommentThreads(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.CommentPage, error) {
	return auditedAgentResult(s, ctx, p, "list_comment_threads", ref, func(ctx domain.Context) (domain.CommentPage, error) {
		if err := s.commentAuthority(ctx, p, ref, domain.ScopeCommentRead); err != nil {
			return domain.CommentPage{}, err
		}
		summaries, ok := s.comments.(domain.CommentSummaryUsecase)
		if !ok {
			return domain.CommentPage{}, domain.ErrAccessDenied
		}
		page, err := summaries.ListSummaries(ctx, p, ref, cursor, limit)
		if err != nil {
			return page, err
		}
		if err := boundedCommentProjection(page); err != nil {
			return domain.CommentPage{}, err
		}
		return page, nil
	})
}
func (s *AgentService) GetCommentThread(ctx domain.Context, p domain.Principal, ref domain.SceneRef, id uuid.UUID, cursor string, limit int) (domain.CommentThread, error) {
	return auditedAgentResult(s, ctx, p, "get_comment_thread", ref, func(ctx domain.Context) (domain.CommentThread, error) {
		if err := s.commentAuthority(ctx, p, ref, domain.ScopeCommentRead); err != nil {
			return domain.CommentThread{}, err
		}
		thread, err := s.comments.GetThread(ctx, p, ref, id, cursor, limit)
		if err != nil {
			return thread, err
		}
		if err := boundedCommentProjection(thread); err != nil {
			return domain.CommentThread{}, err
		}
		return thread, nil
	})
}
func (s *AgentService) CreateCommentThread(ctx domain.Context, p domain.Principal, ref domain.SceneRef, in domain.CreateThreadInput) (domain.CommentThread, error) {
	return auditedAgentResult(s, ctx, p, "create_comment_thread", ref, func(ctx domain.Context) (domain.CommentThread, error) {
		if err := s.commentAuthority(ctx, p, ref, domain.ScopeCommentWrite); err != nil {
			return domain.CommentThread{}, err
		}
		return s.comments.CreateThread(ctx, p, ref, in)
	})
}
func (s *AgentService) ReplyCommentThread(ctx domain.Context, p domain.Principal, ref domain.SceneRef, id uuid.UUID, in domain.ReplyInput) (domain.Comment, error) {
	return auditedAgentResult(s, ctx, p, "reply_comment_thread", ref, func(ctx domain.Context) (domain.Comment, error) {
		if err := s.commentAuthority(ctx, p, ref, domain.ScopeCommentWrite); err != nil {
			return domain.Comment{}, err
		}
		return s.comments.Reply(ctx, p, ref, id, in)
	})
}
func (s *AgentService) EditCommentMessage(ctx domain.Context, p domain.Principal, ref domain.SceneRef, threadID, messageID uuid.UUID, in domain.CommentEditInput) (domain.Comment, error) {
	return auditedAgentResult(s, ctx, p, "edit_comment_message", ref, func(ctx domain.Context) (domain.Comment, error) {
		if err := s.commentAuthority(ctx, p, ref, domain.ScopeCommentWrite); err != nil {
			return domain.Comment{}, err
		}
		return s.comments.UpdateMessage(ctx, p, ref, threadID, messageID, in)
	})
}
func (s *AgentService) DeleteCommentMessage(ctx domain.Context, p domain.Principal, ref domain.SceneRef, threadID, messageID uuid.UUID, in domain.RevisionInput) (map[string]bool, error) {
	return auditedAgentResult(s, ctx, p, "delete_comment_message", ref, func(ctx domain.Context) (map[string]bool, error) {
		if err := s.commentAuthority(ctx, p, ref, domain.ScopeCommentWrite); err != nil {
			return nil, err
		}
		if err := s.comments.DeleteMessage(ctx, p, ref, threadID, messageID, in); err != nil {
			return nil, err
		}
		return map[string]bool{"deleted": true}, nil
	})
}
func (s *AgentService) SetCommentThreadResolved(ctx domain.Context, p domain.Principal, ref domain.SceneRef, threadID uuid.UUID, in domain.ThreadEditInput) (domain.CommentThread, error) {
	return auditedAgentResult(s, ctx, p, "set_comment_thread_resolved", ref, func(ctx domain.Context) (domain.CommentThread, error) {
		if err := s.commentAuthority(ctx, p, ref, domain.ScopeCommentWrite); err != nil {
			return domain.CommentThread{}, err
		}
		return s.comments.UpdateThread(ctx, p, ref, threadID, in)
	})
}

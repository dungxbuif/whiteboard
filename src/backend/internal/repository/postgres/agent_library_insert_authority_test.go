package postgres

import (
	"context"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"errors"
	"testing"

	"github.com/google/uuid"
)

func TestAgentLibraryInsertGrantRechecksOwnerAndPolicy(t *testing.T) {
	db, _, owner, _, workspaceID := catalogFixture(t)
	access, err := usecase.NewAccessService(NewAccessRepository(db))
	if err != nil {
		t.Fatal(err)
	}
	agents := usecase.NewAgentService(NewAgentRepository(db), access)
	sceneID := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Agent library target')", sceneID, workspaceID)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{domain.ScopeLibraryInsert}, domain.AgentTargets{WorkspaceID: workspaceID, SceneIDs: []uuid.UUID{sceneID}})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := agents.AuthenticateAgent(context.Background(), key.Key)
	if err != nil {
		t.Fatal(err)
	}
	ref := domain.SceneRef{WorkspaceID: workspaceID, SceneID: sceneID}
	if err := access.RequireAgentScope(context.Background(), principal, ref, domain.ScopeLibraryInsert); err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=false WHERE workspace_id=?", workspaceID)
	if err := access.RequireAgentScope(context.Background(), principal, ref, domain.ScopeLibraryInsert); !errors.Is(err, domain.ErrFeatureDisabled) {
		t.Fatalf("disabled policy: %v", err)
	}
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=?", workspaceID)
	mustExec(t, db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", workspaceID, owner)
	if err := access.RequireAgentScope(context.Background(), principal, ref, domain.ScopeLibraryInsert); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("demoted owner: %v", err)
	}
}

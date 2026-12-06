package postgres

import (
	"context"
	"devtool/internal/domain"
	"testing"

	"github.com/google/uuid"
)

func TestLibrarySceneSequenceRequiresCurrentEditAndReadsDurableSequence(t *testing.T) {
	db, libraries, owner, member, workspace := catalogFixture(t)
	scene := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,writer_mode) VALUES (?,?,'Sequence fixture','v2')", scene, workspace)
	ref := domain.SceneRef{WorkspaceID: workspace, SceneID: scene}
	current, err := libraries.SceneSequence(context.Background(), domain.UserPrincipal(owner), ref)
	if err != nil || current != "0" {
		t.Fatalf("empty sequence=%q err=%v", current, err)
	}
	mustExec(t, db, "INSERT INTO collab_documents(scene_id,workspace_id,document_id,sequence,snapshot_sequence,snapshot,legacy_content,legacy_content_version) VALUES (?,?,?,?,0,?,'{}'::jsonb,0)", scene, workspace, uuid.New(), 7, []byte{0})
	current, err = libraries.SceneSequence(context.Background(), domain.UserPrincipal(owner), ref)
	if err != nil || current != "7" {
		t.Fatalf("durable sequence=%q err=%v", current, err)
	}
	mustExec(t, db, "UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id=?", workspace, member)
	if _, err = libraries.SceneSequence(context.Background(), domain.UserPrincipal(member), ref); err == nil {
		t.Fatal("viewer read insertion sequence")
	}
	if _, err = libraries.SceneSequence(context.Background(), domain.UserPrincipal(owner), domain.SceneRef{WorkspaceID: uuid.New(), SceneID: scene}); err == nil {
		t.Fatal("foreign workspace read insertion sequence")
	}
}

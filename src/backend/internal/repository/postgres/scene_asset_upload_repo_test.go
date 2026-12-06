package postgres

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"devtool/internal/domain"
	"github.com/google/uuid"
)

func TestSceneAssetUploadAttemptPublication(t *testing.T) {
	db := accessTestDB(t, 58)
	owner, _, workspace := accessFixture(t, db)
	scene := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,content) VALUES (?,?,'Upload','{}')", scene, workspace)
	ref := domain.SceneRef{WorkspaceID: workspace, SceneID: scene}
	principal := domain.UserPrincipal(owner)
	file := "image-upload"
	asset := domain.SceneAsset{ID: uuid.New(), WorkspaceID: workspace, SceneID: &scene, UploadedBy: &owner, UploadedPrincipalID: principal.ID, UploadedPrincipalType: string(principal.Kind), AssetKind: domain.SceneAssetKindExcalidrawFile, FileID: &file, StorageBucket: "assets", StorageKey: "reserved/" + uuid.NewString(), MimeType: "image/png", ByteSize: 100, ObjectState: domain.SceneAssetStaging}
	repo := NewSceneAssetRepository(db).(domain.SceneAssetUploadRepository)
	first := domain.SceneAssetUploadAttempt{ID: uuid.New(), WorkspaceID: workspace, SceneID: scene, AssetID: asset.ID, FileID: file, PrincipalType: string(principal.Kind), PrincipalID: principal.ID, StagingBucket: "assets", StagingKey: "staging/" + uuid.NewString(), ExpectedMimeType: asset.MimeType, ExpectedByteSize: asset.ByteSize, GrantExpiresAt: time.Now().Add(time.Minute), Status: domain.SceneAssetStaging}
	if err := repo.CreateUploadAttempt(context.Background(), asset, first); err != nil {
		t.Fatal(err)
	}
	second := first
	second.ID, second.StagingKey = uuid.New(), "staging/"+uuid.NewString()
	if err := repo.CreateUploadAttempt(context.Background(), asset, second); err != nil {
		t.Fatal(err)
	}
	if _, _, err := repo.FindUploadAttempt(context.Background(), ref, domain.UserPrincipal(uuid.New()), first.ID); !errors.Is(err, domain.ErrInaccessible) {
		t.Fatalf("foreign principal read attempt: %v", err)
	}
	loaded, row, err := repo.FindUploadAttempt(context.Background(), ref, principal, first.ID)
	if err != nil || loaded.StagingKey != first.StagingKey || row.ID != asset.ID {
		t.Fatalf("attempt=%+v row=%+v err=%v", loaded, row, err)
	}
	hash := strings.Repeat("a", 64)
	verifiedAt := time.Now().UTC()
	candidate := domain.SceneAssetCopyCandidate{ID: uuid.New(), AttemptID: first.ID, StorageBucket: "assets", StorageKey: "final/" + first.ID.String()}
	if err := repo.BeginCopyCandidate(context.Background(), first, candidate); err != nil {
		t.Fatal(err)
	}
	stale := candidate
	candidate = domain.SceneAssetCopyCandidate{ID: uuid.New(), AttemptID: first.ID, StorageBucket: "assets", StorageKey: "final/" + uuid.NewString()}
	if err := repo.BeginCopyCandidate(context.Background(), first, candidate); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.PublishUploadAttempt(context.Background(), first, stale, hash, 7, 11, verifiedAt); !errors.Is(err, domain.ErrAssetConflict) {
		t.Fatalf("superseded copy published: %v", err)
	}
	published, err := repo.PublishUploadAttempt(context.Background(), first, candidate, hash, 7, 11, verifiedAt)
	if err != nil || published.ObjectState != domain.SceneAssetReady || published.ObjectSHA256 == nil || *published.ObjectSHA256 != hash {
		t.Fatalf("published=%+v err=%v", published, err)
	}
	if _, err := repo.PublishUploadAttempt(context.Background(), second, domain.SceneAssetCopyCandidate{ID: uuid.New(), AttemptID: second.ID, StorageBucket: "assets", StorageKey: "final/second"}, hash, 7, 11, verifiedAt); !errors.Is(err, domain.ErrAssetConflict) {
		t.Fatalf("competing attempt replaced ready object: %v", err)
	}
	if err := repo.CreateUploadAttempt(context.Background(), asset, domain.SceneAssetUploadAttempt{ID: uuid.New(), WorkspaceID: workspace, SceneID: scene, AssetID: asset.ID, FileID: file, PrincipalType: string(principal.Kind), PrincipalID: principal.ID, StagingBucket: "assets", StagingKey: "staging/late", ExpectedMimeType: asset.MimeType, ExpectedByteSize: asset.ByteSize, GrantExpiresAt: time.Now().Add(time.Minute), Status: domain.SceneAssetStaging}); !errors.Is(err, domain.ErrAssetConflict) {
		t.Fatalf("ready asset accepted another signed upload: %v", err)
	}
	var state string
	if err := db.Table("scene_asset_copy_candidates").Select("state").Where("id=?", stale.ID).Scan(&state).Error; err != nil || state != domain.SceneAssetCandidateGarbage {
		t.Fatalf("stale candidate state=%q err=%v", state, err)
	}
}

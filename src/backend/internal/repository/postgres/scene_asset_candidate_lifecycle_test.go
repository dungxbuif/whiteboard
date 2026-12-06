package postgres

import (
	"context"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

type lifecycleObjects struct {
	domain.S3Repository
	keys map[string]bool
	fail bool
}

func (s *lifecycleObjects) Delete(_ domain.Context, bucket, key string) error {
	if s.fail {
		return errors.New("delete unavailable")
	}
	delete(s.keys, bucket+"/"+key)
	return nil
}

func TestAssetCandidateCleanupNeverDeletesPublishedObject(t *testing.T) {
	db := accessTestDB(t, 58)
	owner, _, workspace := accessFixture(t, db)
	scene := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,content) VALUES (?,?,'Candidate cleanup','{}')", scene, workspace)
	principal := domain.UserPrincipal(owner)
	repo := NewSceneAssetRepository(db).(domain.SceneAssetUploadRepository)
	objects := &lifecycleObjects{keys: map[string]bool{}}
	service := usecase.NewAssetUsecase(NewSceneRepository(db), NewSceneAssetRepository(db), objects, "assets", time.Minute)
	create := func(file string) (domain.SceneAssetUploadAttempt, domain.SceneAssetCopyCandidate) {
		asset := domain.SceneAsset{ID: uuid.New(), WorkspaceID: workspace, SceneID: &scene, UploadedPrincipalID: principal.ID, UploadedPrincipalType: string(principal.Kind), AssetKind: domain.SceneAssetKindExcalidrawFile, FileID: &file, StorageBucket: "assets", StorageKey: "reserved/" + uuid.NewString(), MimeType: "image/png", ByteSize: 100, ObjectState: domain.SceneAssetStaging}
		attempt := domain.SceneAssetUploadAttempt{ID: uuid.New(), WorkspaceID: workspace, SceneID: scene, AssetID: asset.ID, FileID: file, PrincipalType: string(principal.Kind), PrincipalID: principal.ID, StagingBucket: "assets", StagingKey: "staging/" + uuid.NewString(), ExpectedMimeType: "image/png", ExpectedByteSize: 100, GrantExpiresAt: time.Now().Add(-time.Hour), Status: domain.SceneAssetStaging}
		if err := repo.CreateUploadAttempt(context.Background(), asset, attempt); err != nil {
			t.Fatal(err)
		}
		candidate := domain.SceneAssetCopyCandidate{ID: uuid.New(), AttemptID: attempt.ID, StorageBucket: "assets", StorageKey: "final/" + uuid.NewString()}
		if err := repo.BeginCopyCandidate(context.Background(), attempt, candidate); err != nil {
			t.Fatal(err)
		}
		objects.keys["assets/"+attempt.StagingKey] = true
		objects.keys["assets/"+candidate.StorageKey] = true
		return attempt, candidate
	}
	ready, published := create("ready-file")
	if _, err := repo.PublishUploadAttempt(context.Background(), ready, published, strings.Repeat("a", 64), 7, 11, time.Now().UTC()); err != nil {
		t.Fatal(err)
	}
	stale, garbage := create("garbage-file")
	crashed, abandoned := create("crashed-file")
	mustExec(t, db, "UPDATE scene_asset_copy_candidates SET updated_at=clock_timestamp()-interval '11 minutes' WHERE id=?", abandoned.ID)
	if err := repo.MarkCopyCandidateGarbage(context.Background(), garbage.ID); err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, "UPDATE scene_asset_copy_candidates SET updated_at=clock_timestamp()-interval '11 minutes' WHERE id=?", garbage.ID)
	objects.fail = true
	result, err := service.SweepAssetObjects(context.Background(), 10)
	if err != nil || result.Failed < 1 || !objects.keys["assets/"+garbage.StorageKey] {
		t.Fatalf("failed delete was lost: %+v %v", result, err)
	}
	var abandonedState string
	if err := db.Table("scene_asset_copy_candidates").Select("state").Where("id=?", abandoned.ID).Scan(&abandonedState).Error; err != nil || abandonedState != domain.SceneAssetCandidateGarbage {
		t.Fatalf("crashed copy was not retired: state=%q err=%v", abandonedState, err)
	}
	if !objects.keys["assets/"+abandoned.StorageKey] || !objects.keys["assets/"+crashed.StagingKey] {
		t.Fatal("crashed copy or staging deleted before the cleanup grace")
	}
	objects.fail = false
	result, err = service.SweepAssetObjects(context.Background(), 10)
	if err != nil || result.CandidatesDeleted != 1 || result.StagingDeleted != 3 {
		t.Fatalf("cleanup=%+v err=%v", result, err)
	}
	mustExec(t, db, "UPDATE scene_asset_copy_candidates SET updated_at=clock_timestamp()-interval '11 minutes' WHERE id=?", abandoned.ID)
	result, err = service.SweepAssetObjects(context.Background(), 10)
	if err != nil || result.CandidatesDeleted != 1 || objects.keys["assets/"+abandoned.StorageKey] {
		t.Fatalf("abandoned copy was not deleted: %+v %v", result, err)
	}
	if !objects.keys["assets/"+published.StorageKey] || objects.keys["assets/"+garbage.StorageKey] || objects.keys["assets/"+ready.StagingKey] || objects.keys["assets/"+stale.StagingKey] {
		t.Fatal("published final or expired staging cleanup wrong")
	}
	var publishedState, garbageState string
	if err := db.Table("scene_asset_copy_candidates").Select("state").Where("id=?", published.ID).Scan(&publishedState).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Table("scene_asset_copy_candidates").Select("state").Where("id=?", garbage.ID).Scan(&garbageState).Error; err != nil {
		t.Fatal(err)
	}
	if publishedState != domain.SceneAssetCandidatePublished || garbageState != domain.SceneAssetCandidateDeleted {
		t.Fatalf("states published=%q garbage=%q", publishedState, garbageState)
	}
	if err := repo.BeginCopyCandidate(context.Background(), stale, domain.SceneAssetCopyCandidate{ID: uuid.New(), AttemptID: stale.ID, StorageBucket: "assets", StorageKey: "final/late"}); !errors.Is(err, domain.ErrAssetConflict) {
		t.Fatalf("retired staging accepted retry: %v", err)
	}
	down, err := readAssetMigration("000058_scene_asset_candidate_lifecycle.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(down).Error; err == nil {
		t.Fatal("candidate data rollback unexpectedly succeeded")
	}
}

func readAssetMigration(name string) (string, error) {
	data, err := os.ReadFile("../../../migrations/" + name)
	return string(data), err
}

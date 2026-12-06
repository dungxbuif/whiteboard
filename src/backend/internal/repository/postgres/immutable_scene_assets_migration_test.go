package postgres

import (
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestImmutableSceneAssetsMigration(t *testing.T) {
	db := accessTestDB(t, 56)
	owner, _, workspace := accessFixture(t, db)
	scene, asset, attempt := uuid.New(), uuid.New(), uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,content) VALUES (?,?,'Immutable test','{}')", scene, workspace)
	mustExec(t, db, `INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_by,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size)
		VALUES (?,?,?,? ,?,'user','excalidraw_file','image-1','asset-test','final/one','image/png',4)`, asset, workspace, scene, owner, owner.String())
	var state string
	if err := db.Raw("SELECT object_state FROM scene_assets WHERE id=?", asset).Scan(&state).Error; err != nil || state != "legacy" {
		t.Fatalf("old rows must default to legacy: state=%q err=%v", state, err)
	}
	if err := db.Exec("UPDATE scene_assets SET object_state='ready' WHERE id=?", asset).Error; err == nil {
		t.Fatal("ready asset without verified hash was accepted")
	}
	mustExec(t, db, "UPDATE scene_assets SET object_state='staging' WHERE id=?", asset)
	mustExec(t, db, `INSERT INTO scene_asset_upload_attempts(id,workspace_id,scene_id,asset_id,file_id,principal_type,principal_id,staging_bucket,staging_key,expected_mime_type,expected_byte_size,grant_expires_at)
		VALUES (?,?,?,?,'image-1','user',?,'asset-test','staging/one','image/png',4,?)`, attempt, workspace, scene, asset, owner.String(), time.Now().Add(time.Minute))
	if err := db.Exec(`INSERT INTO scene_asset_upload_attempts(id,workspace_id,scene_id,asset_id,file_id,principal_type,principal_id,staging_bucket,staging_key,expected_mime_type,expected_byte_size,grant_expires_at)
		VALUES (?,?,?,?,'image-1','user',?,'asset-test','staging/one','image/png',4,?)`, uuid.New(), workspace, scene, asset, owner.String(), time.Now().Add(time.Minute)).Error; err == nil {
		t.Fatal("duplicate staging key was accepted")
	}
	digest := strings.Repeat("a", 64)
	mustExec(t, db, "UPDATE scene_assets SET object_state='ready',object_sha256=?,verified_at=clock_timestamp() WHERE id=?", digest, asset)
	mustExec(t, db, "UPDATE scene_asset_upload_attempts SET status='ready',object_sha256=?,verified_at=clock_timestamp() WHERE id=?", digest, attempt)
	if err := db.Exec("UPDATE scene_asset_upload_attempts SET staging_key='staging/changed' WHERE id=?", attempt).Error; err == nil {
		t.Fatal("ready upload receipt mutation was accepted")
	}
	for _, query := range []string{
		"UPDATE scene_assets SET storage_key='final/rewritten' WHERE id=?",
		"UPDATE scene_assets SET object_sha256=repeat('b',64) WHERE id=?",
		"UPDATE scene_assets SET object_state='repair' WHERE id=?",
		"UPDATE scene_assets SET byte_size=5 WHERE id=?",
	} {
		if err := db.Exec(query, asset).Error; err == nil {
			t.Fatalf("ready identity mutation was accepted: %s", query)
		}
	}
	// A view URL refresh remains legal after publication.
	mustExec(t, db, "UPDATE scene_assets SET presigned_url='https://example.test/view' WHERE id=?", asset)
	down, err := os.ReadFile("../../../migrations/000056_immutable_scene_assets.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(string(down)).Error; err == nil {
		t.Fatal("data-losing down migration was accepted")
	}
}

func TestImmutableSceneAssetsMigrationDownBeforeUse(t *testing.T) {
	db := accessTestDB(t, 56)
	down, err := os.ReadFile("../../../migrations/000056_immutable_scene_assets.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(string(down)).Error; err != nil {
		t.Fatalf("unused migration must roll back: %v", err)
	}
	var count int64
	if err := db.Raw("SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='scene_assets' AND column_name='object_state'").Scan(&count).Error; err != nil || count != 0 {
		t.Fatalf("object_state remains after rollback: count=%d err=%v", count, err)
	}
}

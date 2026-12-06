package postgres

import (
	"bytes"
	"context"
	"crypto/sha256"
	"devtool/internal/domain"
	"encoding/hex"
	"encoding/json"
	"errors"
	pg "gorm.io/driver/postgres"
	"gorm.io/gorm"
	"image"
	"image/color"
	"image/png"
	"net/url"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

type libraryCopyStub struct {
	calls, deletes int
	deleteErr      error
	mu             sync.Mutex
	data           []byte
	readErr        error
	readLimit      int64
}

func (s *libraryCopyStub) CopyObject(domain.Context, string, string, string, string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls++
	return nil
}
func libraryPNG() []byte {
	var b bytes.Buffer
	img := image.NewNRGBA(image.Rect(0, 0, 2, 1))
	img.SetNRGBA(0, 0, color.NRGBA{R: 255, A: 255})
	if err := png.Encode(&b, img); err != nil {
		panic(err)
	}
	return b.Bytes()
}

func (s *libraryCopyStub) ReadExportObject(_ domain.Context, _, _ string, limit int64) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.readLimit = limit
	if s.readErr != nil {
		return nil, s.readErr
	}
	if s.data != nil {
		return append([]byte(nil), s.data...), nil
	}
	return libraryPNG(), nil
}

func (s *libraryCopyStub) Delete(domain.Context, string, string) error {
	s.deletes++
	return s.deleteErr
}

func TestSceneCopyStagesImageAndRewritesReferences(t *testing.T) {
	db := accessTestDB(t, 999)
	owner, _, workspace := accessFixture(t, db)
	source, target, asset, requestID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	for index, scene := range []uuid.UUID{source, target} {
		if err := db.Exec(`INSERT INTO scenes(id,workspace_id,title,content,created_by) VALUES(?,?,?,?::jsonb,?)`, scene, workspace, "Scene "+string(rune('A'+index)), `{"elements":[],"appState":{},"files":{}}`, owner).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Exec("UPDATE scenes SET pending_duplicate=TRUE, deleted_at=NOW() WHERE id=?", target).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(`INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_by,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size) VALUES(?,?,?,?,?,'user','excalidraw_file','image','bucket','source','image/png',?)`, asset, workspace, source, owner, owner.String(), len(libraryPNG())).Error; err != nil {
		t.Fatal(err)
	}
	// Older descriptors may omit assetId even though a scene-scoped row exists.
	content := json.RawMessage(`{"elements":[{"id":"shape","type":"image","fileId":"image"}],"appState":{},"files":{"image":{"id":"image","mimeType":"image/png"}}}`)
	copier := &libraryCopyStub{}
	stager := NewLibraryAssetStager(db, copier, time.Hour)
	updated, err := stager.StageSceneCopy(context.Background(), domain.UserPrincipal(owner), domain.SceneRef{WorkspaceID: workspace, SceneID: source}, domain.SceneRef{WorkspaceID: workspace, SceneID: target}, requestID, content)
	if err != nil {
		t.Fatal(err)
	}
	var result struct {
		Elements []struct {
			FileID string `json:"fileId"`
		} `json:"elements"`
		Files map[string]struct {
			ID      string    `json:"id"`
			AssetID uuid.UUID `json:"assetId"`
		} `json:"files"`
	}
	if err := json.Unmarshal(updated, &result); err != nil {
		t.Fatal(err)
	}
	newFile := result.Elements[0].FileID
	if newFile == "image" || result.Files[newFile].ID != newFile || result.Files[newFile].AssetID == asset || copier.calls != 1 {
		t.Fatalf("file=%s content=%s copies=%d", newFile, updated, copier.calls)
	}
	var count int64
	db.Table("scene_assets").Where("workspace_id=? AND scene_id=? AND id=? AND file_id=?", workspace, target, result.Files[newFile].AssetID, newFile).Count(&count)
	if count != 1 {
		t.Fatalf("target asset rows=%d", count)
	}
	copier.deleteErr = errors.New("storage unavailable")
	claimed, err := NewSceneRepository(db).ClaimDuplicateCleanup(context.Background(), workspace, target)
	if err != nil || !claimed {
		t.Fatalf("cleanup claim=%v err=%v", claimed, err)
	}
	if err := stager.CleanupSceneCopy(context.Background(), domain.SceneRef{WorkspaceID: workspace, SceneID: target}, requestID); err == nil {
		t.Fatal("expected object cleanup failure")
	}
	db.Table("scene_assets").Where("workspace_id=? AND scene_id=?", workspace, target).Count(&count)
	if count != 1 {
		t.Fatalf("copied row removed before object cleanup: %d", count)
	}
	copier.deleteErr = nil
	if err := stager.CleanupSceneCopy(context.Background(), domain.SceneRef{WorkspaceID: workspace, SceneID: target}, requestID); err != nil {
		t.Fatal(err)
	}
	db.Table("scene_assets").Where("workspace_id=? AND scene_id=?", workspace, target).Count(&count)
	if count != 0 || copier.deletes != 2 {
		t.Fatalf("target rows=%d object deletions=%d", count, copier.deletes)
	}
}

func TestSceneCopyRejectsInlineFileWithoutSceneAsset(t *testing.T) {
	db := accessTestDB(t, 999)
	owner, _, workspace := accessFixture(t, db)
	source, target := uuid.New(), uuid.New()
	for index, scene := range []uuid.UUID{source, target} {
		mustExec(t, db, `INSERT INTO scenes(id,workspace_id,title,content,created_by) VALUES(?,?,?,?::jsonb,?)`, scene, workspace, "Inline "+string(rune('A'+index)), `{"elements":[],"appState":{},"files":{}}`, owner)
	}
	content := json.RawMessage(`{"elements":[{"id":"image","type":"image","fileId":"file"}],"appState":{},"files":{"file":{"id":"file","mimeType":"image/png","dataURL":"data:image/png;base64,AAAA"}}}`)
	stager := NewLibraryAssetStager(db, &libraryCopyStub{}, time.Hour)
	if _, err := stager.StageSceneCopy(context.Background(), domain.UserPrincipal(owner), domain.SceneRef{WorkspaceID: workspace, SceneID: source}, domain.SceneRef{WorkspaceID: workspace, SceneID: target}, uuid.New(), content); !errors.Is(err, domain.ErrInvalidLibrary) {
		t.Fatalf("copy must reject image without scene-scoped asset: %v", err)
	}
}

func TestSceneCopyRejectsNonFileOrMismatchedMimeAsset(t *testing.T) {
	for _, tc := range []struct {
		name, kind, assetMime string
		directID              bool
	}{
		{name: "thumbnail lookup", kind: "scene_thumbnail", assetMime: "image/png"},
		{name: "thumbnail direct id", kind: "scene_thumbnail", assetMime: "image/png", directID: true},
		{name: "wrong MIME direct id", kind: "excalidraw_file", assetMime: "image/jpeg", directID: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := accessTestDB(t, 999)
			owner, _, workspace := accessFixture(t, db)
			source, target, asset := uuid.New(), uuid.New(), uuid.New()
			for index, scene := range []uuid.UUID{source, target} {
				mustExec(t, db, `INSERT INTO scenes(id,workspace_id,title,content,created_by) VALUES(?,?,?,?::jsonb,?)`, scene, workspace, "Asset "+string(rune('A'+index)), `{"elements":[],"appState":{},"files":{}}`, owner)
			}
			mustExec(t, db, `INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_by,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size) VALUES(?,?,?,?,?,'user',?,?,?,?,?,7)`, asset, workspace, source, owner, owner.String(), tc.kind, "file", "bucket", "source", tc.assetMime)
			assetField := ""
			if tc.directID {
				assetField = `,"assetId":"` + asset.String() + `"`
			}
			content := json.RawMessage(`{"elements":[],"appState":{},"files":{"file":{"id":"file","mimeType":"image/png","created":1` + assetField + `}}}`)
			copier := &libraryCopyStub{}
			stager := NewLibraryAssetStager(db, copier, time.Hour)
			if _, err := stager.StageSceneCopy(context.Background(), domain.UserPrincipal(owner), domain.SceneRef{WorkspaceID: workspace, SceneID: source}, domain.SceneRef{WorkspaceID: workspace, SceneID: target}, uuid.New(), content); !errors.Is(err, domain.ErrInvalidLibrary) || copier.calls != 0 {
				t.Fatalf("wrong source asset copied: err=%v objectCopies=%d", err, copier.calls)
			}
		})
	}
}

func TestLibraryAssetPinRaceStagesOneIdempotentTarget(t *testing.T) {
	db := accessTestDB(t, 999)
	owner, _, workspace := accessFixture(t, db)
	source, target, asset, requestID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	for index, scene := range []uuid.UUID{source, target} {
		if err := db.Exec(`INSERT INTO scenes(id,workspace_id,title,content,created_by) VALUES(?,?,?,?::jsonb,?)`, scene, workspace, "Scene "+string(rune('A'+index)), `{"elements":[],"appState":{},"files":{}}`, owner).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Exec(`INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_by,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size) VALUES(?,?,?,?,?,'user','excalidraw_file','old','bucket','source','image/png',?)`, asset, workspace, source, owner, owner.String(), len(libraryPNG())).Error; err != nil {
		t.Fatal(err)
	}
	copier := &libraryCopyStub{}
	stager := NewLibraryAssetStager(db, copier, time.Hour)
	pin := domain.LibraryAssetPin{SourceSceneID: source, AssetID: asset, FileID: "old"}
	ref := domain.SceneRef{WorkspaceID: workspace, SceneID: target}
	principal := domain.UserPrincipal(owner)
	first, err := stager.Stage(context.Background(), principal, ref, requestID, []domain.LibraryAssetPin{pin})
	if err != nil {
		t.Fatal(err)
	}
	second, err := stager.Stage(context.Background(), principal, ref, requestID, []domain.LibraryAssetPin{pin})
	if err != nil {
		t.Fatal(err)
	}
	if first["old"] != second["old"] || copier.calls != 1 {
		t.Fatalf("first=%v second=%v copies=%d", first, second, copier.calls)
	}
	var stages, assets int64
	db.Table("library_asset_stages").Where("request_id=? AND state='ready'", requestID).Count(&stages)
	db.Table("scene_assets").Where("scene_id=? AND id=?", target, first["old"]).Count(&assets)
	if stages != 1 || assets != 1 {
		t.Fatalf("stages=%d assets=%d", stages, assets)
	}
	var copied domain.SceneAsset
	if err := db.Where("id=?", first["old"]).First(&copied).Error; err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(libraryPNG())
	if copied.ObjectState != domain.SceneAssetReady || copied.ObjectSHA256 == nil || *copied.ObjectSHA256 != hex.EncodeToString(sum[:]) || copied.VerifiedAt == nil || copied.Width == nil || *copied.Width != 2 || copied.Height == nil || *copied.Height != 1 || copier.readLimit != domain.MaxAssetBytes {
		t.Fatalf("writer requires verified ready target: %+v", copied)
	}
}

func libraryStageFixture(t *testing.T) (*gorm.DB, domain.Principal, domain.SceneRef, domain.LibraryAssetPin) {
	t.Helper()
	db := accessTestDB(t, 56)
	owner, _, workspace := accessFixture(t, db)
	source, target, asset := uuid.New(), uuid.New(), uuid.New()
	for _, scene := range []uuid.UUID{source, target} {
		mustExec(t, db, `INSERT INTO scenes(id,workspace_id,title,created_by) VALUES(?,?,?,?)`, scene, workspace, scene.String(), owner)
	}
	mustExec(t, db, `INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size) VALUES(?,?,?,?,'user','excalidraw_file','image','bucket','legacy-source','image/png',?)`, asset, workspace, source, owner.String(), len(libraryPNG()))
	return db, domain.UserPrincipal(owner), domain.SceneRef{WorkspaceID: workspace, SceneID: target}, domain.LibraryAssetPin{SourceSceneID: source, AssetID: asset, FileID: "image"}
}

func TestLibraryStageRejectsUnverifiedCopyAndRetainsCleanup(t *testing.T) {
	for _, tc := range []struct {
		name   string
		mutate func(*testing.T, *gorm.DB, uuid.UUID, *libraryCopyStub)
	}{
		{"corrupt raster", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			s.data = bytes.Repeat([]byte{0}, len(libraryPNG()))
		}},
		{"bad PNG checksum", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			s.data = libraryPNG()
			s.data[len(s.data)-5] ^= 1
		}},
		{"wrong MIME", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET mime_type='image/jpeg' WHERE id=?", id)
		}},
		{"wrong length", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET byte_size=byte_size+1 WHERE id=?", id)
		}},
		{"wrong width", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET width=3 WHERE id=?", id)
		}},
		{"wrong height", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET height=2 WHERE id=?", id)
		}},
		{"wrong declared SHA", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET sha256=repeat('0',64) WHERE id=?", id)
		}},
		{"oversized metadata", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET byte_size=? WHERE id=?", domain.MaxAssetBytes+1, id)
		}},
		{"oversized reader", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			s.data = make([]byte, domain.MaxAssetBytes+1)
		}},
		{"staging source", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET object_state='staging' WHERE id=?", id)
		}},
		{"repair source", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET object_state='repair' WHERE id=?", id)
		}},
		{"wrong ready digest", func(t *testing.T, db *gorm.DB, id uuid.UUID, s *libraryCopyStub) {
			mustExec(t, db, "UPDATE scene_assets SET object_state='ready', object_sha256=repeat('0',64), verified_at=now() WHERE id=?", id)
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db, principal, target, pin := libraryStageFixture(t)
			objects := &libraryCopyStub{}
			tc.mutate(t, db, pin.AssetID, objects)
			requestID := uuid.New()
			_, err := NewLibraryAssetStager(db, objects, time.Hour).Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin})
			if !errors.Is(err, domain.ErrInvalidLibrary) {
				t.Fatalf("invalid copy accepted: %v", err)
			}
			var assets, stages int64
			db.Model(&domain.SceneAsset{}).Where("scene_id=?", target.SceneID).Count(&assets)
			db.Model(&libraryStageRow{}).Where("request_id=? AND state='pending'", requestID).Count(&stages)
			if assets != 0 || stages != 1 {
				t.Fatalf("assets=%d cleanup stages=%d", assets, stages)
			}
		})
	}
}

func TestLibraryStageReadFailureRetriesSameServerOwnedKey(t *testing.T) {
	db, principal, target, pin := libraryStageFixture(t)
	objects := &libraryCopyStub{readErr: errors.New("object read failed")}
	stager := NewLibraryAssetStager(db, objects, time.Hour)
	requestID := uuid.New()
	if _, err := stager.Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin}); !errors.Is(err, objects.readErr) {
		t.Fatalf("read failure=%v", err)
	}
	var before libraryStageRow
	if err := db.Where("request_id=?", requestID).First(&before).Error; err != nil {
		t.Fatal(err)
	}
	objects.readErr = nil
	got, err := stager.Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin})
	if err != nil {
		t.Fatal(err)
	}
	var row domain.SceneAsset
	if err := db.Where("id=?", got[pin.FileID]).First(&row).Error; err != nil {
		t.Fatal(err)
	}
	if row.ObjectState != domain.SceneAssetReady || row.StorageKey != before.StorageKey || row.StorageKey == "legacy-source" {
		t.Fatalf("invalid promotion: %+v", row)
	}
	var source domain.SceneAsset
	db.Where("id=?", pin.AssetID).First(&source)
	if source.ObjectState != domain.SceneAssetLegacy || source.StorageKey != "legacy-source" {
		t.Fatal("legacy source was modified")
	}
}

func TestLibraryStageReadySourceConcurrentReplayCopiesOnce(t *testing.T) {
	db, principal, target, pin := libraryStageFixture(t)
	sum := sha256.Sum256(libraryPNG())
	mustExec(t, db, "UPDATE scene_assets SET object_state='ready',object_sha256=?,verified_at=now(),width=2,height=1 WHERE id=?", hex.EncodeToString(sum[:]), pin.AssetID)
	var schema string
	db.Raw("SELECT current_schema()").Scan(&schema)
	u, _ := url.Parse(os.Getenv("ACCESS_TEST_DATABASE_URL"))
	q := u.Query()
	q.Set("search_path", schema+",public")
	u.RawQuery = q.Encode()
	other, err := gorm.Open(pg.Open(u.String()), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	pool, _ := other.DB()
	defer pool.Close()
	objects := &libraryCopyStub{}
	requestID := uuid.New()
	type outcome struct {
		result map[string]uuid.UUID
		err    error
	}
	out := make(chan outcome, 2)
	start := make(chan struct{})
	for _, connection := range []*gorm.DB{db, other} {
		go func(db *gorm.DB) {
			<-start
			result, err := NewLibraryAssetStager(db, objects, time.Hour).Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin})
			out <- outcome{result, err}
		}(connection)
	}
	close(start)
	first, second := <-out, <-out
	if first.err != nil || second.err != nil || first.result[pin.FileID] != second.result[pin.FileID] || objects.calls != 1 {
		t.Fatalf("first=%+v second=%+v copies=%d", first, second, objects.calls)
	}
	// A published target is a receipt; later source-object corruption cannot
	// cause a retry to copy over that ready key.
	objects.data = []byte("changed source")
	if _, err := NewLibraryAssetStager(db, objects, time.Hour).Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin}); err != nil || objects.calls != 1 {
		t.Fatalf("ready replay copied again: %v copies=%d", err, objects.calls)
	}
}

func TestLibraryStageRequestReuseRejectsDifferentSource(t *testing.T) {
	db, principal, target, pin := libraryStageFixture(t)
	stager := NewLibraryAssetStager(db, &libraryCopyStub{}, time.Hour)
	requestID := uuid.New()
	if _, err := stager.Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin}); err != nil {
		t.Fatal(err)
	}
	newSource, newAsset := uuid.New(), uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title) VALUES(?,?,'Other source')", newSource, target.WorkspaceID)
	mustExec(t, db, `INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size) VALUES(?,?,?,?,'user','excalidraw_file','image','bucket','other-source','image/png',?)`, newAsset, target.WorkspaceID, newSource, principal.ID, len(libraryPNG()))
	pin.AssetID, pin.SourceSceneID = newAsset, newSource
	if _, err := stager.Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin}); !errors.Is(err, domain.ErrRequestIDReused) {
		t.Fatalf("request reuse=%v", err)
	}
}

func TestLibraryStageVerifiesExistingLegacyCopy(t *testing.T) {
	db, principal, target, pin := libraryStageFixture(t)
	requestID := uuid.New()
	assetID := uuid.NewSHA1(uuid.NameSpaceOID, []byte(target.WorkspaceID.String()+":"+target.SceneID.String()+":"+requestID.String()+":"+pin.FileID))
	fileID := libraryTargetFile(requestID, pin.FileID)
	mustExec(t, db, `INSERT INTO library_asset_stages(workspace_id,target_scene_id,request_id,source_asset_id,source_file_id,target_asset_id,target_file_id,storage_bucket,storage_key,state,cleanup_after) VALUES(?,?,?,?,?,?,?,'bucket','old-library-server-key','ready',now()+interval '1 day')`, target.WorkspaceID, target.SceneID, requestID, pin.AssetID, pin.FileID, assetID, fileID)
	mustExec(t, db, `INSERT INTO scene_assets(id,workspace_id,scene_id,uploaded_principal_id,uploaded_principal_type,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size) VALUES(?,?,?,?,'user','excalidraw_file',?,'bucket','old-library-server-key','image/png',?)`, assetID, target.WorkspaceID, target.SceneID, principal.ID, fileID, len(libraryPNG()))
	objects := &libraryCopyStub{}
	got, err := NewLibraryAssetStager(db, objects, time.Hour).Stage(context.Background(), principal, target, requestID, []domain.LibraryAssetPin{pin})
	if err != nil {
		t.Fatal(err)
	}
	var row domain.SceneAsset
	if err := db.Where("id=?", got[pin.FileID]).First(&row).Error; err != nil {
		t.Fatal(err)
	}
	if row.ObjectState != domain.SceneAssetReady || row.ObjectSHA256 == nil || row.VerifiedAt == nil || objects.calls != 0 {
		t.Fatalf("legacy target not verified: %+v copies=%d", row, objects.calls)
	}
}

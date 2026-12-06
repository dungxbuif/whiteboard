package postgres

import (
	"context"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestVersionRepositoryReadsContentAndGuardsMetadataRevision(t *testing.T) {
	db := accessTestDB(t, 18)
	owner, _, workspace := accessFixture(t, db)
	scene, document, version := uuid.New(), uuid.New(), uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,content) VALUES (?,?,'Scene','{}')", scene, workspace)
	content := `{"elements":[],"appState":{},"files":{}}`
	mustExec(t, db, "INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,label,pinned,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,7,?::jsonb,?,repeat('a',64),?,'Before',false,'manual','user',?,?,repeat('b',64))", version, workspace, scene, document, content, []byte(content), len(content), owner.String(), uuid.NewString())
	repo := NewVersionRepository(db)
	ref := domain.SceneRef{WorkspaceID: workspace, SceneID: scene}
	got, err := repo.Version(context.Background(), ref, version)
	if err != nil || got.DocumentID != document || got.Sequence != "7" || !json.Valid(got.Content) {
		t.Fatalf("version=%+v err=%v", got, err)
	}
	access, err := usecase.NewAccessService(NewAccessRepository(db))
	if err != nil {
		t.Fatal(err)
	}
	label := "Launch"
	pinned := true
	err = access.WithWorkspaceLock(context.Background(), workspace, owner, func(ctx domain.Context) error {
		updated, e := repo.SetVersionMetadata(ctx, ref, version, 1, &label, &pinned)
		if e != nil {
			return e
		}
		if updated.MetadataRevision != 2 || updated.Label == nil || *updated.Label != label || !updated.Pinned {
			t.Fatalf("updated=%+v", updated)
		}
		_, e = repo.SetVersionMetadata(ctx, ref, version, 1, &label, &pinned)
		return e
	})
	if !errors.Is(err, domain.ErrRevisionConflict) {
		t.Fatalf("stale metadata err=%v", err)
	}
	var sequence string
	db.Raw("SELECT source_sequence::text FROM scene_versions WHERE id=?", version).Scan(&sequence)
	if sequence != "7" {
		t.Fatalf("immutable sequence changed: %s", sequence)
	}
	if err := db.Exec("UPDATE scene_versions SET content='{}'::jsonb WHERE id=?", version).Error; err == nil {
		t.Fatal("immutable version content accepted an update")
	}
}

func TestVersionRepositoryPinnedAsset(t *testing.T) {
	db := accessTestDB(t, 18)
	owner, _, workspace := accessFixture(t, db)
	_, _, foreignWorkspace := accessFixture(t, db)
	repo := NewVersionRepository(db)
	ctx := context.Background()
	for _, name := range []string{
		"matching pin", "reused active file ID with old pin", "unpinned asset", "wrong pinned asset",
		"foreign scene", "foreign workspace", "foreign version", "missing version", "missing file",
		"wrong checkpoint file ID", "wrong checkpoint asset ID", "wrong checkpoint MIME", "wrong row file ID", "deleted asset",
		"thumbnail asset", "missing checkpoint file", "malformed checkpoint file", "non-string MIME",
	} {
		t.Run(name, func(t *testing.T) {
			scene, version, assetID := uuid.New(), uuid.New(), uuid.New()
			ref := domain.SceneRef{WorkspaceID: workspace, SceneID: scene}
			mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,content) VALUES (?,? ,?,'{}')", scene, workspace, scene.String())
			fileID, mime := "file-with-quote'and.dot", "image/png"
			now := time.Now().UTC().Truncate(time.Microsecond)
			expires := now.Add(time.Hour)
			sha, url, width, height := strings.Repeat("c", 64), "https://unused.example.test/object", 13, 17
			asset := domain.SceneAsset{
				ID: assetID, WorkspaceID: workspace, SceneID: &scene, UploadedBy: &owner,
				UploadedPrincipalID: owner.String(), UploadedPrincipalType: "user",
				AssetKind: domain.SceneAssetKindExcalidrawFile, FileID: &fileID,
				StorageBucket: "historical-test", StorageKey: assetID.String(), MimeType: mime, ByteSize: 97,
				SHA256: &sha, Width: &width, Height: &height, PresignedURL: &url, URLExpiresAt: &expires,
				CreatedAt: now, UpdatedAt: now,
			}
			if name == "wrong row file ID" {
				otherFile := "different-file"
				asset.FileID = &otherFile
			}
			if name == "deleted asset" || name == "reused active file ID with old pin" {
				asset.DeletedAt = &now
			}
			if name == "thumbnail asset" {
				asset.AssetKind = domain.SceneAssetKindThumbnail
			}
			if err := db.Create(&asset).Error; err != nil {
				t.Fatal(err)
			}
			if name == "reused active file ID with old pin" || name == "wrong pinned asset" {
				replacement := asset
				replacement.ID, replacement.StorageKey, replacement.DeletedAt = uuid.New(), uuid.NewString(), nil
				if name == "wrong pinned asset" {
					otherFile := "other-pinned-file"
					replacement.FileID = &otherFile
				}
				if err := db.Create(&replacement).Error; err != nil {
					t.Fatal(err)
				}
				if name == "wrong pinned asset" {
					assetID = replacement.ID
				}
			}
			file := map[string]any{"id": fileID, "assetId": asset.ID.String(), "mimeType": mime}
			files := map[string]any{fileID: file}
			switch name {
			case "wrong checkpoint file ID":
				file["id"] = "different-file"
			case "wrong checkpoint asset ID":
				file["assetId"] = uuid.NewString()
			case "wrong checkpoint MIME":
				file["mimeType"] = "image/jpeg"
			case "missing checkpoint file":
				delete(files, fileID)
			case "malformed checkpoint file":
				files[fileID] = "not an object"
			case "non-string MIME":
				file["mimeType"] = 123
				mustExec(t, db, "UPDATE scene_assets SET mime_type='123' WHERE id=?", asset.ID)
			}
			content, err := json.Marshal(map[string]any{"elements": []any{}, "appState": map[string]any{}, "files": files})
			if err != nil {
				t.Fatal(err)
			}
			hash := strings.Repeat("a", 64)
			mustExec(t, db, "INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,1,?::jsonb,?,?,?,'manual','user',?,?,repeat('b',64))", version, workspace, scene, uuid.New(), string(content), content, hash, len(content), owner.String(), uuid.NewString())
			if name != "unpinned asset" {
				mustExec(t, db, "INSERT INTO version_assets(version_id,workspace_id,scene_id,asset_id) VALUES (?,?,?,?)", version, workspace, scene, assetID)
			}
			switch name {
			case "foreign scene", "foreign version":
				otherScene := uuid.New()
				mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title,content) VALUES (?,? ,?,'{}')", otherScene, workspace, otherScene.String())
				if name == "foreign scene" {
					ref.SceneID = otherScene
				} else {
					otherVersion := uuid.New()
					mustExec(t, db, "INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,1,?::jsonb,?,?,?,'manual','user',?,?,repeat('b',64))", otherVersion, workspace, otherScene, uuid.New(), string(content), content, strings.Repeat("d", 64), len(content), owner.String(), uuid.NewString())
					version = otherVersion
				}
			case "foreign workspace":
				ref.WorkspaceID = foreignWorkspace
			case "missing version":
				version = uuid.New()
			case "missing file":
				fileID = "missing-file"
			}
			got, gotHash, err := repo.PinnedAsset(ctx, ref, version, fileID)
			if name == "matching pin" {
				if err != nil || gotHash != hash || got.ID != asset.ID || got.WorkspaceID != workspace || got.SceneID == nil || *got.SceneID != scene || got.FileID == nil || *got.FileID != fileID || got.StorageBucket != asset.StorageBucket || got.StorageKey != asset.StorageKey || got.MimeType != mime || got.ByteSize != asset.ByteSize || got.SHA256 == nil || *got.SHA256 != sha || got.Width == nil || *got.Width != width || got.Height == nil || *got.Height != height {
					t.Fatalf("pinned asset=%+v hash=%q err=%v; expected pinned identity and storage metadata", got, gotHash, err)
				}
				if got.PresignedURL != nil || got.URLExpiresAt != nil || got.UploadedBy != nil || got.UploadedPrincipalID != "" {
					t.Fatalf("repository returned signed URL or uploader metadata: %+v", got)
				}
			} else if !errors.Is(err, domain.ErrInaccessible) || gotHash != "" || !reflect.DeepEqual(got, domain.SceneAsset{}) {
				t.Fatalf("must fail closed without row/hash: asset=%+v hash=%q err=%v", got, gotHash, err)
			}
		})
	}
}

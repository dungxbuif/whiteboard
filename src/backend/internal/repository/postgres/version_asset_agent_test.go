package postgres

import (
	"bytes"
	"context"
	"crypto/sha256"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/hex"
	"fmt"
	"image"
	"image/png"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/google/uuid"
)

type agentVersionAssetObjects struct{ bytes []byte }

func (s *agentVersionAssetObjects) ReadExportObject(_ domain.Context, _, _ string, _ int64) ([]byte, error) {
	return s.bytes, nil
}

func TestAgentVersionAssetExactReadyPinAndRevocation(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	for _, name := range []string{"000018_scene_versions.up.sql", "000056_immutable_scene_assets.up.sql", "000057_agent_version_asset.up.sql"} {
		migration, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, r.db, string(migration))
	}
	mustExec(t, r.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	var imageBytes bytes.Buffer
	if err := png.Encode(&imageBytes, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	digest := sha256.Sum256(imageBytes.Bytes())
	sha := hex.EncodeToString(digest[:])
	assetID, versionID := uuid.New(), uuid.New()
	fileID := "historical-file"
	mustExec(t, r.db, "INSERT INTO scene_assets(id,workspace_id,scene_id,asset_kind,file_id,storage_bucket,storage_key,mime_type,byte_size,sha256,width,height,object_state,object_sha256,verified_at) VALUES (?,?,?,'excalidraw_file',?,'bucket','private/final','image/png',?,?,?,?, 'ready',?,clock_timestamp())", assetID, ref.WorkspaceID, ref.SceneID, fileID, len(imageBytes.Bytes()), sha, 2, 2, sha)
	content := fmt.Sprintf(`{"files":{"%s":{"id":"%s","assetId":"%s","mimeType":"image/png"}},"elements":[]}`, fileID, fileID, assetID)
	versionHash := sha256.Sum256([]byte(content))
	hash := hex.EncodeToString(versionHash[:])
	mustExec(t, r.db, "INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,0,?::jsonb,?,?,?,'manual','user','fixture','asset-version',repeat('b',64))", versionID, ref.WorkspaceID, ref.SceneID, uuid.New(), content, []byte(content), hash, len(content))
	mustExec(t, r.db, "INSERT INTO version_assets(version_id,workspace_id,scene_id,asset_id) VALUES (?,?,?,?)", versionID, ref.WorkspaceID, ref.SceneID, assetID)
	features := usecase.NewFeatureService(NewFeatureRepository(r.db), access)
	versions := usecase.NewVersionService(NewVersionRepository(r.db), features, nil, nil)
	objects := &agentVersionAssetObjects{bytes: imageBytes.Bytes()}
	versions.SetVersionAssetReader(objects)
	agents.SetDuplicateService(versions)
	key, err := agents.CreateAgentKey(context.Background(), owner, []string{domain.ScopeVersionRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	path := "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/versions/" + versionID.String() + "/assets/" + fileID
	request := func(token, url string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", url, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		return out
	}
	good := request(key.Key, path)
	if good.Code != 200 || good.Header().Get("X-Asset-SHA256") != sha || good.Header().Get("X-Version-Hash") != hash || !bytes.Equal(good.Body.Bytes(), imageBytes.Bytes()) {
		t.Fatalf("asset route %d headers=%v", good.Code, good.Header())
	}
	other, err := agents.CreateAgentKey(context.Background(), owner, []string{domain.ScopeVersionRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	if response := request(other.Key, path); response.Code != 200 {
		t.Fatalf("second scoped agent %d", response.Code)
	}
	if response := request(key.Key, path+"-wrong"); response.Code < 400 {
		t.Fatalf("unbound file %d", response.Code)
	}
	objects.bytes = append([]byte{}, imageBytes.Bytes()...)
	objects.bytes[len(objects.bytes)-1] ^= 1
	if response := request(key.Key, path); response.Code < 400 {
		t.Fatalf("corrupt object %d", response.Code)
	}
	objects.bytes = imageBytes.Bytes()
	mustExec(t, r.db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", key.ID)
	if response := request(key.Key, path); response.Code < 400 {
		t.Fatalf("revoked agent %d", response.Code)
	}
	var audited int64
	if err := r.db.Table("agent_operation_audit").Where("tool=? AND scope=?", "get_scene_version_asset", domain.ScopeVersionRead).Count(&audited).Error; err != nil || audited < 3 {
		t.Fatalf("audit count %d err=%v", audited, err)
	}
	down, err := os.ReadFile("../../../migrations/000057_agent_version_asset.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("rollback discarded historical-image audit")
	}
}

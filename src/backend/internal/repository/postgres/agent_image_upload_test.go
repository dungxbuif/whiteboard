package postgres

import (
	"bytes"
	"context"
	"crypto/sha256"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

const agentImageBodyLimitForTest = 5000

type agentImageStore struct {
	domain.S3Repository
	objects   map[string][]byte
	server    *httptest.Server
	afterCopy func()
}

func (s *agentImageStore) PresignUploadConstrained(_ domain.Context, _, key, mime string, size int64, deadline time.Time) (string, map[string]string, error) {
	return s.server.URL + "/" + key, map[string]string{"Content-Type": mime}, nil
}
func (s *agentImageStore) ReadExportObject(_ domain.Context, _, key string, limit int64) ([]byte, error) {
	data, ok := s.objects[key]
	if !ok || int64(len(data)) > limit {
		return nil, domain.ErrInaccessible
	}
	return append([]byte(nil), data...), nil
}
func (s *agentImageStore) CopyObject(_ domain.Context, _, source, _, target string) error {
	s.objects[target] = append([]byte(nil), s.objects[source]...)
	if s.afterCopy != nil {
		s.afterCopy()
	}
	return nil
}

func TestAgentImageUploadRouteAuthorityAndPublication(t *testing.T) {
	db := accessTestDB(t, 68)
	owner, _, workspace := accessFixture(t, db)
	scene := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Agent image')", scene, workspace)
	access, err := usecase.NewAccessService(NewAccessRepository(db))
	if err != nil {
		t.Fatal(err)
	}
	agents := usecase.NewAgentService(NewAgentRepository(db), access)
	store := &agentImageStore{objects: map[string][]byte{}}
	store.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, _ := io.ReadAll(r.Body)
		store.objects[strings.TrimPrefix(r.URL.Path, "/")] = data
		w.WriteHeader(200)
	}))
	defer store.server.Close()
	assets := usecase.NewAssetUsecase(NewSceneRepository(db), NewSceneAssetRepository(db), store, "assets", domain.AssetCapabilityLifetime)
	caps, err := usecase.NewCapabilityService(access, nil, assets, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	agents.SetAssetCapabilities(caps)
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	migration, err := os.ReadFile("../../../migrations/000069_agent_image_upload.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, string(migration))
	keyFor := func(scopes []string, target uuid.UUID) domain.KeyOnce {
		k, e := agents.CreateAgentKey(context.Background(), owner, scopes, domain.AgentTargets{WorkspaceID: workspace, SceneIDs: []uuid.UUID{target}})
		if e != nil {
			t.Fatal(e)
		}
		return k
	}
	key := keyFor([]string{domain.ScopeSceneWrite}, scene)
	other := keyFor([]string{domain.ScopeSceneWrite}, scene)
	path := "/workspaces/" + workspace.String() + "/scenes/" + scene.String() + "/image-uploads"
	request := func(token, method, url string, body any) *httptest.ResponseRecorder {
		data, _ := json.Marshal(body)
		req := httptest.NewRequest(method, url, bytes.NewReader(data))
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		return out
	}
	var buffer bytes.Buffer
	if err := png.Encode(&buffer, image.NewRGBA(image.Rect(0, 0, 7, 11))); err != nil {
		t.Fatal(err)
	}
	data := buffer.Bytes()
	digest := sha256.Sum256(data)
	hash := hex.EncodeToString(digest[:])
	input := func(file string) map[string]any {
		return map[string]any{"fileId": file, "mimeType": "image/png", "byteSize": len(data), "sha256": hash, "width": 7, "height": 11}
	}
	grant := func(file string) map[string]any {
		out := request(key.Key, "POST", path, input(file))
		if out.Code != 200 {
			t.Fatalf("grant %d %s", out.Code, out.Body.String())
		}
		var result map[string]any
		if json.Unmarshal(out.Body.Bytes(), &result) != nil {
			t.Fatal("invalid grant")
		}
		if _, ok := result["storageKey"]; ok {
			t.Fatal("storage key leaked")
		}
		if result["ready"] != false || result["attemptId"] == nil || result["uploadUrl"] == nil || out.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("grant %s", out.Body.String())
		}
		expires, e := time.Parse(time.RFC3339, result["expiresAt"].(string))
		if e != nil || !expires.After(time.Now()) || expires.After(time.Now().Add(domain.AssetCapabilityLifetime)) {
			t.Fatalf("expiry %v %v", expires, e)
		}
		return result
	}
	put := func(g map[string]any, b []byte) {
		req, _ := http.NewRequest("PUT", g["uploadUrl"].(string), bytes.NewReader(b))
		for k, v := range g["headers"].(map[string]any) {
			req.Header.Set(k, v.(string))
		}
		res, e := http.DefaultClient.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		res.Body.Close()
		if res.StatusCode != 200 {
			t.Fatalf("PUT %d", res.StatusCode)
		}
	}
	finalInput := func(file string, g map[string]any) map[string]any {
		return map[string]any{"fileId": file, "assetId": g["assetId"], "attemptId": g["attemptId"]}
	}
	g := grant("good")
	put(g, data)
	f := finalInput("good", g)
	if out := request(other.Key, "POST", path+"/finalize", f); out.Code != 404 {
		t.Fatalf("other agent %d %s", out.Code, out.Body.String())
	}
	out := request(key.Key, "POST", path+"/finalize", f)
	if out.Code != 200 {
		t.Fatalf("finalize %d %s", out.Code, out.Body.String())
	}
	var result map[string]any
	json.Unmarshal(out.Body.Bytes(), &result)
	if len(result) != 2 || result["sha256"] != hash || result["assetId"] != g["assetId"] {
		t.Fatalf("receipt %s", out.Body.String())
	}
	if repeat := request(key.Key, "POST", path+"/finalize", f); repeat.Code != 200 || repeat.Body.String() != out.Body.String() {
		t.Fatalf("replay %d %s", repeat.Code, repeat.Body.String())
	}
	if ready := request(key.Key, "POST", path, input("good")); ready.Code != 200 || !strings.Contains(ready.Body.String(), `"ready":true`) || strings.Contains(ready.Body.String(), "uploadUrl") {
		t.Fatalf("ready %d %s", ready.Code, ready.Body.String())
	}
	conflict := input("good")
	conflict["sha256"] = strings.Repeat("a", 64)
	if out := request(key.Key, "POST", path, conflict); out.Code != 409 {
		t.Fatalf("digest conflict %d %s", out.Code, out.Body.String())
	}
	var attempt domain.SceneAssetUploadAttempt
	db.Where("id=?", g["attemptId"]).First(&attempt)
	if attempt.PrincipalType != "agent" || attempt.PrincipalID != "agent:"+key.ID.String() {
		t.Fatalf("attempt identity %+v", attempt)
	}

	for _, method := range []string{"GET", "PUT", "DELETE"} {
		if out := request(key.Key, method, path, input("bad-method")); out.Code != 405 {
			t.Fatalf("method %s: %d", method, out.Code)
		}
	}
	for _, token := range []string{"", "a-human-session-token"} {
		if out := request(token, "POST", path, input("no-auth")); out.Code != 401 {
			t.Fatalf("auth %d", out.Code)
		}
	}
	for _, body := range []map[string]any{{"fileId": "good", "assetId": g["assetId"]}, {"fileId": "good", "assetId": uuid.Nil.String(), "attemptId": g["attemptId"]}, {"fileId": "good", "assetId": g["assetId"], "attemptId": g["attemptId"], "extra": true}} {
		if out := request(key.Key, "POST", path+"/finalize", body); out.Code != 400 {
			t.Fatalf("finalize body %d %s", out.Code, out.Body.String())
		}
	}
	for _, payload := range []string{`{`, `{} {}`, strings.Repeat("x", agentImageBodyLimitForTest)} {
		req := httptest.NewRequest("POST", path, strings.NewReader(payload))
		req.Header.Set("Authorization", "Bearer "+key.Key)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		if out.Code != 400 {
			t.Fatalf("malformed body %d", out.Code)
		}
	}
	for _, change := range []string{"missing hash", "bad hash", "MIME", "size", "dimensions", "unknown"} {
		bad := input("bad-input")
		switch change {
		case "missing hash":
			delete(bad, "sha256")
		case "bad hash":
			bad["sha256"] = strings.Repeat("A", 64)
		case "MIME":
			bad["mimeType"] = "image/svg+xml"
		case "size":
			bad["byteSize"] = domain.MaxAssetBytes + 1
		case "dimensions":
			bad["width"] = 0
		case "unknown":
			bad["storageKey"] = "x"
		}
		if out := request(key.Key, "POST", path, bad); out.Code != 400 {
			t.Fatalf("%s %d %s", change, out.Code, out.Body.String())
		}
	}
	for _, url := range []string{path + "?extra=1", strings.Replace(path, workspace.String(), uuid.NewString(), 1)} {
		if out := request(key.Key, "POST", url, input("denied")); out.Code < 400 {
			t.Fatalf("bad path %s", url)
		}
	}
	read := keyFor([]string{domain.ScopeSceneRead}, scene)
	if out := request(read.Key, "POST", path, input("denied")); out.Code != 403 {
		t.Fatalf("read grant %d", out.Code)
	}
	if out := request(read.Key, "POST", path+"/finalize", f); out.Code != 403 {
		t.Fatalf("read finalize %d", out.Code)
	}
	foreignScene := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Other')", foreignScene, workspace)
	foreign := keyFor([]string{domain.ScopeSceneWrite}, foreignScene)
	if out := request(foreign.Key, "POST", path, input("denied")); out.Code != 404 {
		t.Fatalf("target %d", out.Code)
	}
	for _, test := range []string{"bytes", "mime", "dimensions", "hash", "size"} {
		file := "bad-" + test
		body := input(file)
		payload := data
		switch test {
		case "bytes":
			payload = []byte("not a raster image")
			body["byteSize"] = len(payload)
			h := sha256.Sum256(payload)
			body["sha256"] = hex.EncodeToString(h[:])
		case "mime":
			body["mimeType"] = "image/jpeg"
		case "dimensions":
			body["width"] = 8
		case "hash":
			body["sha256"] = strings.Repeat("b", 64)
		case "size":
			body["byteSize"] = len(data) + 1
		}
		out := request(key.Key, "POST", path, body)
		if out.Code != 200 {
			t.Fatalf("bad bytes grant %s %d %s", test, out.Code, out.Body.String())
		}
		var bg map[string]any
		json.Unmarshal(out.Body.Bytes(), &bg)
		put(bg, payload)
		if out := request(key.Key, "POST", path+"/finalize", finalInput(file, bg)); out.Code != 400 {
			t.Fatalf("bad bytes finalize %s %d %s", test, out.Code, out.Body.String())
		}
	}
	for _, change := range []string{"scope", "target", "edit", "revoked"} {
		file := "live-" + change
		lg := grant(file)
		put(lg, data)
		switch change {
		case "scope":
			mustExec(t, db, `UPDATE agent_keys SET scopes='["scene:read"]'::jsonb WHERE id=?`, key.ID)
		case "target":
			mustExec(t, db, "UPDATE agent_keys SET scene_ids=?::jsonb WHERE id=?", fmt.Sprintf(`["%s"]`, foreignScene), key.ID)
		case "edit":
			mustExec(t, db, "UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id=?", workspace, owner)
		case "revoked":
			mustExec(t, db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", key.ID)
		}
		if out := request(key.Key, "POST", path+"/finalize", finalInput(file, lg)); out.Code < 400 {
			t.Fatalf("lost %s finalized", change)
		}
		if out := request(key.Key, "POST", path, input("denied")); out.Code < 400 {
			t.Fatalf("lost %s grant", change)
		}
		if out := request(key.Key, "POST", path+"/finalize", f); out.Code < 400 {
			t.Fatalf("lost %s replay", change)
		}
		mustExec(t, db, `UPDATE agent_keys SET scopes='["scene:write"]'::jsonb,scene_ids=?::jsonb,revoked_at=NULL WHERE id=?`, fmt.Sprintf(`["%s"]`, scene), key.ID)
		mustExec(t, db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", workspace, owner)
	}
	cg := grant("copy-revoked")
	put(cg, data)
	store.afterCopy = func() { mustExec(t, db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", key.ID) }
	if out := request(key.Key, "POST", path+"/finalize", finalInput("copy-revoked", cg)); out.Code != 401 {
		t.Fatalf("revoked during copy %d %s", out.Code, out.Body.String())
	}
	var ready int64
	db.Table("scene_assets").Where("object_state='ready'").Count(&ready)
	if ready != 1 {
		t.Fatalf("ready assets %d", ready)
	}
	var audits []domain.AgentOperationAudit
	db.Where("tool IN ?", []string{"request_image_upload", "finalize_image_upload"}).Find(&audits)
	if len(audits) < 15 {
		t.Fatalf("missing audit %d", len(audits))
	}
	for _, a := range audits {
		if a.Scope != domain.ScopeSceneWrite {
			t.Fatalf("audit scope %+v", a)
		}
		encoded, _ := json.Marshal(a)
		for _, secret := range []string{key.Key, hash, store.server.URL} {
			if strings.Contains(string(encoded), secret) {
				t.Fatal("audit leaked upload data")
			}
		}
	}
	down, err := os.ReadFile("../../../migrations/000069_agent_image_upload.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if db.Exec(string(down)).Error == nil {
		t.Fatal("rollback discarded new audits")
	}
}

func TestAgentImageUploadMigrationRoundTrip(t *testing.T) {
	db := accessTestDB(t, 68)
	for _, suffix := range []string{"up", "down", "up"} {
		data, err := os.ReadFile("../../../migrations/000069_agent_image_upload." + suffix + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, db, string(data))
	}
	var constraint string
	if err := db.Raw("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='scene_asset_upload_attempts'::regclass AND conname='scene_asset_upload_attempts_agent_identity_check'").Scan(&constraint).Error; err != nil || !strings.Contains(constraint, "agent:") || !strings.Contains(constraint, "expected_sha256 IS NOT NULL") {
		t.Fatalf("agent identity/hash constraint %q %v", constraint, err)
	}
}

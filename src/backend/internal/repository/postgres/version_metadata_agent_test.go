package postgres

import (
	"context"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
)

func TestAgentVersionMetadataRoute(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	for _, name := range []string{"000018_scene_versions.up.sql", "000063_agent_version_create.up.sql", "000064_agent_version_metadata.up.sql"} {
		data, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, repo.db, string(data))
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	versions := usecase.NewVersionService(NewVersionRepository(repo.db), usecase.NewFeatureService(NewFeatureRepository(repo.db), access), nil, nil)
	versions.SetEventService(usecase.NewEventService(NewEventRepository(repo.db), access))
	agents.SetDuplicateService(versions)
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	keyFor := func(scope string, scene uuid.UUID) domain.KeyOnce {
		key, err := agents.CreateAgentKey(context.Background(), owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{scene}})
		if err != nil {
			t.Fatal(err)
		}
		return key
	}
	key := keyFor(domain.ScopeVersionManage, ref.SceneID)
	second := keyFor(domain.ScopeVersionManage, ref.SceneID)
	id := uuid.New()
	content := `{"elements":[],"appState":{},"files":{}}`
	mustExec(t, repo.db, "INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,7,?::jsonb,?,repeat('a',64),?,'manual','user',?,?,repeat('b',64))", id, ref.WorkspaceID, ref.SceneID, uuid.New(), content, []byte(content), len(content), owner.String(), uuid.NewString())
	path := "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/versions/" + id.String()
	request := func(token, url, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("PATCH", url, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		return out
	}
	body := `{"requestId":"` + uuid.NewString() + `","expectedRevision":"1","label":"checkpoint α","pinned":true}`
	out := request(key.Key, path, body)
	if out.Code != 200 {
		t.Fatalf("metadata PATCH: %d %s", out.Code, out.Body.String())
	}
	if strings.Contains(out.Body.String(), "content") || strings.Contains(out.Body.String(), "assets") {
		t.Fatal("leaked checkpoint bytes")
	}
	var result domain.SceneVersion
	if err := json.Unmarshal(out.Body.Bytes(), &result); err != nil || result.MetadataRevision != 2 || result.Label == nil || *result.Label != "checkpoint α" || !result.Pinned || result.Sequence != "7" {
		t.Fatalf("metadata: %s (%v)", out.Body.String(), err)
	}
	// Rebuild the service to prove replay comes from PostgreSQL, not process memory.
	replayVersions := usecase.NewVersionService(NewVersionRepository(repo.db), usecase.NewFeatureService(NewFeatureRepository(repo.db), access), nil, nil)
	replayVersions.SetEventService(usecase.NewEventService(NewEventRepository(repo.db), access))
	agents.SetDuplicateService(replayVersions)
	var receiptBody []byte
	if err := repo.db.Raw("SELECT response_body FROM feature_mutation_receipts WHERE principal_id=?", "agent:"+key.ID.String()).Row().Scan(&receiptBody); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(receiptBody), `"content"`) || strings.Contains(string(receiptBody), `"assets"`) {
		t.Fatal("receipt retained unbounded checkpoint content")
	}
	retry := request(key.Key, path, body)
	if retry.Code != 200 || retry.Body.String() != out.Body.String() {
		t.Fatalf("retry: %d %s", retry.Code, retry.Body.String())
	}
	if got := request(key.Key, path, strings.Replace(body, "checkpoint α", "changed", 1)); got.Code != 409 {
		t.Fatalf("request reused: %d %s", got.Code, got.Body.String())
	}
	if got := request(second.Key, path, body); got.Code != 409 {
		t.Fatalf("independent key stale revision: %d %s", got.Code, got.Body.String())
	}
	staleBody := fmt.Sprintf(`{"requestId":%q,"expectedRevision":"1","pinned":false}`, uuid.NewString())
	if got := request(second.Key, path, staleBody); got.Code != 409 || !strings.Contains(got.Body.String(), "REVISION_CONFLICT") {
		t.Fatalf("stale revision: %d %s", got.Code, got.Body.String())
	}
	for _, scope := range []string{domain.ScopeVersionRead, domain.ScopeSceneWrite} {
		other := keyFor(scope, ref.SceneID)
		if got := request(other.Key, path, body); got.Code != 403 {
			t.Fatalf("scope %s: %d %s", scope, got.Code, got.Body.String())
		}
	}
	otherScene := uuid.New()
	mustExec(t, repo.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'other')", otherScene, ref.WorkspaceID)
	foreign := keyFor(domain.ScopeVersionManage, otherScene)
	if got := request(foreign.Key, path, body); got.Code < 400 {
		t.Fatal("foreign target accepted")
	}
	badFields := []string{`"expectedRevision":1,"pinned":true`, `"expectedRevision":"0","pinned":true`, `"expectedRevision":"01","pinned":true`, `"expectedRevision":"+1","pinned":true`, `"expectedRevision":"9223372036854775808","pinned":true`, `"expectedRevision":"1"`, `"expectedRevision":"1","label":null,"pinned":true`, `"expectedRevision":"1","pinned":null`, `"expectedRevision":"1","pinned":"true"`, `"expectedRevision":"1","label":" "`, `"expectedRevision":"1","label":" padded "`, `"expectedRevision":"1","label":"` + strings.Repeat("α", 256) + `"`, `"expectedRevision":"1","pinned":true,"extra":true`}
	for _, fields := range badFields {
		if got := request(key.Key, path, `{"requestId":"`+uuid.NewString()+`",`+fields+`}`); got.Code != 400 {
			t.Errorf("invalid %s: %d %s", fields, got.Code, got.Body.String())
		}
	}
	for _, url := range []string{path + "?extra=true", strings.TrimSuffix(path, id.String()) + "invalid", strings.TrimSuffix(path, id.String()) + uuid.Nil.String()} {
		if got := request(key.Key, url, body); got.Code != 400 {
			t.Errorf("invalid path/query: %d %s", got.Code, got.Body.String())
		}
	}
	if got := request(key.Key, path, body+`{}`); got.Code != 400 {
		t.Errorf("trailing JSON: %d", got.Code)
	}
	for _, bad := range []string{`{"expectedRevision":"1","pinned":true}`, `{"requestId":"invalid","expectedRevision":"1","pinned":true}`, `{"requestId":"` + uuid.Nil.String() + `","expectedRevision":"1","pinned":true}`, `{"requestId":"` + uuid.NewString() + `","expectedRevision":"1","label":"` + strings.Repeat("a", 32768) + `"}`} {
		if got := request(key.Key, path, bad); got.Code != 400 {
			t.Errorf("invalid request ID or oversized body: %d", got.Code)
		}
	}
	// Live checks precede a previously successful receipt replay.
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=false WHERE workspace_id=?", ref.WorkspaceID)
	if got := request(key.Key, path, body); got.Code != 403 {
		t.Fatalf("policy replay: %d %s", got.Code, got.Body.String())
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	mustExec(t, repo.db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	if got := request(key.Key, path, body); got.Code != 403 {
		t.Fatalf("owner role replay: %d %s", got.Code, got.Body.String())
	}
	mustExec(t, repo.db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", ref.WorkspaceID, owner)
	mustExec(t, repo.db, "UPDATE agent_keys SET scene_ids=?::jsonb WHERE id=?", `["`+otherScene.String()+`"]`, key.ID)
	if got := request(key.Key, path, body); got.Code != 404 {
		t.Fatalf("changed target replay: %d %s", got.Code, got.Body.String())
	}
	mustExec(t, repo.db, "UPDATE agent_keys SET scene_ids=?::jsonb WHERE id=?", `["`+ref.SceneID.String()+`"]`, key.ID)
	mustExec(t, repo.db, "UPDATE agent_keys SET scopes=?::jsonb WHERE id=?", `["version:read"]`, key.ID)
	if got := request(key.Key, path, body); got.Code != 403 {
		t.Fatalf("changed scope replay: %d %s", got.Code, got.Body.String())
	}
	mustExec(t, repo.db, "UPDATE agent_keys SET scopes=?::jsonb WHERE id=?", `["version:manage"]`, key.ID)
	// Two independent principals race the same revision: exactly one can win.
	var wg sync.WaitGroup
	codes := make(chan int, 2)
	for _, k := range []domain.KeyOnce{key, second} {
		wg.Add(1)
		go func(k domain.KeyOnce) {
			defer wg.Done()
			got := request(k.Key, path, fmt.Sprintf(`{"requestId":%q,"expectedRevision":"2","pinned":false}`, uuid.NewString()))
			codes <- got.Code
		}(k)
	}
	wg.Wait()
	close(codes)
	counts := map[int]int{}
	for code := range codes {
		counts[code]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatalf("concurrent revision: %v", counts)
	}
	var events []struct {
		ActorKind string
		ActorID   string
	}
	if err := repo.db.Table("workspace_events").Select("actor_kind,actor_id").Where("kind=?", "version.metadata_updated").Find(&events).Error; err != nil {
		t.Fatal(err)
	}
	if len(events) != 2 {
		t.Fatalf("events: %+v", events)
	}
	for _, event := range events {
		if event.ActorKind != "agent" || !strings.HasPrefix(event.ActorID, "agent:") {
			t.Fatalf("event attribution: %+v", event)
		}
	}
	var audits int64
	if err := repo.db.Table("agent_operation_audit").Where("tool=? AND scope=? AND outcome='success'", "update_scene_version", domain.ScopeVersionManage).Count(&audits).Error; err != nil || audits != 3 {
		t.Fatalf("audit: %d %v", audits, err)
	}
	down, err := os.ReadFile("../../../migrations/000064_agent_version_metadata.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if repo.db.Exec(string(down)).Error == nil {
		t.Fatal("down allowed persisted audit loss")
	}
	mustExec(t, repo.db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", key.ID)
	if got := request(key.Key, path, body); got.Code != 401 {
		t.Fatalf("revoked replay: %d", got.Code)
	}
	p := domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + key.ID.String(), GrantID: key.ID.String()}
	if _, err := agents.UpdateSceneVersion(context.Background(), p, ref, id, domain.VersionMetadataInput{RequestID: uuid.New(), ExpectedRevision: 3, Pinned: func() *bool { v := false; return &v }()}); err == nil {
		t.Fatal("cached principal bypassed revocation")
	}
	// Audit persistence is part of the same transaction as metadata, event and receipt.
	mustExec(t, repo.db, `CREATE FUNCTION fail_metadata_success_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.tool='update_scene_version' AND NEW.outcome='success' THEN RAISE EXCEPTION 'test audit unavailable'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_metadata_success_audit BEFORE INSERT ON agent_operation_audit FOR EACH ROW EXECUTE FUNCTION fail_metadata_success_audit()`)
	failureRequest := uuid.New()
	if got := request(second.Key, path, fmt.Sprintf(`{"requestId":%q,"expectedRevision":"3","pinned":true}`, failureRequest.String())); got.Code != 503 {
		t.Fatalf("audit failure: %d %s", got.Code, got.Body.String())
	}
	var failureReceipts int64
	if err := repo.db.Table("feature_mutation_receipts").Where("request_id=?", failureRequest).Count(&failureReceipts).Error; err != nil || failureReceipts != 0 {
		t.Fatalf("rolled-back receipt: %d %v", failureReceipts, err)
	}
	var eventCount int64
	if err := repo.db.Table("workspace_events").Where("kind=?", "version.metadata_updated").Count(&eventCount).Error; err != nil || eventCount != 2 {
		t.Fatalf("rolled-back event: %d %v", eventCount, err)
	}
	current, err := NewVersionRepository(repo.db).Version(context.Background(), ref, id)
	if err != nil || current.MetadataRevision != 3 || current.Pinned || current.Label == nil || *current.Label != "checkpoint α" || string(current.Content) != `{"files": {}, "appState": {}, "elements": []}` || current.Sequence != "7" {
		t.Fatalf("persisted version: %+v %v", current, err)
	}
}

func TestAgentVersionMetadataMigrationEmptyDown(t *testing.T) {
	repo, _, _, _, _ := agentFixture(t)
	for _, name := range []string{"000018_scene_versions.up.sql", "000063_agent_version_create.up.sql", "000064_agent_version_metadata.up.sql", "000064_agent_version_metadata.down.sql", "000064_agent_version_metadata.up.sql"} {
		data, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, repo.db, string(data))
	}
}

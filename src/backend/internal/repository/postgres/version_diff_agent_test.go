package postgres

import (
	"context"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
)

type agentVersionDiffRemote struct {
	response  json.RawMessage
	afterCall func()
}

func (r agentVersionDiffRemote) Call(_ domain.Context, operation string, _ domain.SceneRef, _ map[string]any, _ int64) (json.RawMessage, error) {
	if operation != "version-diff-projection" {
		return nil, domain.ErrInvalidVersionInput
	}
	if r.afterCall != nil {
		r.afterCall()
	}
	return r.response, nil
}

func TestAgentVersionDiffPagedDualAuthority(t *testing.T) {
	repo, agents, access, owner, ref := agentFixture(t)
	for _, name := range []string{"000018_scene_versions.up.sql", "000059_agent_version_diff.up.sql"} {
		data, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, repo.db, string(data))
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	versionID := uuid.New()
	content := `{"elements":[{"id":"old","type":"rectangle","x":0},{"id":"removed","type":"rectangle"}],"appState":{"theme":"light"},"files":{}}`
	mustExec(t, repo.db, "INSERT INTO scene_versions(id,workspace_id,scene_id,document_id,source_sequence,content,content_bytes,content_hash,byte_size,kind,creator_kind,creator_id,request_id,payload_hash) VALUES (?,?,?,?,0,?::jsonb,?,repeat('a',64),?,'manual','user','fixture','diff-version',repeat('b',64))", versionID, ref.WorkspaceID, ref.SceneID, uuid.New(), content, []byte(content), len(content))
	projection := json.RawMessage(`{"sequence":"8","content":{"elements":[{"id":"old","type":"rectangle","x":1},{"id":"added-1","type":"ellipse"},{"id":"added-2","type":"ellipse"}],"appState":{"theme":"dark"},"files":{}}}`)
	caps, err := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("v", 32)))
	if err != nil {
		t.Fatal(err)
	}
	remote := &agentVersionDiffRemote{response: projection}
	versions := usecase.NewVersionService(NewVersionRepository(repo.db), usecase.NewFeatureService(NewFeatureRepository(repo.db), access), caps, remote)
	rooms, err := usecase.NewRoomService(NewShareLinkRepository(repo.db), access, []byte(strings.Repeat("r", 32)))
	if err != nil {
		t.Fatal(err)
	}
	versions.SetDuplicateAgentRooms(rooms)
	agents.SetDuplicateService(versions)
	create := func(scopes []string, targets []uuid.UUID) string {
		key, err := agents.CreateAgentKey(context.Background(), owner, scopes, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: targets})
		if err != nil {
			t.Fatal(err)
		}
		return key.Key
	}
	first := create([]string{domain.ScopeVersionRead, domain.ScopeSceneRead}, []uuid.UUID{ref.SceneID})
	firstPrincipal, err := agents.AuthenticateAgent(context.Background(), first)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := agents.DiffSceneVersion(context.Background(), firstPrincipal, ref, versionID, "8", "", 2); err != nil {
		t.Fatalf("direct agent diff: %T %v", err, err)
	}
	second := create([]string{domain.ScopeVersionRead, domain.ScopeSceneRead}, []uuid.UUID{ref.SceneID})
	versionOnly := create([]string{domain.ScopeVersionRead}, []uuid.UUID{ref.SceneID})
	sceneOnly := create([]string{domain.ScopeSceneRead}, []uuid.UUID{ref.SceneID})
	otherScene := uuid.New()
	mustExec(t, repo.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Other')", otherScene, ref.WorkspaceID)
	foreignTarget := create([]string{domain.ScopeVersionRead, domain.ScopeSceneRead}, []uuid.UUID{otherScene})
	path := "/workspaces/" + ref.WorkspaceID.String() + "/scenes/" + ref.SceneID.String() + "/versions/" + versionID.String() + "/diff?againstSequence=8&limit=2"
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	request := func(token, suffix string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", path+suffix, nil)
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		return out
	}
	pageOne := request(first, "")
	if pageOne.Code != 200 {
		t.Fatalf("first diff %d %s", pageOne.Code, pageOne.Body.String())
	}
	var one domain.SceneDiffPage
	if err := json.Unmarshal(pageOne.Body.Bytes(), &one); err != nil || len(one.AddedIDs) != 2 || one.NextCursor != "2" || one.RemovedTotal != 1 || one.ChangedTotal != 1 || one.ChangedAppStateTotal != 1 {
		t.Fatalf("first page %+v err=%v", one, err)
	}
	pageTwo := request(second, "&cursor="+one.NextCursor)
	var two domain.SceneDiffPage
	if pageTwo.Code != 200 || json.Unmarshal(pageTwo.Body.Bytes(), &two) != nil || len(two.RemovedIDs) != 1 || len(two.ChangedIDs) != 1 || two.NextCursor != "4" {
		t.Fatalf("second page %d %+v", pageTwo.Code, two)
	}
	pageThree := request(first, "&cursor="+two.NextCursor)
	var three domain.SceneDiffPage
	if pageThree.Code != 200 || json.Unmarshal(pageThree.Body.Bytes(), &three) != nil || len(three.ChangedAppStateFields) != 1 || three.NextCursor != "" {
		t.Fatalf("third page %d %+v", pageThree.Code, three)
	}
	for _, token := range []string{versionOnly, sceneOnly, foreignTarget} {
		if response := request(token, ""); response.Code < 400 {
			t.Fatalf("under-scoped or foreign key read diff: %d", response.Code)
		}
	}
	foreignRequest := httptest.NewRequest("GET", strings.Replace(path, ref.WorkspaceID.String(), uuid.NewString(), 1), nil)
	foreignRequest.Header.Set("Authorization", "Bearer "+first)
	foreignResponse := httptest.NewRecorder()
	routes.ServeHTTP(foreignResponse, foreignRequest)
	if foreignResponse.Code < 400 {
		t.Fatalf("foreign workspace diff: %d", foreignResponse.Code)
	}
	if response := request(first, "&cursor=01"); response.Code != 400 {
		t.Fatalf("noncanonical cursor: %d", response.Code)
	}
	if response := request(first, "&cursor=1&extra=1"); response.Code != 400 {
		t.Fatalf("unknown query: %d", response.Code)
	}
	if response := request(first, "&cursor=1&againstSequence=9"); response.Code != 400 {
		t.Fatalf("duplicate sequence query: %d", response.Code)
	}
	remote.response = json.RawMessage(`{"sequence":"9","content":{"elements":[],"appState":{},"files":{}}}`)
	if response := request(first, "&cursor=2"); response.Code != 409 {
		t.Fatalf("stale scene sequence: %d", response.Code)
	}
	remote.response = projection
	secondPrincipal, err := agents.AuthenticateAgent(context.Background(), second)
	if err != nil {
		t.Fatal(err)
	}
	remote.afterCall = func() {
		mustExec(t, repo.db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", secondPrincipal.GrantID)
		remote.afterCall = nil
	}
	if response := request(second, ""); response.Code < 400 {
		t.Fatalf("revoked during projection: %d", response.Code)
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=false WHERE workspace_id=?", ref.WorkspaceID)
	if response := request(first, ""); response.Code < 400 {
		t.Fatalf("disabled version policy: %d", response.Code)
	}
	mustExec(t, repo.db, "UPDATE workspace_feature_policies SET versions_enabled=true WHERE workspace_id=?", ref.WorkspaceID)
	mustExec(t, repo.db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", firstPrincipal.GrantID)
	if response := request(first, ""); response.Code < 400 {
		t.Fatalf("revoked key: %d", response.Code)
	}
	var audited int64
	if err := repo.db.Table("agent_operation_audit").Where("tool=? AND scope=?", "diff_scene_version", domain.ScopeVersionRead).Count(&audited).Error; err != nil || audited < 6 {
		t.Fatalf("diff audit count=%d err=%v", audited, err)
	}
	down, err := os.ReadFile("../../../migrations/000059_agent_version_diff.down.sql")
	if err != nil || repo.db.Exec(string(down)).Error == nil {
		t.Fatalf("diff audit rollback was allowed: %v", err)
	}
}

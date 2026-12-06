package postgres

import (
	"context"
	"devtool/internal/delivery/http/handler"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/json"
	"github.com/google/uuid"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestAgentFeatureActivityRoutesAndLiveAuthority(t *testing.T) {
	db := accessTestDB(t, 69)
	migration, err := os.ReadFile("../../../migrations/000070_agent_feature_activity.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, string(migration))
	owner, otherOwner, workspace := accessFixture(t, db)
	otherWorkspace, scene, sibling, foreign, deleted := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	mustExec(t, db, "INSERT INTO workspaces(id,name,owner_id) VALUES (?,'Other',?)", otherWorkspace, otherOwner)
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Scene'),(?,?,'Sibling'),(?,?,'Foreign'),(?,?,'Deleted')", scene, workspace, sibling, workspace, foreign, otherWorkspace, deleted, workspace)
	mustExec(t, db, "UPDATE scenes SET deleted_at=now() WHERE id=?", deleted)
	mustExec(t, db, "UPDATE workspace_feature_policies SET activity_enabled=true WHERE workspace_id=?", workspace)
	for _, id := range []*uuid.UUID{nil, &scene, &scene, &sibling, &deleted, &foreign} {
		w := workspace
		if id != nil && *id == foreign {
			w = otherWorkspace
		}
		mustExec(t, db, `INSERT INTO workspace_events(workspace_id,scene_id,actor_kind,actor_id,kind,source,source_key,safe_metadata) VALUES (?,?,'user',?,'comment.created','agent_activity_test',?,'{"safe":"yes"}')`, w, id, owner.String(), uuid.NewString())
	}
	access, err := usecase.NewAccessService(NewAccessRepository(db))
	if err != nil {
		t.Fatal(err)
	}
	agents := usecase.NewAgentService(NewAgentRepository(db), access)
	features := usecase.NewFeatureService(NewFeatureRepository(db), access)
	agents.SetActivityService(usecase.NewActivityService(NewActivityRepository(db), features, access))
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	keyFor := func(scopes []string, targets []uuid.UUID) domain.KeyOnce {
		key, e := agents.CreateAgentKey(context.Background(), owner, scopes, domain.AgentTargets{WorkspaceID: workspace, SceneIDs: targets})
		if e != nil {
			t.Fatal(e)
		}
		return key
	}
	first := keyFor([]string{domain.ScopeActivityRead}, nil)
	second := keyFor([]string{domain.ScopeActivityRead}, []uuid.UUID{scene})
	readOnly := keyFor([]string{domain.ScopeSceneRead, domain.ScopeWorkspaceRead}, nil)
	base := "/workspaces/" + workspace.String()
	scenePath := base + "/scenes/" + scene.String() + "/feature-activity"
	request := func(key, path string, status int) domain.ActivityPage {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("Authorization", "Bearer "+key)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		if out.Code != status {
			t.Fatalf("%s: %d want %d: %s", path, out.Code, status, out.Body.String())
		}
		var page domain.ActivityPage
		if status == 200 {
			if err := json.Unmarshal(out.Body.Bytes(), &page); err != nil {
				t.Fatal(err)
			}
			if out.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("missing no-store")
			}
		}
		return page
	}
	page := request(first.Key, base+"/activity?limit=1", 200)
	if len(page.Items) != 1 || page.NextCursor == "" || page.RetainedSince == nil {
		t.Fatalf("bad first page %+v", page)
	}
	next := request(first.Key, base+"/activity?limit=50&cursor="+page.NextCursor, 200)
	if len(next.Items) != 3 {
		t.Fatalf("visible count %d", len(next.Items))
	}
	for _, item := range append(page.Items, next.Items...) {
		if item.WorkspaceID != workspace || item.SceneID != nil && *item.SceneID == deleted || item.SafeMetadata["safe"] != "yes" {
			t.Fatalf("leak %+v", item)
		}
	}
	scoped := request(second.Key, scenePath, 200)
	if len(scoped.Items) != 2 {
		t.Fatalf("scene items %+v", scoped)
	}
	for _, item := range scoped.Items {
		if item.SceneID == nil || *item.SceneID != scene {
			t.Fatal("workspace event leaked")
		}
	}
	request(second.Key, base+"/activity", 404)
	request(second.Key, base+"/scenes/"+sibling.String()+"/feature-activity", 404)
	request(first.Key, base+"/scenes/"+foreign.String()+"/feature-activity", 404)
	request(first.Key, base+"/scenes/"+deleted.String()+"/feature-activity", 404)
	request(first.Key, "/workspaces/"+otherWorkspace.String()+"/activity", 404)
	request(readOnly.Key, base+"/activity", 403)
	for _, query := range []string{"limit=0", "limit=51", "limit=x", "limit=", "limit=1&limit=2", "cursor=invalid", "cursor=" + strings.Repeat("a", 513), "cursor=a&cursor=b"} {
		request(first.Key, base+"/activity?"+query, 400)
	}
	for n := 0; n < 30; n++ {
		mustExec(t, db, `INSERT INTO workspace_events(workspace_id,scene_id,actor_kind,actor_id,kind,source,source_key) VALUES (?,?,'user',?,'comment.created','agent_activity_test',?)`, workspace, scene, owner.String(), uuid.NewString())
	}
	if p := request(first.Key, base+"/activity", 200); len(p.Items) != 25 || p.NextCursor == "" {
		t.Fatalf("default page %+v", p)
	}
	if p := request(second.Key, scenePath+"?limit=50", 200); len(p.Items) != 32 || p.NextCursor != "" {
		t.Fatalf("max scene page %+v", p)
	}
	principalLive, e := agents.AuthenticateAgent(context.Background(), second.Key)
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, `UPDATE agent_keys SET scopes='["scene:read"]'::jsonb WHERE id=?`, second.ID)
	if _, e = agents.ListSceneFeatureActivity(context.Background(), principalLive, domain.SceneRef{WorkspaceID: workspace, SceneID: scene}, "", 25); e == nil {
		t.Fatal("cached principal retained removed scope")
	}
	mustExec(t, db, `UPDATE agent_keys SET scopes='["activity:read"]'::jsonb,scene_ids=?::jsonb WHERE id=?`, `["`+sibling.String()+`"]`, second.ID)
	if _, e = agents.ListSceneFeatureActivity(context.Background(), principalLive, domain.SceneRef{WorkspaceID: workspace, SceneID: scene}, "", 25); e == nil {
		t.Fatal("cached principal retained removed target")
	}
	if principalLive.Kind != domain.PrincipalAgent || principalLive.UserID != nil {
		t.Fatal("agent principal changed")
	}
	mustExec(t, db, `UPDATE agent_keys SET scene_ids=?::jsonb WHERE id=?`, `["`+scene.String()+`"]`, second.ID)
	mustExec(t, db, "UPDATE workspace_feature_policies SET activity_enabled=false WHERE workspace_id=?", workspace)
	request(first.Key, base+"/activity", 403)
	request(second.Key, scenePath, 403)
	mustExec(t, db, "UPDATE workspace_feature_policies SET activity_enabled=true WHERE workspace_id=?", workspace)
	mustExec(t, db, "UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id=?", workspace, owner)
	request(first.Key, base+"/activity", 403)
	request(second.Key, scenePath, 403)
	mustExec(t, db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", workspace, owner)
	principal, e := agents.AuthenticateAgent(context.Background(), second.Key)
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, db, "UPDATE agent_keys SET revoked_at=now() WHERE id=?", second.ID)
	if _, e = agents.ListSceneFeatureActivity(context.Background(), principal, domain.SceneRef{WorkspaceID: workspace, SceneID: scene}, "", 25); e == nil {
		t.Fatal("previously authenticated revoked key accepted")
	}
	request(second.Key, scenePath, 401)
	var audits []domain.AgentOperationAudit
	if e := db.Where("tool IN ?", []string{"list_workspace_activity", "list_scene_feature_activity"}).Find(&audits).Error; e != nil {
		t.Fatal(e)
	}
	seen := map[uuid.UUID]bool{}
	denied, invalid := false, false
	for _, a := range audits {
		if a.Scope != domain.ScopeActivityRead || a.PrincipalID != "agent:"+a.KeyID.String() || a.RequestedWorkspaceID == nil {
			t.Fatalf("audit %+v", a)
		}
		if a.Tool == "list_scene_feature_activity" && a.SceneID == nil {
			t.Fatal("missing scene audit")
		}
		seen[a.KeyID] = true
		denied = denied || a.Outcome == "denied"
		invalid = invalid || a.Outcome == "invalid"
	}
	if !seen[first.ID] || !seen[second.ID] || !denied || !invalid {
		t.Fatalf("audit coverage %+v", audits)
	}
	down, e := os.ReadFile("../../../migrations/000070_agent_feature_activity.down.sql")
	if e != nil {
		t.Fatal(e)
	}
	if db.Exec(string(down)).Error == nil {
		t.Fatal("rollback erased audit compatibility")
	}
}

func TestAgentFeatureActivityMigrationRoundTrip(t *testing.T) {
	db := accessTestDB(t, 69)
	for _, suffix := range []string{"up", "down", "up"} {
		data, e := os.ReadFile("../../../migrations/000070_agent_feature_activity." + suffix + ".sql")
		if e != nil {
			t.Fatal(e)
		}
		mustExec(t, db, string(data))
	}
}

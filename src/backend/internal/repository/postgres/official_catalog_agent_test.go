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

func TestAgentOfficialCatalogRoutesAndAuthority(t *testing.T) {
	db, libraries, owner, _, workspaceID := catalogFixture(t)
	auditMigration, err := os.ReadFile("../../../migrations/000066_agent_library_catalog.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, db, string(auditMigration))
	access, err := usecase.NewAccessService(NewAccessRepository(db))
	if err != nil {
		t.Fatal(err)
	}
	repo := NewAgentRepository(db)
	agents := usecase.NewAgentService(repo, access)
	sceneID := uuid.New()
	mustExec(t, db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,'Agent catalog scene')", sceneID, workspaceID)
	agents.SetLibraryService(libraries)
	routes := handler.NewAgentHandler(agents, nil, access).Routes()
	key := func(scope string, scenes ...uuid.UUID) domain.KeyOnce {
		value, err := agents.CreateAgentKey(context.Background(), owner, []string{scope}, domain.AgentTargets{WorkspaceID: workspaceID, SceneIDs: scenes})
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
	reader, writer, other := key(domain.ScopeLibraryRead), key(domain.ScopeLibraryManage), key(domain.ScopeWorkspaceRead)
	secondWriter := key(domain.ScopeLibraryManage)
	for _, scope := range []string{domain.ScopeLibraryRead, domain.ScopeLibraryManage} {
		if _, err := agents.CreateAgentKey(context.Background(), owner, []string{scope}, domain.AgentTargets{WorkspaceID: workspaceID, SceneIDs: []uuid.UUID{sceneID}}); err == nil {
			t.Fatalf("scene-targeted %s key accepted", scope)
		}
	}
	targeted := key(domain.ScopeSceneRead, sceneID)
	base := "/workspaces/" + workspaceID.String()
	request := func(method, path, token, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+token)
		out := httptest.NewRecorder()
		routes.ServeHTTP(out, req)
		return out
	}
	catalog := request("GET", base+"/library-catalog?offset=0&limit=5", reader.Key, "")
	if catalog.Code != 200 || strings.Contains(catalog.Body.String(), `"elements":`) {
		t.Fatalf("catalog: %d %s", catalog.Code, catalog.Body.String())
	}
	var listed domain.LibraryCatalog
	if err := json.Unmarshal(catalog.Body.Bytes(), &listed); err != nil || len(listed.Items) != 5 || listed.Items[1].Compatible {
		t.Fatalf("catalog metadata: %v %+v", err, listed)
	}
	for _, path := range []string{base + "/library-catalog?offset=0&unknown=1", base + "/library-catalog?limit=2&limit=3", base + "/libraries?q=x&unknown=1"} {
		if got := request("GET", path, reader.Key, ""); got.Code != 400 {
			t.Fatalf("unknown/duplicate query accepted: %d %s", got.Code, got.Body.String())
		}
	}
	for _, bad := range []domain.KeyOnce{writer, other, targeted} {
		if got := request("GET", base+"/library-catalog", bad.Key, ""); got.Code != 403 {
			t.Fatalf("read scope: %d %s", got.Code, got.Body.String())
		}
	}
	id := uuid.NewString()
	body := `{"catalogId":"excalidraw-network-elements","nativeItemId":"73ztXLjcjqqvuzBxSEijT","requestId":"` + id + `"}`
	path := base + "/library-catalog/install"
	for _, bad := range []domain.KeyOnce{reader, other, targeted} {
		if got := request("POST", path, bad.Key, body); got.Code != 403 {
			t.Fatalf("write scope: %d %s", got.Code, got.Body.String())
		}
	}
	first := request("POST", path, writer.Key, body)
	if first.Code != 201 {
		t.Fatalf("install: %d %s", first.Code, first.Body.String())
	}
	retry := request("POST", path, writer.Key, body)
	if retry.Code != 201 || retry.Body.String() != first.Body.String() {
		t.Fatalf("retry: %d %s", retry.Code, retry.Body.String())
	}
	changed := strings.Replace(body, "73ztXLjcjqqvuzBxSEijT", "21i78QthxO5cd9Y-hppnm", 1)
	if got := request("POST", path, writer.Key, changed); got.Code != 409 {
		t.Fatalf("changed: %d %s", got.Code, got.Body.String())
	}
	if got := request("POST", path, secondWriter.Key, body); got.Code != 409 {
		t.Fatalf("cross-key replay: %d %s", got.Code, got.Body.String())
	}
	catalogCounts(t, db, 1)
	var successfulAudit int64
	if err := db.Table("agent_operation_audit").Where("tool=? AND scope=? AND outcome=? AND principal_id=?", "install_catalog_library_item", domain.ScopeLibraryManage, "success", "agent:"+writer.ID.String()).Count(&successfulAudit).Error; err != nil || successfulAudit != 2 {
		t.Fatalf("success audit count=%d err=%v", successfulAudit, err)
	}
	principal, err := agents.AuthenticateAgent(context.Background(), writer.Key)
	if err != nil {
		t.Fatal(err)
	}
	input := domain.CatalogInstallInput{CatalogID: "excalidraw-network-elements", NativeItemID: "73ztXLjcjqqvuzBxSEijT", RequestID: uuid.MustParse(id)}
	librariesPage := request("GET", base+"/libraries?limit=10", reader.Key, "")
	if librariesPage.Code != 200 || !strings.Contains(librariesPage.Body.String(), "Router") || strings.Contains(librariesPage.Body.String(), `"elements":`) {
		t.Fatalf("libraries: %d %s", librariesPage.Code, librariesPage.Body.String())
	}
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=false WHERE workspace_id=?", workspaceID)
	if _, err := agents.InstallCatalogLibraryItem(context.Background(), principal, workspaceID, input); err == nil {
		t.Fatal("disabled policy returned retained receipt")
	}
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=true WHERE workspace_id=?", workspaceID)
	mustExec(t, db, "UPDATE workspace_members SET role='editor' WHERE workspace_id=? AND user_id=?", workspaceID, owner)
	if _, err := agents.InstallCatalogLibraryItem(context.Background(), principal, workspaceID, input); err == nil {
		t.Fatal("demoted owner returned retained receipt")
	}
	mustExec(t, db, "UPDATE workspace_members SET role='owner' WHERE workspace_id=? AND user_id=?", workspaceID, owner)
	mustExec(t, db, "UPDATE agent_keys SET revoked_at=clock_timestamp() WHERE id=?", writer.ID)
	if _, err := agents.InstallCatalogLibraryItem(context.Background(), principal, workspaceID, input); err == nil {
		t.Fatal("revoked retained principal returned receipt")
	}
	if got := request("POST", path, writer.Key, body); got.Code < 400 {
		t.Fatalf("revoked retry: %d", got.Code)
	}
	mustExec(t, db, "CREATE FUNCTION fail_agent_catalog_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$; CREATE TRIGGER fail_agent_catalog_audit BEFORE INSERT ON agent_operation_audit FOR EACH ROW EXECUTE FUNCTION fail_agent_catalog_audit()")
	newInput := domain.CatalogInstallInput{CatalogID: "excalidraw-network-elements", NativeItemID: "21i78QthxO5cd9Y-hppnm", RequestID: uuid.New()}
	secondPrincipal, err := agents.AuthenticateAgent(context.Background(), secondWriter.Key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = agents.InstallCatalogLibraryItem(context.Background(), secondPrincipal, workspaceID, newInput); err == nil {
		t.Fatal("audit failure committed catalog install")
	}
	catalogCounts(t, db, 1)
	mustExec(t, db, "DROP TRIGGER fail_agent_catalog_audit ON agent_operation_audit; DROP FUNCTION fail_agent_catalog_audit()")
	mustExec(t, db, "UPDATE workspace_feature_policies SET libraries_enabled=false WHERE workspace_id=?", workspaceID)
	if got := request("GET", base+"/library-catalog", reader.Key, ""); got.Code != 403 {
		t.Fatalf("disabled catalog: %d %s", got.Code, got.Body.String())
	}
	var count int64
	if err := db.Table("agent_operation_audit").Where("tool IN ?", []string{"list_catalog_library_items", "install_catalog_library_item", "list_workspace_libraries"}).Count(&count).Error; err != nil || count < 5 {
		t.Fatalf("audit count=%d err=%v", count, err)
	}
	down, err := os.ReadFile("../../../migrations/000066_agent_library_catalog.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Exec(string(down)).Error; err == nil {
		t.Fatal("audit down removed retained rows")
	}
}

package postgres

import (
	"context"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
)

type recordingAgentCollab struct {
	calls     int
	operation string
	envelope  map[string]any
	fault     error
}

func (remote *recordingAgentCollab) Call(_ domain.Context, operation string, _ domain.SceneRef, envelope map[string]any, _ int64) (json.RawMessage, error) {
	remote.calls++
	remote.operation, remote.envelope = operation, envelope
	if remote.fault != nil {
		return nil, remote.fault
	}
	return json.RawMessage(`{"requestId":"bridge-test","sequence":"1","stateVector":""}`), nil
}

func TestAgentSceneContentSearchBridgeChecksScopeAndAudits(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	keyFor := func(scope string) (domain.AgentKey, domain.Principal) {
		issued, err := agents.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		principal, err := agents.AuthenticateAgent(ctx, issued.Key)
		if err != nil {
			t.Fatal(err)
		}
		return issued.AgentKey, principal
	}
	readKey, read := keyFor(domain.ScopeSceneRead)
	_, write := keyFor(domain.ScopeSceneWrite)
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,?)", other, ref.WorkspaceID, "Other")
	targetedKey, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneRead}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{ref.SceneID}})
	if err != nil {
		t.Fatal(err)
	}
	targeted, err := agents.AuthenticateAgent(ctx, targetedKey.Key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := bridge.SearchContent(ctx, targeted, domain.SceneRef{WorkspaceID: ref.WorkspaceID, SceneID: other}, usecase.AgentSearchContentInput{Types: []string{"rectangle"}, Limit: 25}); !errors.Is(err, domain.ErrInaccessible) || remote.calls != 0 {
		t.Fatalf("targeted key crossed scene: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.SearchContent(ctx, read, ref, usecase.AgentSearchContentInput{Limit: 25}); !errors.Is(err, domain.ErrAgentInput) || remote.calls != 0 {
		t.Fatalf("unfiltered search reached collab: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.SearchContent(ctx, write, ref, usecase.AgentSearchContentInput{Query: "label", Limit: 25}); err == nil || remote.calls != 0 {
		t.Fatalf("write-only key reached search: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.SearchContent(ctx, read, ref, usecase.AgentSearchContentInput{Query: "label", Types: []string{"text"}, Limit: 25}); err != nil || remote.calls != 1 || remote.operation != "search-content" || remote.envelope["query"] != "label" {
		t.Fatalf("authorized search: calls=%d operation=%s envelope=%v err=%v", remote.calls, remote.operation, remote.envelope, err)
	}
	var count int64
	if err := r.db.Table("agent_operation_audit").Where("key_id=? AND tool='search_scene_content' AND scope=?", readKey.ID, domain.ScopeSceneRead).Count(&count).Error; err != nil || count != 2 {
		t.Fatalf("search audit count=%d err=%v", count, err)
	}
	remote.fault = &domain.AgentCollabError{Status: 400, Code: "INVALID_INPUT"}
	if _, err := bridge.SearchContent(ctx, read, ref, usecase.AgentSearchContentInput{Query: "label", Limit: 25}); err == nil {
		t.Fatal("invalid cursor response was accepted")
	}
	var invalidAudit struct{ Outcome string }
	if err := r.db.Table("agent_operation_audit").Select("outcome").Where("key_id=? AND tool='search_scene_content'", readKey.ID).Order("created_at DESC").First(&invalidAudit).Error; err != nil || invalidAudit.Outcome != "invalid" {
		t.Fatalf("remote invalid input audit=%+v err=%v", invalidAudit, err)
	}
	remote.fault = nil
	if err := agents.RevokeKey(ctx, owner, ref.WorkspaceID, readKey.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := bridge.SearchContent(ctx, read, ref, usecase.AgentSearchContentInput{Types: []string{"rectangle"}, Limit: 25}); !errors.Is(err, domain.ErrAgentCredential) || remote.calls != 2 {
		t.Fatalf("revoked search: calls=%d err=%v", remote.calls, err)
	}
	down, err := os.ReadFile("../../../migrations/000045_agent_scene_search.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("down migration discarded search audit rows")
	}
}

func TestAgentCanvasSettingsBridgeBindsToolAndWriteScope(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	migration, err := os.ReadFile("../../../migrations/000060_agent_canvas_settings.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(migration))
	ctx := context.Background()
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	principal := func(scope string) domain.Principal {
		key, err := agents.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		p, err := agents.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	write, read := principal(domain.ScopeSceneWrite), principal(domain.ScopeSceneRead)
	command := func(op string) usecase.AgentCommandInput {
		payload, _ := json.Marshal(map[string]any{
			"workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "requestId": uuid.NewString(), "expectedSequence": "0",
			"commands": []map[string]any{{"op": op, "settings": map[string]any{"theme": "dark"}}},
		})
		return usecase.AgentCommandInput{Tool: "set_canvas_settings", MutationBase64: base64.StdEncoding.EncodeToString(payload)}
	}
	if _, err := bridge.Commands(ctx, write, ref, command("patch")); !errors.Is(err, domain.ErrAgentInput) || remote.calls != 0 {
		t.Fatalf("mismatched operation reached writer: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.Commands(ctx, read, ref, command("canvas-settings")); err == nil || remote.calls != 0 {
		t.Fatalf("read key reached writer: calls=%d err=%v", remote.calls, err)
	}
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,?)", other, ref.WorkspaceID, "Other scene")
	targetKey, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{other}})
	if err != nil {
		t.Fatal(err)
	}
	targeted, err := agents.AuthenticateAgent(ctx, targetKey.Key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := bridge.Commands(ctx, targeted, ref, command("canvas-settings")); err == nil || remote.calls != 0 {
		t.Fatalf("foreign-scene target reached writer: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.Commands(ctx, write, ref, command("canvas-settings")); err != nil || remote.calls != 1 || remote.operation != "commands" {
		t.Fatalf("write key: calls=%d operation=%s err=%v", remote.calls, remote.operation, err)
	}
	mustExec(t, r.db, "UPDATE agent_keys SET revoked_at=now() WHERE id=?", strings.TrimPrefix(write.ID, "agent:"))
	if _, err := bridge.Commands(ctx, write, ref, command("canvas-settings")); err == nil || remote.calls != 1 {
		t.Fatalf("revoked key reached writer: calls=%d err=%v", remote.calls, err)
	}
	var count int64
	if err := r.db.Table("agent_operation_audit").Where("tool='set_canvas_settings' AND scope=? AND outcome='success'", domain.ScopeSceneWrite).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("audit count=%d err=%v", count, err)
	}
	down, err := os.ReadFile("../../../migrations/000060_agent_canvas_settings.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("down migration discarded canvas-settings audit")
	}
}

func TestAgentElementOrderBridgeBindsToolAndWriteScope(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	migration, err := os.ReadFile("../../../migrations/000061_agent_element_order.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(migration))
	ctx := context.Background()
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	principal := func(scope string) domain.Principal {
		key, err := agents.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		p, err := agents.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	write, read := principal(domain.ScopeSceneWrite), principal(domain.ScopeSceneRead)
	command := func(op string) usecase.AgentCommandInput {
		payload, _ := json.Marshal(map[string]any{
			"workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "requestId": uuid.NewString(), "expectedSequence": "0",
			"commands": []map[string]any{{"op": op, "elementIds": []string{"back", "front"}}},
		})
		return usecase.AgentCommandInput{Tool: "reorder_elements", MutationBase64: base64.StdEncoding.EncodeToString(payload)}
	}
	if _, err := bridge.Commands(ctx, write, ref, command("patch")); !errors.Is(err, domain.ErrAgentInput) || remote.calls != 0 {
		t.Fatalf("mismatched operation reached writer: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.Commands(ctx, read, ref, command("element-order")); !errors.Is(err, domain.ErrAccessDenied) || remote.calls != 0 {
		t.Fatalf("read key reached writer: calls=%d err=%v", remote.calls, err)
	}
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,?)", other, ref.WorkspaceID, "Other scene")
	targetKey, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{other}})
	if err != nil {
		t.Fatal(err)
	}
	targeted, err := agents.AuthenticateAgent(ctx, targetKey.Key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := bridge.Commands(ctx, targeted, ref, command("element-order")); !errors.Is(err, domain.ErrInaccessible) || remote.calls != 0 {
		t.Fatalf("foreign-scene target reached writer: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.Commands(ctx, write, ref, command("element-order")); err != nil || remote.calls != 1 || remote.operation != "commands" {
		t.Fatalf("write key: calls=%d operation=%s err=%v", remote.calls, remote.operation, err)
	}
	mustExec(t, r.db, "UPDATE agent_keys SET revoked_at=now() WHERE id=?", strings.TrimPrefix(write.ID, "agent:"))
	if _, err := bridge.Commands(ctx, write, ref, command("element-order")); !errors.Is(err, domain.ErrAgentCredential) || remote.calls != 1 {
		t.Fatalf("revoked key reached writer: calls=%d err=%v", remote.calls, err)
	}
	for _, expected := range []struct {
		outcome, failure string
		count            int64
	}{
		{"invalid", "INVALID_INPUT", 1},
		{"denied", "ACCESS_DENIED", 1},
		{"denied", "NOT_FOUND", 1},
		{"denied", "UNAUTHENTICATED", 1},
	} {
		var count int64
		if err := r.db.Table("agent_operation_audit").Where("tool=? AND scope=? AND outcome=? AND failure_class=?", "reorder_elements", domain.ScopeSceneWrite, expected.outcome, expected.failure).Count(&count).Error; err != nil || count != expected.count {
			t.Fatalf("audit %s/%s count=%d want=%d err=%v", expected.outcome, expected.failure, count, expected.count, err)
		}
	}
	var count int64
	if err := r.db.Table("agent_operation_audit").Where("tool='reorder_elements' AND scope=? AND outcome='success'", domain.ScopeSceneWrite).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("audit count=%d err=%v", count, err)
	}
	down, err := os.ReadFile("../../../migrations/000061_agent_element_order.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil || !strings.Contains(err.Error(), "agent element-order audit exists") {
		t.Fatalf("down migration did not preserve element-order audit: %v", err)
	}
}

func TestAgentElementOrderBridgeBindsExactScene(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	migration, err := os.ReadFile("../../../migrations/000061_agent_element_order.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(migration))
	ctx := context.Background()
	key, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := agents.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	for _, target := range []domain.SceneRef{
		{WorkspaceID: ref.WorkspaceID, SceneID: uuid.New()},
		{WorkspaceID: uuid.New(), SceneID: ref.SceneID},
	} {
		payload, err := json.Marshal(map[string]any{
			"workspaceId": target.WorkspaceID.String(), "sceneId": target.SceneID.String(), "requestId": uuid.NewString(), "expectedSequence": "0",
			"commands": []map[string]any{{"op": "element-order", "elementIds": []string{"back", "front"}}},
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := bridge.Commands(ctx, principal, ref, usecase.AgentCommandInput{Tool: "reorder_elements", MutationBase64: base64.StdEncoding.EncodeToString(payload)}); !errors.Is(err, domain.ErrAgentInput) || remote.calls != 0 {
			t.Fatalf("foreign payload reached writer: calls=%d err=%v", remote.calls, err)
		}
	}
}

func TestAgentElementOrderMigrationRoundTripWithoutAudit(t *testing.T) {
	r, _, _, _, _ := agentFixture(t)
	for _, name := range []string{"000060_agent_canvas_settings.up.sql", "000061_agent_element_order.up.sql", "000061_agent_element_order.down.sql", "000061_agent_element_order.up.sql"} {
		migration, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, r.db, string(migration))
		var constraint string
		if err := r.db.Raw("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='agent_operation_audit'::regclass AND conname='agent_operation_audit_tool_check'").Scan(&constraint).Error; err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(constraint, "set_canvas_settings") {
			t.Fatal("migration lost prior canvas-settings audit support")
		}
		wantElementOrder := name == "000061_agent_element_order.up.sql"
		if strings.Contains(constraint, "reorder_elements") != wantElementOrder {
			t.Fatalf("%s: incorrect element-order constraint: %s", name, constraint)
		}
	}
}

func TestAgentElementMoveBridgeBindsToolAndWriteScope(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	migration, err := os.ReadFile("../../../migrations/000062_agent_element_move.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(migration))
	ctx := context.Background()
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	principal := func(scope string) domain.Principal {
		key, err := agents.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		p, err := agents.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	write, read := principal(domain.ScopeSceneWrite), principal(domain.ScopeSceneRead)
	command := func(op string) usecase.AgentCommandInput {
		payload, _ := json.Marshal(map[string]any{
			"workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "requestId": uuid.NewString(), "expectedSequence": "0",
			"commands": []map[string]any{{"op": op, "elementId": "back", "position": "after", "anchorId": "front"}},
		})
		return usecase.AgentCommandInput{Tool: "move_element", MutationBase64: base64.StdEncoding.EncodeToString(payload)}
	}
	if _, err := bridge.Commands(ctx, write, ref, command("patch")); !errors.Is(err, domain.ErrAgentInput) || remote.calls != 0 {
		t.Fatalf("mismatched operation reached writer: calls=%d err=%v", remote.calls, err)
	}
	if _, err := bridge.Commands(ctx, read, ref, command("element-move")); !errors.Is(err, domain.ErrAccessDenied) || remote.calls != 0 {
		t.Fatalf("read key reached writer: calls=%d err=%v", remote.calls, err)
	}
	other := uuid.New()
	mustExec(t, r.db, "INSERT INTO scenes(id,workspace_id,title) VALUES (?,?,?)", other, ref.WorkspaceID, "Other scene")
	targetKey, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID, SceneIDs: []uuid.UUID{other}})
	if err != nil {
		t.Fatal(err)
	}
	targeted, err := agents.AuthenticateAgent(ctx, targetKey.Key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := bridge.Commands(ctx, targeted, ref, command("element-move")); !errors.Is(err, domain.ErrInaccessible) || remote.calls != 0 {
		t.Fatalf("foreign-scene target reached writer: calls=%d err=%v", remote.calls, err)
	}
	accepted := command("element-move")
	if _, err := bridge.Commands(ctx, write, ref, accepted); err != nil || remote.calls != 1 || remote.operation != "commands" {
		t.Fatalf("write key: calls=%d operation=%s err=%v", remote.calls, remote.operation, err)
	}
	if remote.envelope["mutationBase64"] != accepted.MutationBase64 || remote.envelope["grant"] == "" {
		t.Fatalf("writer did not receive the original signed move: %v", remote.envelope)
	}
	mustExec(t, r.db, "UPDATE agent_keys SET revoked_at=now() WHERE id=?", strings.TrimPrefix(write.ID, "agent:"))
	if _, err := bridge.Commands(ctx, write, ref, command("element-move")); !errors.Is(err, domain.ErrAgentCredential) || remote.calls != 1 {
		t.Fatalf("revoked key reached writer: calls=%d err=%v", remote.calls, err)
	}
	for _, expected := range []struct {
		outcome, failure string
		count            int64
	}{
		{"invalid", "INVALID_INPUT", 1},
		{"denied", "ACCESS_DENIED", 1},
		{"denied", "NOT_FOUND", 1},
		{"denied", "UNAUTHENTICATED", 1},
	} {
		var count int64
		if err := r.db.Table("agent_operation_audit").Where("tool=? AND scope=? AND outcome=? AND failure_class=?", "move_element", domain.ScopeSceneWrite, expected.outcome, expected.failure).Count(&count).Error; err != nil || count != expected.count {
			t.Fatalf("audit %s/%s count=%d want=%d err=%v", expected.outcome, expected.failure, count, expected.count, err)
		}
	}
	var count int64
	if err := r.db.Table("agent_operation_audit").Where("tool='move_element' AND scope=? AND outcome='success'", domain.ScopeSceneWrite).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("audit count=%d err=%v", count, err)
	}
	down, err := os.ReadFile("../../../migrations/000062_agent_element_move.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err := r.db.Exec(string(down)).Error; err == nil || !strings.Contains(err.Error(), "agent element-move audit exists") {
		t.Fatalf("down migration did not preserve element-move audit: %v", err)
	}
	if err := r.db.Table("agent_operation_audit").Where("tool=?", "move_element").Count(&count).Error; err != nil || count != 5 {
		t.Fatalf("guard changed audit history: count=%d want=5 err=%v", count, err)
	}
}

func TestAgentElementMoveBridgeBindsExactScene(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	migration, err := os.ReadFile("../../../migrations/000062_agent_element_move.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	mustExec(t, r.db, string(migration))
	ctx := context.Background()
	key, err := agents.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if err != nil {
		t.Fatal(err)
	}
	principal, err := agents.AuthenticateAgent(ctx, key.Key)
	if err != nil {
		t.Fatal(err)
	}
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	for _, target := range []domain.SceneRef{
		{WorkspaceID: ref.WorkspaceID, SceneID: uuid.New()},
		{WorkspaceID: uuid.New(), SceneID: ref.SceneID},
	} {
		payload, err := json.Marshal(map[string]any{
			"workspaceId": target.WorkspaceID.String(), "sceneId": target.SceneID.String(), "requestId": uuid.NewString(), "expectedSequence": "0",
			"commands": []map[string]any{{"op": "element-move", "elementId": "back", "position": "after", "anchorId": "front"}},
		})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := bridge.Commands(ctx, principal, ref, usecase.AgentCommandInput{Tool: "move_element", MutationBase64: base64.StdEncoding.EncodeToString(payload)}); !errors.Is(err, domain.ErrAgentInput) || remote.calls != 0 {
			t.Fatalf("foreign payload reached writer: calls=%d err=%v", remote.calls, err)
		}
	}
	var count int64
	if err := r.db.Table("agent_operation_audit").Where("tool=? AND scope=? AND outcome=? AND failure_class=?", "move_element", domain.ScopeSceneWrite, "invalid", "INVALID_INPUT").Count(&count).Error; err != nil || count != 2 {
		t.Fatalf("foreign payload audit count=%d want=2 err=%v", count, err)
	}
}

func TestAgentElementMoveMigrationRoundTripWithoutAudit(t *testing.T) {
	r, _, _, _, _ := agentFixture(t)
	for _, name := range []string{"000061_agent_element_order.up.sql", "000062_agent_element_move.up.sql", "000062_agent_element_move.down.sql", "000062_agent_element_move.up.sql"} {
		migration, err := os.ReadFile("../../../migrations/" + name)
		if err != nil {
			t.Fatal(err)
		}
		mustExec(t, r.db, string(migration))
		var constraint string
		if err := r.db.Raw("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='agent_operation_audit'::regclass AND conname='agent_operation_audit_tool_check'").Scan(&constraint).Error; err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(constraint, "set_canvas_settings") || !strings.Contains(constraint, "reorder_elements") {
			t.Fatal("migration lost prior canvas-settings or element-order audit support")
		}
		wantElementMove := name == "000062_agent_element_move.up.sql"
		if strings.Contains(constraint, "move_element") != wantElementMove {
			t.Fatalf("%s: incorrect element-move constraint: %s", name, constraint)
		}
	}
}

func TestAgentAddElementsBridgeRejectsWrongOpAndReadOnlyKey(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	rooms, err := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	if err != nil {
		t.Fatal(err)
	}
	caps, err := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	principal := func(scope string) domain.Principal {
		key, e := agents.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if e != nil {
			t.Fatal(e)
		}
		p, e := agents.AuthenticateAgent(ctx, key.Key)
		if e != nil {
			t.Fatal(e)
		}
		return p
	}
	write, read := principal(domain.ScopeSceneWrite), principal(domain.ScopeSceneRead)
	command := func(op, requestID string) usecase.AgentCommandInput {
		payload, e := json.Marshal(map[string]any{
			"workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(),
			"requestId": requestID, "expectedSequence": "0",
			"commands": []map[string]any{{"op": op, "elements": []any{}}},
		})
		if e != nil {
			t.Fatal(e)
		}
		return usecase.AgentCommandInput{Tool: "add_elements", MutationBase64: base64.StdEncoding.EncodeToString(payload)}
	}
	if _, err = bridge.Commands(ctx, write, ref, command("patch", "wrong-op")); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("add_elements accepted patch op: %v", err)
	}
	if _, err = bridge.Commands(ctx, read, ref, command("add", "read-only")); err == nil {
		t.Fatal("read-only key accepted add_elements")
	}
	if remote.calls != 0 {
		t.Fatalf("denied commands reached collaboration writer %d times", remote.calls)
	}
	if _, err = bridge.Commands(ctx, write, ref, command("add", "valid-add")); err != nil {
		t.Fatalf("valid add did not reach collaboration writer: %v", err)
	}
	if remote.calls != 1 {
		t.Fatalf("valid add reached collaboration writer %d times", remote.calls)
	}
}

func TestAgentGeneratedBridgeBindsToolKindAndWriteScope(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	keyFor := func(scope string) domain.Principal {
		key, err := agents.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		p, err := agents.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	write, read := keyFor(domain.ScopeSceneWrite), keyFor(domain.ScopeSceneRead)
	command := func(tool, kind string) usecase.AgentCommandInput {
		payload, err := json.Marshal(map[string]any{
			"workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "requestId": uuid.NewString(), "expectedSequence": "0",
			"commands": []map[string]any{{"op": "generated", "objectId": "object-1", "kind": kind, "source": map[string]any{"type": "column"}, "frameId": nil, "elements": []any{map[string]any{"id": "mark-1"}}, "replaceModified": false}},
		})
		if err != nil {
			t.Fatal(err)
		}
		return usecase.AgentCommandInput{Tool: tool, MutationBase64: base64.StdEncoding.EncodeToString(payload)}
	}
	if _, err := bridge.Commands(ctx, write, ref, command("create_chart", "table")); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("chart tool accepted table payload: %v", err)
	}
	if _, err := bridge.Commands(ctx, read, ref, command("create_chart", "chart")); err == nil {
		t.Fatal("read-only key accepted chart write")
	}
	if remote.calls != 0 {
		t.Fatalf("denied generated commands reached writer: %d", remote.calls)
	}
	for _, pair := range []struct{ tool, kind string }{{"create_chart", "chart"}, {"create_table", "table"}} {
		if _, err := bridge.Commands(ctx, write, ref, command(pair.tool, pair.kind)); err != nil {
			t.Fatalf("%s failed: %v", pair.tool, err)
		}
	}
	if remote.calls != 2 || remote.operation != "commands" {
		t.Fatalf("generated commands did not reach writer: %d %s", remote.calls, remote.operation)
	}
	down, err := os.ReadFile("../../../migrations/000046_agent_generated_objects.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded generated-tool audit rows")
	}
}

func TestAgentPresentationOrderCommandScopeAndAudit(t *testing.T) {
	r, agents, access, owner, ref := agentFixture(t)
	ctx := context.Background()
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), access, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(access, nil, nil, []byte(strings.Repeat("g", 32)))
	remote := &recordingAgentCollab{}
	bridge := usecase.NewAgentBridge(agents, rooms, caps, remote)
	keyFor := func(scope string) domain.Principal {
		key, err := agents.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if err != nil {
			t.Fatal(err)
		}
		p, err := agents.AuthenticateAgent(ctx, key.Key)
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	write, read := keyFor(domain.ScopeSceneWrite), keyFor(domain.ScopeSceneRead)
	command := func(op string, ids any) usecase.AgentCommandInput {
		payload, err := json.Marshal(map[string]any{
			"workspaceId": ref.WorkspaceID.String(), "sceneId": ref.SceneID.String(), "requestId": uuid.NewString(), "expectedSequence": "0",
			"commands": []map[string]any{{"op": op, "frameIds": ids}},
		})
		if err != nil {
			t.Fatal(err)
		}
		return usecase.AgentCommandInput{Tool: "reorder_presentation", MutationBase64: base64.StdEncoding.EncodeToString(payload)}
	}
	if _, err := bridge.Commands(ctx, write, ref, command("patch", []string{"one"})); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("accepted wrong command kind: %v", err)
	}
	if _, err := bridge.Commands(ctx, write, ref, command("presentation-order", nil)); !errors.Is(err, domain.ErrAgentInput) {
		t.Fatalf("accepted null frame IDs: %v", err)
	}
	if _, err := bridge.Commands(ctx, read, ref, command("presentation-order", []string{"one"})); err == nil {
		t.Fatal("read key reordered presentation")
	}
	if remote.calls != 0 {
		t.Fatalf("denied commands reached writer: %d", remote.calls)
	}
	if _, err := bridge.Commands(ctx, write, ref, command("presentation-order", []string{})); err != nil {
		t.Fatalf("valid empty deck failed: %v", err)
	}
	if remote.calls != 1 || remote.operation != "commands" {
		t.Fatalf("presentation command not forwarded: %d %s", remote.calls, remote.operation)
	}
	down, err := os.ReadFile("../../../migrations/000047_agent_presentation_order.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if err = r.db.Exec(string(down)).Error; err == nil {
		t.Fatal("downgrade discarded presentation audit row")
	}
}

func TestAgentExportScopeIndependent(t *testing.T) {
	r, s, a, owner, ref := agentFixture(t)
	ctx := context.Background()
	rooms, _ := usecase.NewRoomService(NewShareLinkRepository(r.db), a, []byte(strings.Repeat("r", 32)))
	caps, _ := usecase.NewCapabilityService(a, nil, nil, []byte(strings.Repeat("g", 32)))
	for _, scope := range []string{domain.ScopeSceneRead, domain.ScopeSceneWrite, domain.ScopeSceneExport} {
		key, e := s.CreateAgentKey(ctx, owner, []string{scope}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
		if e != nil {
			t.Fatal(e)
		}
		p, e := s.AuthenticateAgent(ctx, key.Key)
		if e != nil {
			t.Fatal(e)
		}
		room, e := rooms.MintRoomToken(ctx, p, ref)
		if e != nil {
			t.Fatal(e)
		}
		identity, e := rooms.VerifyRoomToken(room.Token)
		if e != nil {
			t.Fatal(e)
		}
		for _, action := range []string{domain.ActionSceneRead, domain.ActionSceneCommand, domain.ActionSceneExport} {
			digest := "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
			grant, e := caps.AuthorizeCommand(ctx, identity.Principal, domain.SceneMutation{WorkspaceID: ref.WorkspaceID.String(), SceneID: ref.SceneID.String(), Action: action, RequestID: "scope-test", PayloadHash: digest})
			allowed := scope == action || (scope == domain.ScopeSceneWrite && action == domain.ActionSceneCommand)
			if allowed && (e != nil || grant.Token == "") {
				t.Fatalf("%s cannot %s: %v", scope, action, e)
			}
			if !allowed && (e == nil || grant.Token != "") {
				t.Fatalf("%s escalated to %s", scope, action)
			}
		}
	}
}
func TestAgentRemoteAuditUncertainty(t *testing.T) {
	r, s, _, owner, ref := agentFixture(t)
	ctx := context.Background()
	key, e := s.CreateAgentKey(ctx, owner, []string{domain.ScopeSceneWrite}, domain.AgentTargets{WorkspaceID: ref.WorkspaceID})
	if e != nil {
		t.Fatal(e)
	}
	p, e := s.AuthenticateAgent(ctx, key.Key)
	if e != nil {
		t.Fatal(e)
	}
	mustExec(t, r.db, "CREATE FUNCTION fail_remote_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit unavailable'; END $$; CREATE TRIGGER fail_remote_audit BEFORE INSERT ON agent_operation_audit FOR EACH ROW EXECUTE FUNCTION fail_remote_audit()")
	called := false
	_, e = s.RunAuditedRemoteOperation(ctx, p, "patch_elements", ref, func(domain.Context) (any, error) { called = true; return map[string]string{"sequence": "1"}, nil })
	if !called || !errors.Is(e, domain.ErrAgentAuditCompletionUncertain) {
		t.Fatalf("lost uncertain completed remote outcome: %v", e)
	}
}

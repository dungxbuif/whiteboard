package postgres

import (
	"context"
	"devtool/internal/domain"
	"devtool/internal/usecase"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

type recordingAgentCollab struct{ calls int }

func (remote *recordingAgentCollab) Call(domain.Context, string, domain.SceneRef, map[string]any, int64) (json.RawMessage, error) {
	remote.calls++
	return json.RawMessage(`{"requestId":"bridge-test","sequence":"1","stateVector":""}`), nil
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

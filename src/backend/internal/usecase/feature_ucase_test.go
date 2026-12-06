package usecase

import (
	"context"
	"devtool/internal/domain"
	"errors"
	"testing"

	"github.com/google/uuid"
)

type featureAccessStub struct {
	decision domain.AccessDecision
	err      error
}
type scopedFeatureAccessStub struct {
	featureAccessStub
	allowedScope string
}

func (s scopedFeatureAccessStub) RequireAgentScope(_ domain.Context, _ domain.Principal, _ domain.SceneRef, scope string) error {
	if scope != s.allowedScope {
		return domain.ErrAccessDenied
	}
	return nil
}

func TestAgentVersionReadNeedsIndependentScopeAndPolicy(t *testing.T) {
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	principal := domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + uuid.NewString()}
	policy := domain.DefaultWorkspaceFeaturePolicy(ref.WorkspaceID)
	policy.VersionsEnabled = true
	access := scopedFeatureAccessStub{featureAccessStub: featureAccessStub{decision: domain.AccessDecision{Access: domain.AccessEdit, Owner: true}}, allowedScope: domain.ScopeVersionRead}
	service := NewFeatureService(featureRepositoryStub{policy: policy}, access)
	if err := service.Require(context.Background(), principal, ref, domain.FeatureVersionRead); err != nil {
		t.Fatalf("version read denied: %v", err)
	}
	access.allowedScope = "scene:read"
	if err := NewFeatureService(featureRepositoryStub{policy: policy}, access).Require(context.Background(), principal, ref, domain.FeatureVersionRead); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("read scope escalated: %v", err)
	}
	policy.VersionsEnabled = false
	access.allowedScope = domain.ScopeVersionRead
	if err := NewFeatureService(featureRepositoryStub{policy: policy}, access).Require(context.Background(), principal, ref, domain.FeatureVersionRead); !errors.Is(err, domain.ErrFeatureDisabled) {
		t.Fatalf("disabled versions admitted: %v", err)
	}
	policy.VersionsEnabled = true
	policy.MemberHistory = false
	access.featureAccessStub.decision = domain.AccessDecision{Access: domain.AccessView}
	if err := NewFeatureService(featureRepositoryStub{policy: policy}, access).Require(context.Background(), principal, ref, domain.FeatureVersionRead); err != nil {
		t.Fatalf("owner agent's read decision should not invoke viewer policy: %v", err)
	}
}

func (s featureAccessStub) Resolve(context.Context, domain.Principal, domain.SceneRef) (domain.AccessDecision, error) {
	return s.decision, s.err
}
func (s featureAccessStub) ResolveWorkspace(context.Context, domain.Principal, uuid.UUID) (domain.AccessDecision, error) {
	return s.decision, s.err
}
func (s featureAccessStub) RequireOwner(context.Context, uuid.UUID, uuid.UUID) error {
	if s.decision.Owner {
		return nil
	}
	return domain.ErrAccessDenied
}
func (featureAccessStub) RequireFolderEdit(context.Context, domain.Principal, uuid.UUID, uuid.UUID) error {
	return domain.ErrAccessDenied
}
func (featureAccessStub) ResolveWorkspaceID(context.Context, string) (uuid.UUID, error) {
	return uuid.Nil, domain.ErrInaccessible
}
func (featureAccessStub) ResolveSceneID(context.Context, uuid.UUID, string) (uuid.UUID, error) {
	return uuid.Nil, domain.ErrInaccessible
}
func (featureAccessStub) WithWorkspaceLock(ctx context.Context, _ uuid.UUID, _ uuid.UUID, fn func(context.Context) error) error {
	return fn(ctx)
}
func (featureAccessStub) ListMembers(context.Context, uuid.UUID, uuid.UUID) ([]domain.WorkspaceMember, error) {
	return nil, nil
}
func (featureAccessStub) SetMember(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, *domain.WorkspaceRole) error {
	return nil
}
func (featureAccessStub) SetOverride(context.Context, uuid.UUID, domain.SceneRef, uuid.UUID, *domain.WorkspaceRole) error {
	return nil
}
func (featureAccessStub) ListOverrides(context.Context, uuid.UUID, domain.SceneRef, string, int) (domain.SceneOverridePage, error) {
	return domain.SceneOverridePage{}, nil
}

type featureRepositoryStub struct {
	policy        domain.WorkspaceFeaturePolicy
	publicComment bool
}

func (s featureRepositoryStub) Policy(context.Context, uuid.UUID) (domain.WorkspaceFeaturePolicy, error) {
	return s.policy, nil
}
func (s featureRepositoryStub) PublicCommentsAllowed(context.Context, domain.Principal, domain.SceneRef) (bool, error) {
	return s.publicComment, nil
}
func (featureRepositoryStub) UpdatePolicy(context.Context, uuid.UUID, int64, domain.WorkspaceFeaturePolicyPatch) (domain.WorkspaceFeaturePolicy, error) {
	return domain.WorkspaceFeaturePolicy{}, nil
}
func (featureRepositoryStub) WithMutation(context.Context, domain.Principal, domain.SceneRef, domain.FeatureAction, uuid.UUID, string, func(context.Context) (domain.StoredFeatureResponse, error)) (domain.StoredFeatureResponse, error) {
	return domain.StoredFeatureResponse{}, errors.New("not implemented")
}

func TestFeaturePolicyMatrix(t *testing.T) {
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	policy := domain.DefaultWorkspaceFeaturePolicy(ref.WorkspaceID)
	policy.CommentsEnabled = true
	policy.VersionsEnabled = true
	policy.LibrariesEnabled = true
	policy.PresentationEnabled = true
	policy.ScreenShareEnabled = true

	cases := []struct {
		name      string
		principal domain.Principal
		decision  domain.AccessDecision
		action    domain.FeatureAction
		allowed   bool
	}{
		{"owner manages enterprise", domain.UserPrincipal(uuid.New()), domain.AccessDecision{Access: domain.AccessEdit, Owner: true}, domain.FeatureEnterpriseManage, true},
		{"editor restores version", domain.UserPrincipal(uuid.New()), domain.AccessDecision{Access: domain.AccessEdit}, domain.FeatureVersionRestore, true},
		{"viewer reads history", domain.UserPrincipal(uuid.New()), domain.AccessDecision{Access: domain.AccessView}, domain.FeatureVersionRead, true},
		{"viewer cannot restore", domain.UserPrincipal(uuid.New()), domain.AccessDecision{Access: domain.AccessView}, domain.FeatureVersionRestore, false},
		{"viewer comments by policy", domain.UserPrincipal(uuid.New()), domain.AccessDecision{Access: domain.AccessView}, domain.FeatureCommentWrite, true},
		{"public history denied", domain.Principal{Kind: domain.PrincipalPublic, ID: "guest:one", GrantID: uuid.NewString(), GrantVersion: "1"}, domain.AccessDecision{Access: domain.AccessView}, domain.FeatureVersionRead, false},
		{"agent gets no implicit comment scope", domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:one"}, domain.AccessDecision{Access: domain.AccessEdit}, domain.FeatureCommentWrite, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			repo := featureRepositoryStub{policy: policy, publicComment: true}
			service := NewFeatureService(repo, featureAccessStub{decision: tc.decision})
			err := service.Require(context.Background(), tc.principal, ref, tc.action)
			if (err == nil) != tc.allowed {
				t.Fatalf("allowed=%v err=%v", tc.allowed, err)
			}
		})
	}
}

func TestCommentDoesNotGrantEdit(t *testing.T) {
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	policy := domain.DefaultWorkspaceFeaturePolicy(ref.WorkspaceID)
	policy.CommentsEnabled = true
	principal := domain.Principal{Kind: domain.PrincipalPublic, ID: "guest:commenter", GrantID: uuid.NewString(), GrantVersion: "1"}
	service := NewFeatureService(featureRepositoryStub{policy: policy, publicComment: true}, featureAccessStub{decision: domain.AccessDecision{Access: domain.AccessView}})
	if err := service.Require(context.Background(), principal, ref, domain.FeatureCommentWrite); err != nil {
		t.Fatalf("comment permission denied: %v", err)
	}
	if err := service.Require(context.Background(), principal, ref, domain.FeatureVersionRestore); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("comment permission escalated: %v", err)
	}
}

func TestScreenShareDefaultsDisabled(t *testing.T) {
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	service := NewFeatureService(featureRepositoryStub{policy: domain.DefaultWorkspaceFeaturePolicy(ref.WorkspaceID)}, featureAccessStub{decision: domain.AccessDecision{Access: domain.AccessEdit}})
	if err := service.Require(context.Background(), domain.UserPrincipal(uuid.New()), ref, domain.FeatureScreenPublish); !errors.Is(err, domain.ErrFeatureDisabled) {
		t.Fatalf("default screen policy admitted publisher: %v", err)
	}
}

func TestFeatureActionPolicyMatrix(t *testing.T) {
	policy, err := newFeatureActionPolicy()
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		role    string
		action  domain.FeatureAction
		allowed bool
	}{
		{"owner", domain.FeatureEnterpriseManage, true},
		{"owner", domain.FeatureCommentModerate, true},
		{"editor", domain.FeatureVersionRestore, true},
		{"editor", domain.FeatureLibraryWrite, false},
		{"viewer", domain.FeatureCommentWrite, true},
		{"viewer", domain.FeatureVersionRestore, false},
		{"public", domain.FeatureCommentWrite, true},
		{"public", domain.FeatureActivityRead, false},
		{"agent", domain.FeatureCommentRead, true},
		{"agent", domain.FeatureCommentWrite, true},
		{"agent", domain.FeatureCommentModerate, false},
	}
	for _, tc := range cases {
		allowed, enforceErr := policy.Enforce(tc.role, string(tc.action))
		if enforceErr != nil || allowed != tc.allowed {
			t.Fatalf("role=%s action=%s allowed=%v err=%v", tc.role, tc.action, allowed, enforceErr)
		}
	}
}

func TestAgentVersionRestoreRequiresIndependentScopeEditAndPolicy(t *testing.T) {
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	p := domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + uuid.NewString()}
	for _, tc := range []struct {
		name, scope string
		access      string
		enabled     bool
		want        error
	}{
		{"restore", "version:restore", domain.AccessEdit, true, nil},
		{"manage is independent", "version:manage", domain.AccessEdit, true, domain.ErrAccessDenied},
		{"write is independent", "scene:write", domain.AccessEdit, true, domain.ErrAccessDenied},
		{"view is insufficient", "version:restore", domain.AccessView, true, domain.ErrAccessDenied},
		{"disabled", "version:restore", domain.AccessEdit, false, domain.ErrFeatureDisabled},
	} {
		t.Run(tc.name, func(t *testing.T) {
			policy := domain.DefaultWorkspaceFeaturePolicy(ref.WorkspaceID)
			policy.VersionsEnabled = tc.enabled
			access := scopedFeatureAccessStub{featureAccessStub: featureAccessStub{decision: domain.AccessDecision{Access: tc.access}}, allowedScope: tc.scope}
			err := NewFeatureService(featureRepositoryStub{policy: policy}, access).Require(context.Background(), p, ref, domain.FeatureVersionRestore)
			if !errors.Is(err, tc.want) {
				t.Fatalf("err=%v want=%v", err, tc.want)
			}
		})
	}
}

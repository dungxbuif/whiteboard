package usecase

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"devtool/internal/domain"
	"github.com/google/uuid"
)

type finalizeAccess struct {
	domain.AccessService
	resolutions      int
	revokeAfterFirst bool
}

func (a *finalizeAccess) WithWorkspaceLock(ctx domain.Context, _, _ uuid.UUID, fn func(domain.Context) error) error {
	return fn(ctx)
}

func (a *finalizeAccess) Resolve(_ domain.Context, _ domain.Principal, _ domain.SceneRef) (domain.AccessDecision, error) {
	a.resolutions++
	if a.revokeAfterFirst && a.resolutions > 1 {
		return domain.AccessDecision{}, domain.ErrAccessDenied
	}
	return domain.AccessDecision{Access: domain.AccessEdit}, nil
}

type finalizePromoter struct {
	prepared, published, repaired int
}

func (*finalizePromoter) PresignPrincipalUpload(domain.Context, domain.Principal, domain.SceneRef, []domain.AssetUploadRequest, time.Time) (map[string]domain.AssetUploadResponse, error) {
	return nil, nil
}

func (p *finalizePromoter) PreparePrincipalUpload(_ domain.Context, _ domain.Principal, _ domain.SceneRef, request domain.AssetFinalizeRequest) (preparedAssetUpload, error) {
	p.prepared++
	return preparedAssetUpload{Attempt: domain.SceneAssetUploadAttempt{ID: request.AttemptID}}, nil
}

func (p *finalizePromoter) PublishPreparedUpload(_ domain.Context, prepared preparedAssetUpload) (domain.AssetFinalizeResponse, error) {
	p.published++
	return domain.AssetFinalizeResponse{AssetID: prepared.Attempt.AssetID}, nil
}

func (p *finalizePromoter) MarkPreparedUploadRepair(domain.Context, preparedAssetUpload) {
	p.repaired++
}

func TestAssetFinalizeRechecksEditAuthorityAfterObjectCopy(t *testing.T) {
	access := &finalizeAccess{revokeAfterFirst: true}
	promoter := &finalizePromoter{}
	service, err := NewCapabilityService(access, nil, promoter, []byte(strings.Repeat("g", 32)))
	if err != nil {
		t.Fatal(err)
	}
	principal := domain.UserPrincipal(uuid.New())
	principal.CredentialExpiresAt = time.Now().Add(time.Minute)
	ref := domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}
	request := domain.AssetFinalizeRequest{FileID: "image", AssetID: uuid.New(), AttemptID: uuid.New()}
	if _, err := service.FinalizeAssetCapability(context.Background(), principal, ref, request); !errors.Is(err, domain.ErrAccessDenied) {
		t.Fatalf("revoked principal finalized image: %v", err)
	}
	if access.resolutions != 2 || promoter.prepared != 1 || promoter.published != 0 || promoter.repaired != 1 {
		t.Fatalf("authorization/copy/publish sequence: access=%d prepared=%d published=%d repaired=%d", access.resolutions, promoter.prepared, promoter.published, promoter.repaired)
	}
}

func (a *finalizeAccess) RequireAgentScope(_ domain.Context, _ domain.Principal, _ domain.SceneRef, scope string) error {
	if scope != domain.ScopeSceneWrite {
		return domain.ErrAccessDenied
	}
	return nil
}
func TestAgentAssetFinalizeRechecksAuthorityWithNonExpiringKey(t *testing.T) {
	for _, revoke := range []bool{false, true} {
		t.Run(fmt.Sprint(revoke), func(t *testing.T) {
			access := &finalizeAccess{revokeAfterFirst: revoke}
			promoter := &finalizePromoter{}
			service, _ := NewCapabilityService(access, nil, promoter, []byte(strings.Repeat("g", 32)))
			id := uuid.NewString()
			principal := domain.Principal{Kind: domain.PrincipalAgent, ID: "agent:" + id, GrantID: id}
			_, err := service.FinalizeAssetCapability(context.Background(), principal, domain.SceneRef{WorkspaceID: uuid.New(), SceneID: uuid.New()}, domain.AssetFinalizeRequest{FileID: "image", AssetID: uuid.New(), AttemptID: uuid.New()})
			if !revoke && (err != nil || promoter.published != 1) {
				t.Fatalf("nonexpiring key rejected: %v", err)
			}
			if revoke && (!errors.Is(err, domain.ErrAccessDenied) || promoter.prepared != 1 || promoter.published != 0 || promoter.repaired != 1) {
				t.Fatalf("revocation not rechecked: %v %+v", err, promoter)
			}
		})
	}
}

package usecase

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"devtool/internal/domain"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
	"slices"
	"time"
)

func (s *AgentService) shareAuthority(ctx domain.Context, p domain.Principal, ref domain.SceneRef) (domain.AgentKey, error) {
	if ref.WorkspaceID == uuid.Nil || ref.SceneID == uuid.Nil || s.shareLinks == nil {
		return domain.AgentKey{}, domain.ErrAgentInput
	}
	key, err := s.key(ctx, p, ref.WorkspaceID, domain.ScopeSceneShare)
	if err != nil {
		return domain.AgentKey{}, err
	}
	if len(key.SceneIDs) > 0 && !slices.Contains(key.SceneIDs, ref.SceneID) {
		return domain.AgentKey{}, domain.ErrInaccessible
	}
	if err = s.access.RequireOwner(ctx, key.OwnerID, ref.WorkspaceID); err != nil {
		return domain.AgentKey{}, err
	}
	if _, err = s.access.Resolve(ctx, domain.UserPrincipal(key.OwnerID), ref); err != nil {
		return domain.AgentKey{}, err
	}
	if err = s.shareLinks.ShareableScene(ctx, ref); err != nil {
		return domain.AgentKey{}, err
	}
	return key, nil
}

func shareAgentDigest(bearer, purpose string, ref domain.SceneRef, requestID uuid.UUID, payload []byte) []byte {
	mac := hmac.New(sha256.New, []byte(bearer))
	mac.Write([]byte("whiteboard-agent-share-v1\x00"))
	mac.Write([]byte(purpose))
	mac.Write([]byte{0})
	mac.Write(ref.WorkspaceID[:])
	mac.Write(ref.SceneID[:])
	mac.Write(requestID[:])
	mac.Write(payload)
	return mac.Sum(nil)
}

func validAgentShareInput(requestID uuid.UUID, in domain.CreateShareLink) bool {
	return requestID != uuid.Nil && (in.Access == "view" || in.Access == "edit") && (in.Password == "" || (len(in.Password) >= 6 && len(in.Password) <= 72)) && (in.ExpiresAt == nil || in.ExpiresAt.After(time.Now()))
}

// Run before the audited workspace transaction so bcrypt cannot hold the
// workspace row lock. The transaction rechecks authority and the receipt.
func (s *AgentService) prepareSharePassword(ctx domain.Context, p domain.Principal, bearer string, ref domain.SceneRef, requestID uuid.UUID, in domain.CreateShareLink) (string, error) {
	if !validAgentShareInput(requestID, in) {
		return "", domain.ErrAgentInput
	}
	if in.Password == "" {
		return "", nil
	}
	key, err := s.shareAuthority(ctx, p, ref)
	if err != nil {
		return "", err
	}
	if len(bearer) != 52 || subtle.ConstantTimeCompare([]byte(shareTokenHash(bearer)), []byte(key.TokenHash)) != 1 {
		return "", domain.ErrAgentCredential
	}
	_, found, err := s.shareLinks.FindCreateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil {
		return "", err
	}
	if found {
		// Exact or changed replay is classified inside the locked operation.
		return "", nil
	}
	encoded, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(encoded), nil
}

func (s *AgentService) createShareLink(ctx domain.Context, p domain.Principal, bearer string, ref domain.SceneRef, requestID uuid.UUID, in domain.CreateShareLink, passwordHash string) (domain.CreatedShareLink, error) {
	var empty domain.CreatedShareLink
	if !validAgentShareInput(requestID, in) {
		return empty, domain.ErrAgentInput
	}
	key, err := s.shareAuthority(ctx, p, ref)
	if err != nil {
		return empty, err
	}
	if len(bearer) != 52 || subtle.ConstantTimeCompare([]byte(shareTokenHash(bearer)), []byte(key.TokenHash)) != 1 {
		return empty, domain.ErrAgentCredential
	}
	payload, err := json.Marshal(in)
	if err != nil {
		return empty, err
	}
	payloadHash := hex.EncodeToString(shareAgentDigest(bearer, "payload", ref, requestID, payload))
	secret := base64.RawURLEncoding.EncodeToString(shareAgentDigest(bearer, "token", ref, requestID, nil))
	receipt, found, err := s.shareLinks.FindCreateReceipt(ctx, ref.WorkspaceID, key.ID, requestID)
	if err != nil {
		return empty, err
	}
	if found {
		if receipt.PayloadHash != payloadHash {
			return empty, domain.ErrRequestIDReused
		}
		current, err := s.shareLinks.LinkMetadata(ctx, ref, receipt.LinkID)
		if err != nil {
			return empty, err
		}
		if !current.Active {
			return empty, domain.ErrInaccessible
		}
		return domain.CreatedShareLink{ShareLink: current, Token: secret}, nil
	}
	if in.Password != "" && passwordHash == "" {
		return empty, domain.ErrAgentAuditUnavailable
	}
	link := domain.ShareLink{ID: uuid.New(), WorkspaceID: ref.WorkspaceID, SceneID: ref.SceneID, TokenHash: shareTokenHash(secret), PasswordHash: passwordHash, Access: in.Access, AllowComments: in.AllowComments, Active: true, ExpiresAt: in.ExpiresAt}
	if err := s.shareLinks.Create(ctx, &link); err != nil {
		return empty, err
	}
	if err := s.shareLinks.SaveCreateReceipt(ctx, domain.AgentShareLinkCreateReceipt{WorkspaceID: ref.WorkspaceID, KeyID: key.ID, RequestID: requestID, PayloadHash: payloadHash, LinkID: link.ID, Response: link}); err != nil {
		return empty, err
	}
	return domain.CreatedShareLink{ShareLink: link, Token: secret}, nil
}

func (s *AgentService) revokeShareLink(ctx domain.Context, p domain.Principal, ref domain.SceneRef, id uuid.UUID) (domain.ShareLink, error) {
	if id == uuid.Nil {
		return domain.ShareLink{}, domain.ErrAgentInput
	}
	if _, err := s.shareAuthority(ctx, p, ref); err != nil {
		return domain.ShareLink{}, err
	}
	if err := s.shareLinks.Revoke(ctx, ref, id); err != nil {
		return domain.ShareLink{}, err
	}
	return s.shareLinks.LinkMetadata(ctx, ref, id)
}

func (s *AgentService) listShareLinks(ctx domain.Context, p domain.Principal, ref domain.SceneRef, cursor string, limit int) (domain.AgentPage[domain.ShareLink], error) {
	out := domain.AgentPage[domain.ShareLink]{Items: []domain.ShareLink{}}
	c, err := agentCursor(cursor)
	if err != nil || limit < 1 || limit > 50 {
		return out, domain.ErrAgentInput
	}
	if _, err = s.shareAuthority(ctx, p, ref); err != nil {
		return out, err
	}
	rows, err := s.shareLinks.Page(ctx, ref, c, limit+1)
	if err != nil {
		return out, err
	}
	if len(rows) > limit {
		out.NextCursor = rows[limit-1].ID.String()
		rows = rows[:limit]
	}
	out.Items = rows
	return out, nil
}

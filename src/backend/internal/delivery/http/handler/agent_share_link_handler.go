package handler

import (
	"devtool/internal/domain"
	"net/http"
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
)

type agentCreateShareLinkRequest struct {
	RequestID     uuid.UUID  `json:"requestId" validate:"required"`
	Access        string     `json:"access" validate:"required,oneof=view edit"`
	AllowComments bool       `json:"allowComments"`
	Password      string     `json:"password"`
	ExpiresAt     *time.Time `json:"expiresAt"`
}

func decodeAgentCreateShareLink(w http.ResponseWriter, r *http.Request, input *agentCreateShareLinkRequest) bool {
	if !decodeSharing(w, r, input) {
		return false
	}
	// String min/max counts code points; MCP and bcrypt bound UTF-8 bytes.
	if input.Password != "" && validator.New().Var([]byte(input.Password), "min=6,max=72") != nil {
		sharingError(w, r, domain.ErrInvalidShareInput)
		return false
	}
	return true
}

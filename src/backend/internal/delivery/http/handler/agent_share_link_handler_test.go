package handler

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestDecodeAgentShareLinkUTF8ByteContract(t *testing.T) {
	for _, tc := range []struct {
		name     string
		password string
		valid    bool
	}{
		{"empty means unprotected", "", true},
		{"five ASCII bytes", "abcde", false},
		{"six ASCII bytes", "abcdef", true},
		{"five mixed bytes", "éabc", false},
		{"six bytes three code points", "ééé", true},
		{"six bytes two code points", "界界", true},
		{"astral eight bytes", "😀😀", true},
		{"combining sequence unchanged", "e\u0301e\u0301", true},
		{"72 ASCII bytes", strings.Repeat("a", 72), true},
		{"72 Unicode bytes", strings.Repeat("界", 24), true},
		{"72 astral bytes", strings.Repeat("😀", 18), true},
		{"73 ASCII bytes", strings.Repeat("a", 73), false},
		{"73 Unicode bytes", strings.Repeat("界", 24) + "a", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body, err := json.Marshal(map[string]any{"requestId": uuid.New(), "access": "view", "allowComments": false, "password": tc.password})
			if err != nil {
				t.Fatal(err)
			}
			response := httptest.NewRecorder()
			var input agentCreateShareLinkRequest
			valid := decodeAgentCreateShareLink(response, httptest.NewRequest(http.MethodPost, "/", strings.NewReader(string(body))), &input)
			if valid != tc.valid {
				t.Fatalf("valid=%v, want %v (UTF-8 bytes=%d); status=%d", valid, tc.valid, len(tc.password), response.Code)
			}
			if valid && input.Password != tc.password {
				t.Fatal("decoder rewrote password")
			}
			if !valid && response.Code != http.StatusBadRequest {
				t.Fatalf("status=%d, want 400", response.Code)
			}
		})
	}
}

func TestDecodeAgentShareLinkStrictBody(t *testing.T) {
	valid := `{"requestId":"11111111-1111-4111-8111-111111111111","access":"edit","allowComments":true}`
	for _, tc := range []struct {
		name, body string
		status     int
	}{
		{"password omitted", valid, http.StatusOK},
		{"missing request id", `{"access":"view"}`, http.StatusBadRequest},
		{"nil request id", `{"requestId":"00000000-0000-0000-0000-000000000000","access":"view"}`, http.StatusBadRequest},
		{"invalid access", strings.Replace(valid, `"edit"`, `"owner"`, 1), http.StatusBadRequest},
		{"missing access", `{"requestId":"11111111-1111-4111-8111-111111111111"}`, http.StatusBadRequest},
		{"unknown field", strings.TrimSuffix(valid, "}") + `,"extra":true}`, http.StatusBadRequest},
		{"trailing JSON", valid + `{}`, http.StatusBadRequest},
		{"wrong password type", strings.TrimSuffix(valid, "}") + `,"password":123}`, http.StatusBadRequest},
		{"oversized", strings.TrimSuffix(valid, "}") + `,"password":"` + strings.Repeat("a", int(shareRequestMaxBytes)) + `"}`, http.StatusRequestEntityTooLarge},
	} {
		t.Run(tc.name, func(t *testing.T) {
			response := httptest.NewRecorder()
			var input agentCreateShareLinkRequest
			got := decodeAgentCreateShareLink(response, httptest.NewRequest(http.MethodPost, "/", strings.NewReader(tc.body)), &input)
			if got != (tc.status == http.StatusOK) || response.Code != tc.status {
				t.Fatalf("valid=%v status=%d, want status=%d", got, response.Code, tc.status)
			}
		})
	}
}

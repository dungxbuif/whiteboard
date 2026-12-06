package collab

import (
	"context"
	"devtool/internal/domain"
	"github.com/google/uuid"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type captureTransport func(*http.Request) (*http.Response, error)

func (f captureTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestAgentCallTransportBudgets(t *testing.T) {
	for _, operation := range []string{"commands", "versions", "projection", "version-diff-projection", "activity", "search-content", "export-projection"} {
		t.Run(operation, func(t *testing.T) {
			client, err := NewAgentClient("http://collab.local", strings.Repeat("s", 32))
			if err != nil {
				t.Fatal(err)
			}
			budget := readRequestTimeout
			if operation == "commands" || operation == "versions" {
				budget = requestTimeout
			}
			client.client.Transport = captureTransport(func(r *http.Request) (*http.Response, error) {
				deadline, ok := r.Context().Deadline()
				remaining := time.Until(deadline)
				if !ok || remaining > budget || remaining < budget-time.Second {
					t.Errorf("%s deadline remaining=%s want %s", operation, remaining, budget)
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{}`)), Header: make(http.Header)}, nil
			})
			if _, err := client.Call(context.Background(), operation, domain.SceneRef{SceneID: uuid.New()}, map[string]any{}, 1024); err != nil {
				t.Fatal(err)
			}
		})
	}
}

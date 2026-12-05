package usecase

import (
	"context"
	"testing"

	"devtool/internal/domain"
)

type fakeAIRepository struct{ response string }

func (f fakeAIRepository) Generate(_ domain.Context, _ string, _ string, _ string) (string, error) {
	return f.response, nil
}

func TestAIGenerateDiagramCleansFencedJSON(t *testing.T) {
	u := NewAIUsecase(fakeAIRepository{response: "```json\n{\"elements\":[{\"type\":\"rectangle\"}]}\n```"}, "fast", "reasoning")
	result, err := u.GenerateDiagram(context.Background(), domain.AIRequest{Prompt: "draw a box"})
	if err != nil {
		t.Fatalf("GenerateDiagram() error = %v", err)
	}
	content, ok := result.Content.(map[string]any)
	if !ok {
		t.Fatalf("content type = %T", result.Content)
	}
	if _, ok := content["elements"]; !ok {
		t.Fatalf("elements missing: %#v", content)
	}
	if _, ok := content["appState"]; !ok {
		t.Fatalf("appState missing: %#v", content)
	}
}

func TestAIPromptLimit(t *testing.T) {
	u := NewAIUsecase(fakeAIRepository{response: "ok"}, "fast", "reasoning")
	_, err := u.Chat(context.Background(), domain.AIRequest{Prompt: string(make([]byte, maxAIPromptBytes+1))})
	if err == nil {
		t.Fatal("expected prompt length error")
	}
}

func TestAIToCodeStripsFence(t *testing.T) {
	u := NewAIUsecase(fakeAIRepository{response: "```tsx\nexport default function Diagram() {}\n```"}, "fast", "reasoning")
	result, err := u.ToCode(context.Background(), domain.AIRequest{Prompt: "make it responsive", Scene: []byte(`{"elements":[]}`)})
	if err != nil {
		t.Fatalf("ToCode() error = %v", err)
	}
	if result.Content != "export default function Diagram() {}" {
		t.Fatalf("unexpected code: %v", result.Content)
	}
}

func TestAIPlanFigureAllowsOnlyTypedPreset(t *testing.T) {
	u := NewAIUsecase(fakeAIRepository{response: "```json\n{\"preset\":\"funnel\",\"data\":{\"stages\":[{\"id\":\"a\",\"label\":\"Start\",\"value\":100},{\"id\":\"b\",\"label\":\"End\",\"value\":20}]}}\n```"}, "fast", "reasoning")
	result, err := u.PlanFigure(context.Background(), domain.AIRequest{Prompt: "draw the conversion funnel"})
	if err != nil {
		t.Fatal(err)
	}
	if result.Kind != domain.AIKindFigurePlan {
		t.Fatalf("kind = %s", result.Kind)
	}
	for _, response := range []string{`{"preset":"flowchart","data":{}}`, `{"preset":"funnel","data":{},"elements":[]}`, `{"preset":"funnel","data":[]}`, `not JSON`} {
		bad := NewAIUsecase(fakeAIRepository{response: response}, "fast", "reasoning")
		if _, err := bad.PlanFigure(context.Background(), domain.AIRequest{Prompt: "draw"}); err == nil {
			t.Fatalf("accepted %s", response)
		}
	}
}

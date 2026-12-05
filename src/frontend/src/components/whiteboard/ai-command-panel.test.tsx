import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { post } }));
import { AICommandPanel } from "./ai-command-panel";
import useAIStore from "@/store/ai-store";

const planned = { kind: "figure-plan", content: { preset: "matrix-2x2", data: { xAxis: "Effort", yAxis: "Impact", cells: [
  { id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }, { id: "d", label: "D" },
] } } };

beforeEach(() => { post.mockReset(); post.mockResolvedValue({ data: planned }); useAIStore.getState().reset(); });

it("waits for an explicit Apply click before drawing", async () => {
  const apply = vi.fn();
  render(<AICommandPanel scene={{ elements: [], appState: {}, files: {} }} canEdit onApplyDiagram={apply} />);
  fireEvent.change(screen.getByLabelText("AI prompt"), { target: { value: "make a matrix" } });
  fireEvent.click(screen.getByRole("button", { name: "Plan figure" }));
  await waitFor(() => expect(screen.getByTestId("figure-preview")).toHaveTextContent("matrix-2x2"));
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Apply to board" }));
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls[0][0].elements.length).toBeGreaterThan(4);
});

it("disables Apply if the scene changes during review", async () => {
  const apply = vi.fn();
  const props = { canEdit: true, onApplyDiagram: apply };
  const view = render(<AICommandPanel {...props} scene={{ elements: [], appState: {}, files: {} }} />);
  fireEvent.change(screen.getByLabelText("AI prompt"), { target: { value: "make a matrix" } });
  fireEvent.click(screen.getByRole("button", { name: "Plan figure" }));
  await waitFor(() => expect(screen.getByTestId("figure-preview")).toBeInTheDocument());
  view.rerender(<AICommandPanel {...props} scene={{ elements: [{ id: "new" }], appState: {}, files: {} }} />);
  expect(screen.getByRole("button", { name: "Apply to board" })).toBeDisabled();
  expect(apply).not.toHaveBeenCalled();
});

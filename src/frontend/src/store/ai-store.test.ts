import { beforeEach, expect, it, vi } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { post } }));
import useAIStore from "./ai-store";
import { getDiagramTemplate } from "@collab/diagram-kit";

beforeEach(() => { post.mockReset(); useAIStore.getState().reset(); });

it("compiles an allowlisted figure plan into editable native elements", async () => {
  post.mockResolvedValue({ data: { kind: "figure-plan", content: { preset: "matrix-2x2", data: { xAxis: "Effort", yAxis: "Impact", cells: [
    { id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }, { id: "d", label: "D" },
  ] } } } });
  const preview = await useAIStore.getState().planFigure("make a matrix");
  expect(post).toHaveBeenCalledWith("/ai/plan-figure", { prompt: "make a matrix" });
  expect(preview?.preset).toBe("matrix-2x2");
  expect(preview?.scene.elements.length).toBeGreaterThan(4);
  expect(preview?.scene.elements.every((element) => (element as {type:string}).type !== "image")).toBe(true);
});

it("rejects malformed model data before any scene write", async () => {
  post.mockResolvedValue({ data: { kind: "figure-plan", content: { preset: "funnel", data: { stages: [
    { id: "a", label: "Start", value: 10 }, { id: "b", label: "End", value: 20 },
  ] } } } });
  expect(await useAIStore.getState().planFigure("funnel")).toBeNull();
  expect(useAIStore.getState().error).toContain("Funnel stages must not rise");
});

it("accepts each of the four native figure presets", async () => {
  for (const preset of ["matrix-2x2", "threshold", "funnel", "causal-loop"]) {
    post.mockResolvedValueOnce({ data: { kind: "figure-plan", content: { preset, data: getDiagramTemplate(preset).example } } });
    const preview = await useAIStore.getState().planFigure(`draw ${preset}`);
    expect(preview?.preset).toBe(preset);
    expect(preview?.scene.elements.length).toBeGreaterThan(2);
  }
});

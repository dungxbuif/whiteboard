import { create } from "zustand";

import api from "@/lib/api";
import type { SceneContent } from "@/store/scene-store";

type AIKind = "chat" | "diagram" | "code" | "figure-plan";
export type FigurePreview = { preset: string; scene: SceneContent };

interface AIState {
  isLoading: boolean;
  error: string | null;
  result: { kind: AIKind; content: unknown; model?: string } | null;
  runChat: (prompt: string, imageDataUrl?: string) => Promise<void>;
  generateDiagram: (prompt: string, imageDataUrl?: string) => Promise<SceneContent | null>;
  toCode: (prompt: string, scene: SceneContent) => Promise<void>;
  planFigure: (prompt: string) => Promise<FigurePreview | null>;
  reset: () => void;
}

const useAIStore = create<AIState>((set) => ({
  isLoading: false,
  error: null,
  result: null,
  runChat: async (prompt, imageDataUrl) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.post("/ai/chat", { prompt, imageDataUrl });
      set({ result: response.data, isLoading: false });
    } catch (error) {
      set({ error: "AI chat failed. Check the server configuration.", isLoading: false });
      throw error;
    }
  },
  generateDiagram: async (prompt, imageDataUrl) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.post("/ai/generate-diagram", { prompt, imageDataUrl });
      set({ result: response.data, isLoading: false });
      return response.data.content as SceneContent;
    } catch (error) {
      set({ error: "Diagram generation failed. Check the server configuration.", isLoading: false });
      throw error;
    }
  },
  toCode: async (prompt, scene) => {
    set({ isLoading: true, error: null });
    try {
      const response = await api.post("/ai/to-code", { prompt, scene });
      set({ result: response.data, isLoading: false });
    } catch (error) {
      set({ error: "Code generation failed. Check the server configuration.", isLoading: false });
      throw error;
    }
  },
  planFigure: async (prompt) => {
    set({ isLoading: true, error: null, result: null });
    try {
      const response = await api.post("/ai/plan-figure", { prompt });
      const { compileDiagram, validateDiagram } = await import("@collab/diagram-kit");
      const content = response.data?.content;
      if (response.data?.kind !== "figure-plan" || !content || typeof content !== "object") throw new Error("Invalid figure plan");
      const plan = { preset: content.preset, data: content.data, instanceId: crypto.randomUUID(), schemaVersion: 1, theme: "sketch", direction: "LR" };
      const validation = validateDiagram(plan);
      if (!validation.valid) throw new Error(validation.errors.map((item) => item.message).join("; "));
      const compiled = await compileDiagram(plan);
      const preview = { preset: content.preset as string, scene: { elements: compiled.elements, appState: {}, files: {} } };
      set({ result: response.data, isLoading: false });
      return preview;
    } catch (error) {
      set({ error: error instanceof Error ? error.message : "Figure planning failed.", isLoading: false });
      return null;
    }
  },
  reset: () => set({ isLoading: false, error: null, result: null }),
}));

export default useAIStore;

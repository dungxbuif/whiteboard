# Plan an editable figure in Whiteboard

Open a scene with edit access, open **AI assistant**, enter a description, and select **Plan figure**. The assistant chooses a matrix 2×2, threshold chart, funnel or causal loop. Review its plan, then select **Apply to board**. Discard it if the figure is wrong. If another edit changes the board, make a new plan. The action needs a configured server-side AI provider.

## Agent-readable API

`POST /api/v1/ai/plan-figure` uses the authenticated user's session. Request JSON: `{ "prompt": "Show 1000 visitors, 320 trials and 72 paid users as a funnel" }`. `prompt` is required and limited to 12,000 UTF-8 bytes. The response has `kind: "figure-plan"`, `content: { "preset": "funnel", "data": { ... } }`, and optional `model`. The only accepted presets are `matrix-2x2`, `threshold`, `funnel`, and `causal-loop`. Obtain each exact schema and example through the [diagram catalog](diagram-catalog.md) or authenticated MCP resource `whiteboard://diagrams/{preset}/schema`.

This endpoint plans only: it does not mutate a scene or return an agent key. The browser validates `content` with the shared native compiler. The editor's Apply action writes the resulting elements through its current signed-in collaboration path. Malformed model output, unsupported presets, and invalid data do not write. MCP clients may use `generate_diagram` with a scoped agent key for the same four presets; the current MCP catalog does not cover every dashboard action.

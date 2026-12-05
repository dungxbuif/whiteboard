import { describe, expect, it } from "vitest";

import { API } from "../helpers/api";
import { restoreElements } from "../../data/restore";

describe("Whiteboard legacy binding compatibility probe", () => {
  const target = API.createElement({
    type: "rectangle",
    id: "wb-target",
    x: 100,
    y: 100,
    width: 100,
    height: 80,
    boundElements: [{ type: "arrow", id: "wb-arrow" }],
  });
  const currentArrow = API.createElement({
    type: "arrow",
    id: "wb-arrow",
    x: 0,
    y: 140,
    width: 100,
    height: 0,
    points: [[0, 0], [100, 0]] as any,
  });
  const legacyArrow = {
    ...currentArrow,
    endBinding: { elementId: "wb-target", focus: 0, gap: 0 },
  } as any;

  it("converts a resolvable v1 focus/gap binding to v2 mode/fixedPoint", () => {
    const restored = restoreElements([target, legacyArrow], null);
    const binding = (restored.find((element) => element.id === "wb-arrow") as any)
      .endBinding;
    expect(binding).toMatchObject({ elementId: "wb-target", mode: expect.any(String) });
    expect(binding.fixedPoint).toHaveLength(2);
    expect(binding).not.toHaveProperty("focus");
    expect(binding).not.toHaveProperty("gap");
  });

  it("drops an unresolved legacy binding", () => {
    const restored = restoreElements([legacyArrow], null);
    expect((restored[0] as any).endBinding).toBeNull();
  });
});

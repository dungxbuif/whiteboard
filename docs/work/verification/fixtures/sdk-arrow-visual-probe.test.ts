import { readFileSync, writeFileSync } from "node:fs";

import { Scene, updateBoundElements } from "@excalidraw/element";
import { describe, expect, it } from "vitest";

import { restoreElements } from "../../data/restore";
import { exportScene } from "../../scene/export";

const fixture = JSON.parse(readFileSync(process.env.WB_ARROW_SCENE!, "utf8"));
const output = process.env.WB_ARROW_OUTPUT!;

describe("Whiteboard v1 bound arrow migration visual probe", () => {
  it("restores, exports, and follows a moved bound target", async () => {
    const original = fixture.elements.find((element: any) => element.type === "arrow");
    expect(original.startBinding).toMatchObject({ focus: 0, gap: 1 });
    expect(original.endBinding).toMatchObject({ focus: 0, gap: 1 });

    const scene = new Scene(restoreElements(fixture.elements, null) as any, {
      skipValidation: true,
    });
    const arrow = scene.getElement(original.id) as any;
    expect(arrow.startBinding.elementId).toBe(original.startBinding.elementId);
    expect(arrow.endBinding.elementId).toBe(original.endBinding.elementId);
    expect(arrow.startBinding.fixedPoint).toHaveLength(2);
    expect(arrow.endBinding.fixedPoint).toHaveLength(2);

    const endpoint = () => [
      arrow.x + arrow.points.at(-1)[0],
      arrow.y + arrow.points.at(-1)[1],
    ];
    const before = endpoint();
    const render = async () =>
      (await exportScene({
        type: "svg",
        data: {
          elements: scene.getNonDeletedElements(),
          appState: { viewBackgroundColor: "#ffffff" },
          files: {},
        },
        config: { canvasBackgroundColor: "#ffffff" },
      })).outerHTML;

    writeFileSync(`${output}-before.svg`, await render());
    const target = scene.getElement(original.endBinding.elementId) as any;
    scene.mutateElement(target, { x: target.x + 80 });
    updateBoundElements(target, scene);
    const after = endpoint();
    writeFileSync(`${output}-after.svg`, await render());
    expect(arrow.endBinding.elementId).toBe(original.endBinding.elementId);
    expect(after[0]).toBeGreaterThan(before[0] + 40);
    console.log(JSON.stringify({ before, after, targetX: target.x }));
  });
});

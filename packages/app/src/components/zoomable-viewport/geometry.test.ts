import { describe, expect, it } from "vitest";
import {
  FIT_TRANSFORM,
  canPanContent,
  clampTransform,
  fitContentSize,
  isActivePinchUpdate,
  isPointInsideTransformedContent,
  keepInView,
  panContent,
  pressOnContent,
  zoomContentAtPoint,
} from "./geometry";

const viewport = { width: 800, height: 600 };
const fittedContent = { width: 800, height: 400 };

describe("zoomable viewport geometry", () => {
  it("rejects Android's terminal pinch update after a touch has lifted", () => {
    expect(isActivePinchUpdate(1, 2)).toBe(false);
    expect(isActivePinchUpdate(2, 2)).toBe(true);
  });

  it("fits content inside the viewport without changing its aspect ratio", () => {
    expect(fitContentSize({ width: 1600, height: 800 }, viewport)).toEqual(fittedContent);
    expect(fitContentSize({ width: 400, height: 800 }, viewport)).toEqual({
      width: 300,
      height: 600,
    });
  });

  it("fits within presentation padding and caps without shrinking the zoom viewport", () => {
    expect(
      fitContentSize({ width: 1600, height: 800 }, viewport, {
        padding: 20,
        maxWidth: 600,
        maxHeight: 500,
      }),
    ).toEqual({ width: 600, height: 300 });
  });

  it("distinguishes backdrop taps from taps on transformed content", () => {
    expect(
      isPointInsideTransformedContent({
        point: { x: 400, y: 300 },
        transform: FIT_TRANSFORM,
        fittedContent,
        viewport,
      }),
    ).toBe(true);
    expect(
      isPointInsideTransformedContent({
        point: { x: 400, y: 50 },
        transform: FIT_TRANSFORM,
        fittedContent,
        viewport,
      }),
    ).toBe(false);
    expect(
      isPointInsideTransformedContent({
        point: { x: 10, y: 10 },
        transform: { scale: 2, x: 0, y: 0 },
        fittedContent,
        viewport,
      }),
    ).toBe(true);
  });

  it("returns to the centered fit transform at the minimum scale", () => {
    expect(
      clampTransform({ scale: 0.5, x: 200, y: -200 }, fittedContent, viewport, {
        minScale: 1,
        maxScale: 8,
      }),
    ).toEqual(FIT_TRANSFORM);
  });

  it("keeps the focal content point under the cursor while zooming", () => {
    expect(
      zoomContentAtPoint({
        transform: FIT_TRANSFORM,
        scale: 2,
        focalPoint: { x: 600, y: 300 },
        fittedContent,
        viewport,
        limits: { minScale: 1, maxScale: 8 },
      }),
    ).toEqual({ scale: 2, x: -200, y: 0 });
  });

  it("clamps panning to the scaled content edges", () => {
    expect(
      panContent({
        transform: { scale: 2, x: 0, y: 0 },
        delta: { x: 900, y: -900 },
        fittedContent,
        viewport,
        limits: { minScale: 1, maxScale: 8 },
      }),
    ).toEqual({ scale: 2, x: 400, y: -100 });
  });

  it("allows Mermaid consumers to zoom below fit without inventing translation", () => {
    expect(
      clampTransform({ scale: 0.25, x: 100, y: 100 }, fittedContent, viewport, {
        minScale: 0.25,
        maxScale: 8,
      }),
    ).toEqual({ scale: 0.25, x: 0, y: 0 });
  });

  // YPaseo fork: see YPASEO.md (comments on images).
  it("says where in the content a press lies, also when it is enlarged and moved", () => {
    expect(
      pressOnContent({
        point: { x: 200, y: 200 },
        transform: FIT_TRANSFORM,
        fittedContent,
        viewport,
      }),
    ).toEqual({ x: 0.25, y: 0.25, width: 800, height: 400 });
    const enlarged = pressOnContent({
      point: { x: 500, y: 300 },
      transform: { scale: 2, x: 100, y: 50 },
      fittedContent,
      viewport,
    });
    expect(enlarged).toEqual({ x: 0.5, y: 0.4375, width: 1600, height: 800 });
  });

  it("keeps an enlarged place in view when the viewport shrinks", () => {
    const shrunk = { width: 800, height: 200 };
    const fitted = { width: 400, height: 200 };
    const limits = { minScale: 1, maxScale: 8 };
    const input = { width: 1600, fittedContent: fitted, viewport: shrunk, limits };
    expect(keepInView({ ...input, place: { x: 0.5, y: 0.75 } })).toEqual({
      scale: 4,
      x: 0,
      y: -200,
    });
    // At the edge the content still fills the viewport.
    expect(keepInView({ ...input, place: { x: 0, y: 1 } })).toEqual({ scale: 4, x: 400, y: -300 });
  });

  it("can pan only when the scaled content overflows the viewport on some axis", () => {
    expect(canPanContent(1, fittedContent, viewport)).toBe(false);
    // Zoomed above 100% but still fits on both axes.
    expect(canPanContent(1, { width: 400, height: 300 }, viewport)).toBe(false);
    expect(canPanContent(1.25, { width: 600, height: 400 }, viewport)).toBe(false);
    // Overflows width only.
    expect(canPanContent(1.25, fittedContent, viewport)).toBe(true);
    // Overflows height only.
    expect(canPanContent(1.25, { width: 400, height: 500 }, viewport)).toBe(true);
    expect(canPanContent(0.5, fittedContent, viewport)).toBe(false);
  });
});

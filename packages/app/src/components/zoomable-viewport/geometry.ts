export interface ViewportSize {
  width: number;
  height: number;
}

export interface ViewportPoint {
  x: number;
  y: number;
}

export interface ViewportTransform {
  scale: number;
  x: number;
  y: number;
}

export interface ViewportScaleLimits {
  minScale: number;
  maxScale: number;
}

export interface ViewportFitOptions {
  padding?: number;
  maxWidth?: number;
  maxHeight?: number;
}

export const FIT_TRANSFORM: ViewportTransform = { scale: 1, x: 0, y: 0 };

export function isActivePinchUpdate(activeTouches: number, reportedPointers: number): boolean {
  "worklet";
  return activeTouches >= 2 && reportedPointers >= 2;
}

export function isPointInsideTransformedContent(input: {
  point: ViewportPoint;
  transform: ViewportTransform;
  fittedContent: ViewportSize;
  viewport: ViewportSize;
}): boolean {
  "worklet";
  const centerX = input.viewport.width / 2 + input.transform.x;
  const centerY = input.viewport.height / 2 + input.transform.y;
  const halfWidth = (input.fittedContent.width * input.transform.scale) / 2;
  const halfHeight = (input.fittedContent.height * input.transform.scale) / 2;
  return (
    input.point.x >= centerX - halfWidth &&
    input.point.x <= centerX + halfWidth &&
    input.point.y >= centerY - halfHeight &&
    input.point.y <= centerY + halfHeight
  );
}

export function fitContentSize(
  content: ViewportSize,
  viewport: ViewportSize,
  options: ViewportFitOptions = {},
): ViewportSize {
  const padding = options.padding ?? 0;
  const availableWidth = Math.max(
    0,
    Math.min(viewport.width - padding * 2, options.maxWidth ?? Number.POSITIVE_INFINITY),
  );
  const availableHeight = Math.max(
    0,
    Math.min(viewport.height - padding * 2, options.maxHeight ?? Number.POSITIVE_INFINITY),
  );
  const fitScale = Math.min(availableWidth / content.width, availableHeight / content.height);
  return {
    // A fitted edge can round past the available size after scaling.
    width: Math.min(availableWidth, content.width * fitScale),
    height: Math.min(availableHeight, content.height * fitScale),
  };
}

/** YPaseo fork: see YPASEO.md (comments on images). A press on the content, in parts of its size. */
export interface ContentPress {
  x: number;
  y: number;
  /** How large the content is on the screen. */
  width: number;
  height: number;
}

/** YPaseo fork: where in the content a point of the viewport lies. */
export function pressOnContent(input: {
  point: ViewportPoint;
  transform: ViewportTransform;
  fittedContent: ViewportSize;
  viewport: ViewportSize;
}): ContentPress {
  "worklet";
  const width = input.fittedContent.width * input.transform.scale;
  const height = input.fittedContent.height * input.transform.scale;
  const left = input.viewport.width / 2 + input.transform.x - width / 2;
  const top = input.viewport.height / 2 + input.transform.y - height / 2;
  return { x: (input.point.x - left) / width, y: (input.point.y - top) / height, width, height };
}

/**
 * YPaseo fork: see YPASEO.md (comments on images). The viewport changed while the content was
 * enlarged: the content keeps its size on the screen, and the place someone writes about is in
 * the middle.
 */
export function keepInView(input: {
  place: ViewportPoint;
  width: number;
  fittedContent: ViewportSize;
  viewport: ViewportSize;
  limits: ViewportScaleLimits;
}): ViewportTransform {
  const scale = clampScale(input.width / input.fittedContent.width, input.limits);
  return clampTransform(
    {
      scale,
      x: (0.5 - input.place.x) * input.fittedContent.width * scale,
      y: (0.5 - input.place.y) * input.fittedContent.height * scale,
    },
    input.fittedContent,
    input.viewport,
    input.limits,
  );
}

function clampScale(scale: number, limits: ViewportScaleLimits): number {
  return Math.min(limits.maxScale, Math.max(limits.minScale, scale));
}

function clampOffset(offset: number, maximum: number): number {
  if (maximum === 0) {
    return 0;
  }
  return Math.min(maximum, Math.max(-maximum, offset));
}

function panBounds(
  fittedContent: ViewportSize,
  viewport: ViewportSize,
  scale: number,
): ViewportPoint {
  return {
    x: Math.max(0, (fittedContent.width * scale - viewport.width) / 2),
    y: Math.max(0, (fittedContent.height * scale - viewport.height) / 2),
  };
}

export function canPanContent(
  scale: number,
  fittedContent: ViewportSize,
  viewport: ViewportSize,
): boolean {
  const bounds = panBounds(fittedContent, viewport, scale);
  return bounds.x > 0 || bounds.y > 0;
}

export function clampTransform(
  transform: ViewportTransform,
  fittedContent: ViewportSize,
  viewport: ViewportSize,
  limits: ViewportScaleLimits,
): ViewportTransform {
  const scale = clampScale(transform.scale, limits);
  const bounds = panBounds(fittedContent, viewport, scale);
  return {
    scale,
    x: clampOffset(transform.x, bounds.x),
    y: clampOffset(transform.y, bounds.y),
  };
}

export function zoomContentAtPoint(input: {
  transform: ViewportTransform;
  scale: number;
  focalPoint: ViewportPoint;
  fittedContent: ViewportSize;
  viewport: ViewportSize;
  limits: ViewportScaleLimits;
}): ViewportTransform {
  const scale = clampScale(input.scale, input.limits);
  const viewportCenter = {
    x: input.viewport.width / 2,
    y: input.viewport.height / 2,
  };
  const contentPoint = {
    x: (input.focalPoint.x - viewportCenter.x - input.transform.x) / input.transform.scale,
    y: (input.focalPoint.y - viewportCenter.y - input.transform.y) / input.transform.scale,
  };
  return clampTransform(
    {
      scale,
      x: input.focalPoint.x - viewportCenter.x - contentPoint.x * scale,
      y: input.focalPoint.y - viewportCenter.y - contentPoint.y * scale,
    },
    input.fittedContent,
    input.viewport,
    input.limits,
  );
}

export function panContent(input: {
  transform: ViewportTransform;
  delta: ViewportPoint;
  fittedContent: ViewportSize;
  viewport: ViewportSize;
  limits: ViewportScaleLimits;
}): ViewportTransform {
  return clampTransform(
    {
      ...input.transform,
      x: input.transform.x + input.delta.x,
      y: input.transform.y + input.delta.y,
    },
    input.fittedContent,
    input.viewport,
    input.limits,
  );
}

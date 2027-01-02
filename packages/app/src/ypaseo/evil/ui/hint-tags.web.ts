// YPaseo fork: see YPASEO.md. Read the scene before placing anything. No
// probes, writes or per-candidate DOM hit tests during placement.
import type { EvilHintMark } from "../engine/nav-store";
import type { HintLayer } from "../commands/hint-visibility";
import { placeHintTags, type HintBox, type HintTarget } from "./hint-placement";

function clip(a: HintBox, b: HintBox): HintBox {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
}
function nonempty(box: HintBox) {
  return box.right > box.left && box.bottom > box.top;
}
function join(a: HintBox, b: HintBox): HintBox {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

/** The boxes of a word card (ypaseo/speech). */
const BOXED =
  '[data-testid="gloss-word"], [data-testid="gloss-piece"], [data-testid="gloss-whole"], [data-testid="gloss-grammar"]';
/**
 * The timing button stretches across the whole transcript, and the grey bars of a translation across
 * their card. Only what is visible of them tells the reader what a tag acts on.
 */
const STRETCHED = '[data-testid="turn-footer-timing-label"], [data-testid="gloss-translation"]';

export function measureHintTags(
  marks: readonly EvilHintMark[],
  scope: HTMLElement | null,
  read: (element: Element) => HintLayer,
) {
  const root = scope ?? document.body;
  const viewport = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const bounds = scope ? clip(viewport, read(scope).rect) : viewport;
  const rtl = getComputedStyle(root).direction === "rtl";
  const text: HintBox[] = [];
  const icons: HintBox[] = [];
  const clips = new Map<Element, HintBox>();
  const empty = { left: 0, top: 0, right: 0, bottom: 0 };
  function contentBounds(node: Element | null): HintBox {
    if (!node || node === root) return bounds;
    const known = clips.get(node);
    if (known) return known;
    const outer = contentBounds(node.parentElement);
    const layer = read(node);
    const clipped = layer.clips ? clip(outer, layer.rect) : outer;
    const visible = Number(layer.opacity) === 0 || layer.visibility === "hidden" ? empty : clipped;
    clips.set(node, visible);
    return visible;
  }

  const targets = marks.map(({ element }): HintTarget | null => {
    if (!element.isConnected) return null;
    const box = clip(read(element).rect, contentBounds(element.parentElement));
    return nonempty(box) ? { box, textLeft: null, boxed: element.matches(BOXED) } : null;
  });
  const owners = new Map<Element, HintTarget | null>(
    marks.map(({ element }, i) => [element, targets[i]]),
  );
  const range = document.createRange();
  const written = new Map<HintTarget, HintBox>();
  function readText(element: Element, child: ChildNode, target: HintTarget | null) {
    range.selectNodeContents(child);
    for (const rect of range.getClientRects()) {
      const run = clip(rect, contentBounds(element));
      if (!nonempty(run)) continue;
      text.push(run);
      if (!target) continue;
      target.textLeft ??= run.left;
      const label = element.closest(STRETCHED) ? clip(run, target.box) : null;
      if (label && nonempty(label)) written.set(target, join(written.get(target) ?? label, label));
    }
  }
  function visit(element: Element, owner: HintTarget | null) {
    if (element.matches(".ev-hints,style,script,noscript,template")) return;
    // The badge changes from NORMAL to HINTS after measurement. Reserve its
    // whole row so a toolbar tag cannot cover the new status or its shortcuts.
    if (element.matches(".ev-modeline")) {
      icons.push(read(element).rect);
      return;
    }
    const target = owners.get(element) ?? owner;
    if (
      element.matches(
        'svg,img,video,canvas,[role="img"],[data-testid^="workspace-status-indicator-"],[data-testid$="-dot"]',
      )
    ) {
      const icon = clip(read(element).rect, contentBounds(element));
      if (nonempty(icon)) icons.push(icon);
      return;
    }
    if (element.matches("textarea,input,select,[data-prompt-editor]")) {
      const box = clip(read(element).rect, contentBounds(element));
      if (nonempty(box)) text.push(box);
      return;
    }
    if (!element.firstChild || !nonempty(contentBounds(element))) return;
    for (let child: ChildNode | null = element.firstChild; child; child = child.nextSibling) {
      if (child instanceof Element) {
        visit(child, target);
      } else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
        readText(element, child, target);
      }
    }
  }
  visit(root, null);
  // A little wider, so that the line to the tag ends beside the first letter and not on it.
  for (const [target, box] of written)
    target.box = { ...box, left: box.left - 3, right: box.right + 3 };
  const places = placeHintTags({
    targets,
    bounds,
    text,
    icons,
    rtl,
    labels: marks.map((m) => m.label),
    marked: marks.map((m) => m.family !== "general"),
  });
  return { places, rtl };
}

export function followHintTargets(reposition: () => void): () => void {
  let frame = 0;
  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      reposition();
    });
  }
  window.addEventListener("scroll", schedule, { capture: true, passive: true });
  window.addEventListener("resize", schedule);
  return () => {
    window.removeEventListener("scroll", schedule, { capture: true });
    window.removeEventListener("resize", schedule);
    if (frame) cancelAnimationFrame(frame);
  };
}

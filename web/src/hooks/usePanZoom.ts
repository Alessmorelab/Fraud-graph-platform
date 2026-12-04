import { useCallback, useEffect, useRef, useState } from "react";

export interface PanZoom {
  /** Attach to the <svg> element that receives wheel and drag gestures. */
  svgRef: (element: SVGSVGElement | null) => void;
  /** Apply to the <g> that wraps the drawing. */
  transform: string;
  dragging: boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  reset: () => void;
}

interface Options {
  /** Point (in viewBox units) that zooming keeps fixed, normally the viewBox centre. */
  center: { x: number; y: number };
  min?: number;
  max?: number;
  /** Pointer-downs on elements matching this selector are clicks, not pans. */
  interactiveSelector?: string;
}

interface View {
  x: number;
  y: number;
  k: number;
}

const IDENTITY: View = { x: 0, y: 0, k: 1 };

/** Mouse-wheel zoom and drag-to-pan for an SVG drawing. */
export function usePanZoom({
  center,
  min = 0.4,
  max = 2.6,
  interactiveSelector = "[data-interactive]",
}: Options): PanZoom {
  const [view, setView] = useState<View>(IDENTITY);
  const [dragging, setDragging] = useState(false);
  const [svg, setSvg] = useState<SVGSVGElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const drag = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null);

  const clamp = useCallback((k: number) => Math.min(max, Math.max(min, k)), [min, max]);

  useEffect(() => {
    if (!svg) return undefined;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
      setView((current) => ({ ...current, k: clamp(current.k * factor) }));
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as Element | null;
      if (target?.closest(interactiveSelector)) return;
      const current = viewRef.current;
      drag.current = { x: event.clientX, y: event.clientY, originX: current.x, originY: current.y };
      svg.setPointerCapture(event.pointerId);
      setDragging(true);
    };
    const onPointerMove = (event: PointerEvent) => {
      const start = drag.current;
      if (!start) return;
      // Convert screen pixels to viewBox units so the drawing tracks the cursor.
      // With preserveAspectRatio="xMidYMid meet" the limiting axis sets the scale.
      const box = svg.viewBox.baseVal;
      const ratio = Math.max(
        box.width / Math.max(1, svg.clientWidth),
        box.height / Math.max(1, svg.clientHeight),
      );
      setView((current) => ({
        ...current,
        x: start.originX + (event.clientX - start.x) * ratio,
        y: start.originY + (event.clientY - start.y) * ratio,
      }));
    };
    const endDrag = () => {
      drag.current = null;
      setDragging(false);
    };

    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("pointerdown", onPointerDown);
    svg.addEventListener("pointermove", onPointerMove);
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);
    svg.addEventListener("lostpointercapture", endDrag);
    return () => {
      svg.removeEventListener("wheel", onWheel);
      svg.removeEventListener("pointerdown", onPointerDown);
      svg.removeEventListener("pointermove", onPointerMove);
      svg.removeEventListener("pointerup", endDrag);
      svg.removeEventListener("pointercancel", endDrag);
      svg.removeEventListener("lostpointercapture", endDrag);
    };
  }, [svg, clamp, interactiveSelector]);

  const offsetX = view.x + center.x * (1 - view.k);
  const offsetY = view.y + center.y * (1 - view.k);
  return {
    svgRef: setSvg,
    transform: `translate(${offsetX.toFixed(2)} ${offsetY.toFixed(2)}) scale(${view.k.toFixed(4)})`,
    dragging,
    zoomIn: () => setView((current) => ({ ...current, k: clamp(current.k * 1.2) })),
    zoomOut: () => setView((current) => ({ ...current, k: clamp(current.k / 1.2) })),
    reset: () => setView(IDENTITY),
  };
}

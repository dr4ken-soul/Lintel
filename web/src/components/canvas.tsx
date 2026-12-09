'use client';

import { useEffect, useRef } from 'react';

/** Maximum device pixel ratio used for the backdrop canvas. */
const MAX_DPR = 1.5;

/** Spacing between registration marks, in CSS pixels. */
const MARK_SPACING = 96;

/** Radius of a registration mark's arms, in CSS pixels. */
const MARK_ARM = 5;

/**
 * The global backdrop is a native canvas, not an image and not a CSS
 * gradient: faint registration marks on paper, the way a printed sheet is
 * aligned before it is ruled.
 *
 * Drawing rules:
 * - device pixel ratio is capped at 1.5 so the backdrop stays cheap
 * - resize and scroll are coalesced into a single requestAnimationFrame
 * - the loop pauses entirely while the document is hidden
 * - there is no reduced-motion branch: the backdrop is static by nature
 */
export function Canvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    let frame = 0;
    let width = 0;
    let height = 0;

    const draw = () => {
      frame = 0;
      if (document.hidden) return;

      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const cssWidth = window.innerWidth;
      const cssHeight = window.innerHeight;

      if (canvas.width !== Math.round(cssWidth * dpr) || canvas.height !== Math.round(cssHeight * dpr)) {
        canvas.width = Math.round(cssWidth * dpr);
        canvas.height = Math.round(cssHeight * dpr);
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
      }
      width = cssWidth;
      height = cssHeight;

      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      // Registration marks drift with the scroll position, the way a plate
      // moves against a registration grid.
      const offsetY = (window.scrollY % MARK_SPACING) - MARK_SPACING;
      const offsetX = (window.scrollX % MARK_SPACING) - MARK_SPACING;

      context.strokeStyle = 'rgba(20, 20, 19, 0.055)';
      context.lineWidth = 1;

      for (let y = offsetY; y < height + MARK_SPACING; y += MARK_SPACING) {
        for (let x = offsetX; x < width + MARK_SPACING; x += MARK_SPACING) {
          const cx = Math.round(x) + 0.5;
          const cy = Math.round(y) + 0.5;
          context.beginPath();
          context.moveTo(cx - MARK_ARM, cy);
          context.lineTo(cx + MARK_ARM, cy);
          context.moveTo(cx, cy - MARK_ARM);
          context.lineTo(cx, cy + MARK_ARM);
          context.stroke();
        }
      }
    };

    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(draw);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        return;
      }
      schedule();
    };

    draw();
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div className="canvas" aria-hidden="true">
      <canvas ref={canvasRef} className="canvas-surface" />
    </div>
  );
}

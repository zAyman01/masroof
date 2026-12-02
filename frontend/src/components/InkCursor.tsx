"use client";

import { useEffect } from "react";

const FADE_MS = 700;
const INK = "47, 95, 208";

/**
 * The pen's ink (the pointer itself is the CSS pen cursor in globals.css): a blot where a mouse or
 * stylus presses, and while it drags across the page a thin stroke that dries and fades. Nothing
 * on touch, inside text fields, or under reduced motion.
 */
export function InkCursor() {
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let canvas: HTMLCanvasElement | null = null;
    let ctx: CanvasRenderingContext2D | null = null;
    let points: { x: number; y: number; t: number }[] = [];
    let drawing = false;
    let frame = 0;

    const ensureCanvas = () => {
      if (canvas) return;
      canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.cssText = "position:fixed;inset:0;z-index:99;pointer-events:none";
      const dpr = window.devicePixelRatio || 1;
      canvas.width = innerWidth * dpr;
      canvas.height = innerHeight * dpr;
      canvas.style.width = `${innerWidth}px`;
      canvas.style.height = `${innerHeight}px`;
      ctx = canvas.getContext("2d");
      ctx?.scale(dpr, dpr);
      document.body.append(canvas);
    };

    const paint = () => {
      frame = 0;
      if (!ctx || !canvas) return;
      const now = performance.now();
      points = points.filter((p) => now - p.t < FADE_MS);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        if (b.t - a.t > 80) continue;
        const life = 1 - (now - b.t) / FADE_MS;
        ctx.strokeStyle = `rgba(${INK}, ${0.7 * life})`;
        ctx.lineWidth = 1.2 + 1.6 * life;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      if (points.length) frame = requestAnimationFrame(paint);
      else {
        canvas.remove();
        canvas = null;
        ctx = null;
      }
    };

    const writable = (e: PointerEvent) =>
      e.pointerType !== "touch" && !still.matches && !(e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable=true]"));

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || !writable(e)) return;
      const blot = document.createElement("span");
      blot.className = "ink-blot";
      blot.setAttribute("aria-hidden", "true");
      blot.style.left = `${e.clientX}px`;
      blot.style.top = `${e.clientY}px`;
      blot.addEventListener("animationend", () => blot.remove(), { once: true });
      document.body.append(blot);
      drawing = true;
      points.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    };
    const onMove = (e: PointerEvent) => {
      if (!drawing) return;
      ensureCanvas();
      points.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onUp = () => {
      drawing = false;
    };

    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      cancelAnimationFrame(frame);
      canvas?.remove();
    };
  }, []);
  return null;
}

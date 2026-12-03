"use client";

import { useEffect, useRef } from "react";

/** Samples kept on the line; one is taken every other frame, so the trace spans about three seconds. */
const SAMPLES = 90;

/**
 * The microphone level as a ballpoint trace: the pen zigzags harder the louder you speak, like a
 * needle on a drum, and the line runs the way the page is written (new ink at the inline end).
 * Drawn from the live stream (Web Audio AnalyserNode) on a canvas, so React does not re-render each
 * frame. Decorative: the timer carries the state. Under reduced motion it redraws a few times a second.
 */
export function LiveWave({ stream, className }: { stream: MediaStream | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !stream) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const audio = new AC();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 512;
    audio.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const ctx = canvas.getContext("2d");
    const style = getComputedStyle(canvas);
    const color = style.color;
    const rtl = style.direction === "rtl";
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const levels: number[] = Array(SAMPLES).fill(0);
    let frame = 0;
    let tick = 0;

    const level = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      // RMS, lifted so normal speech fills most of the height.
      return Math.min(1, Math.sqrt(sum / data.length) * 4.2);
    };

    const draw = () => {
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (rtl) ctx.setTransform(-dpr, 0, 0, dpr, w * dpr, 0);

      if (still || tick++ % 2 === 0) {
        levels.shift();
        levels.push(level());
      }
      const mid = h / 2;
      const step = w / (SAMPLES - 1);
      const point = (i: number) => {
        const amp = Math.max(0.04, levels[i]) * (h / 2 - 2);
        // Alternate up and down, with the slight unevenness of a hand.
        const wobble = Math.sin(i * 1.7) * 0.6;
        return [i * step, mid + (i % 2 ? -amp : amp) + wobble] as const;
      };

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = color;
      // The ballpoint: a firm stroke, then a faint second pass a hair off where the ink pooled.
      for (const [width, alpha, shift] of [
        [1.7, 1, 0],
        [1, 0.3, 0.7],
      ] as const) {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        const [x0, y0] = point(0);
        ctx.moveTo(x0, y0 + shift);
        for (let i = 1; i < SAMPLES; i++) {
          const [x, y] = point(i);
          const [px, py] = point(i - 1);
          ctx.quadraticCurveTo(px, py + shift, (px + x) / 2, (py + y) / 2 + shift);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      frame = still ? window.setTimeout(draw, 300) : requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(frame);
      void audio.close();
    };
  }, [stream]);

  return <canvas ref={ref} aria-hidden className={className} />;
}

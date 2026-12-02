"use client";

import { useEffect, useRef } from "react";

const BARS = 28;

/**
 * The microphone level as ink bars, drawn from the live stream (Web Audio AnalyserNode) on a
 * canvas, so React does not re-render each frame. Decorative: the timer carries the state.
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
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;
    audio.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const ctx = canvas.getContext("2d");
    const color = getComputedStyle(canvas).color;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;

    const draw = () => {
      if (!ctx) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      analyser.getByteFrequencyData(data);
      const gap = w / BARS;
      ctx.fillStyle = color;
      for (let i = 0; i < BARS; i++) {
        // Voice sits in the lower bins; mirror around the centre so the wave reads symmetric.
        const bin = Math.abs(i - BARS / 2) * 1.5 + 2;
        const v = data[Math.floor(bin)] / 255;
        const bh = Math.max(3, v * h * 0.95);
        const x = i * gap + gap * 0.25;
        ctx.beginPath();
        ctx.roundRect(x, (h - bh) / 2, gap * 0.5, bh, gap * 0.25);
        ctx.fill();
      }
      if (!still) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      void audio.close();
    };
  }, [stream]);

  return <canvas ref={ref} aria-hidden className={className} />;
}

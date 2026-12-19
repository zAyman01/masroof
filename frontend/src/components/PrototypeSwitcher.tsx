"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export function PrototypeSwitcher({ labels }: { labels: string[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const index = Math.max(0, labels.findIndex(label => label.startsWith(params.get("variant") ?? labels[0][0])));
  function cycle(step: number) {
    const query = new URLSearchParams(params);
    query.set("variant", labels[(index + step + labels.length) % labels.length][0]);
    router.replace(`?${query}`, { scroll: false });
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || document.querySelector("dialog[open]") ||
        (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]"))) return;
      if (e.key === "ArrowLeft") cycle(-1);
      if (e.key === "ArrowRight") cycle(1);
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  if (process.env.NODE_ENV === "production") return null;
  return <aside dir="ltr" className="fixed bottom-3 left-1/2 z-40 flex -translate-x-1/2 items-center rounded-full bg-slate-900 text-sm whitespace-nowrap text-white shadow-xl">
    <button className="size-12" onClick={() => cycle(-1)}>←</button>
    <bdi>{labels[index]}</bdi>
    <button className="size-12" onClick={() => cycle(1)}>→</button>
  </aside>;
}

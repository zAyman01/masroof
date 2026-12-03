import type { CSSProperties } from "react";

/**
 * A heading's words as separate spans, so the scroll-driven `.headline` styles in globals.css can ink
 * them in one after another. Spaces stay real text, so the heading reads and wraps as before.
 */
export function Words({ text }: { text: string }) {
  return text.split(" ").map((word, i, all) => (
    <span key={i}>
      <span className="w" style={{ "--i": i } as CSSProperties}>
        {word}
      </span>
      {i < all.length - 1 ? " " : null}
    </span>
  ));
}

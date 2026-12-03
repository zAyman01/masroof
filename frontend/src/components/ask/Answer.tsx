"use client";

import { memo, useEffect, useState, type ComponentPropsWithoutRef, type ElementType, type JSX } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useReduced } from "@/components/motion/MotionRoot";
import { cn } from "@/lib/utils";

/** How long a whole answer takes to write, whatever its length: short replies stay unhurried, long ones never drag. */
const WRITE_MS = { min: 600, max: 2600, perChar: 14 };
const TICK_MS = 28;

/**
 * Reveals `text` word by word, the way a line gets written, and calls `onDone` at the end. Cutting at
 * spaces keeps markdown marks (`**`, `|`) from flashing as half-typed symbols for long.
 */
function useWritten(text: string, animate: boolean, onTick?: () => void, onDone?: () => void) {
  const reduced = useReduced();
  const run = animate && !reduced;
  const [shown, setShown] = useState(run ? 0 : text.length);

  useEffect(() => {
    if (!run) return;
    const total = Math.min(WRITE_MS.max, Math.max(WRITE_MS.min, text.length * WRITE_MS.perChar));
    const step = Math.max(1, Math.ceil(text.length / (total / TICK_MS)));
    let at = 0;
    const id = window.setInterval(() => {
      at = Math.min(text.length, at + step);
      // Finish the current word so no half word is ever on the page.
      while (at < text.length && !/\s/.test(text[at])) at++;
      setShown(at);
      onTick?.();
      if (at >= text.length) {
        window.clearInterval(id);
        onDone?.();
      }
    }, TICK_MS);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per message; the callbacks are fire-and-forget
  }, [run, text]);

  // Not animating (reduced motion, or an old message): the whole text, whatever `shown` holds.
  const end = run ? shown : text.length;
  return { visible: text.slice(0, end), writing: run && end < text.length };
}

/** Strips rehype's AST `node` prop before forwarding attributes to intrinsic DOM elements. */
function omitNode<T extends { node?: unknown }>(props: T): Omit<T, "node"> {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

/** Every block decides its own direction, so an English line inside an Arabic answer reads left to right. */
const auto = <T extends keyof JSX.IntrinsicElements>(Tag: T) =>
  function Block(props: ComponentPropsWithoutRef<T> & { node?: unknown }) {
    const Any = Tag as unknown as ElementType;
    return <Any dir="auto" {...omitNode(props)} />;
  };

const components: Components = {
  p: auto("p"),
  li: auto("li"),
  h1: auto("h3"),
  h2: auto("h3"),
  h3: auto("h4"),
  h4: auto("h4"),
  blockquote: auto("blockquote"),
  td: auto("td"),
  th: auto("th"),
  table: (props) => (
    <div className="md-table">
      <table {...omitNode(props)} />
    </div>
  ),
  a: (props) => <a {...omitNode(props)} target="_blank" rel="noreferrer noopener" />,
};

/**
 * An assistant answer: markdown (GitHub flavour, so tables and lists work) set on the ledger page,
 * written in word by word with the pen nib at the end of the line while it writes.
 */
export const Answer = memo(
  function Answer({
    text,
    dir,
    animate,
    onTick,
    onDone,
    className,
  }: {
    text: string;
    dir: "rtl" | "ltr";
    animate: boolean;
    onTick?: () => void;
    onDone?: () => void;
    className?: string;
  }) {
    const { visible, writing } = useWritten(text, animate, onTick, onDone);
    return (
      <div dir={dir} className={cn("md", writing && "md-writing", className)}>
        {/* While it writes, screen readers get the whole answer at once instead of every word. */}
        <div className="md-body" aria-hidden={writing || undefined}>
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
            {visible}
          </ReactMarkdown>
        </div>
        {writing && <span className="sr-only">{text}</span>}
      </div>
    );
  },
  (prev, next) =>
    prev.text === next.text &&
    prev.dir === next.dir &&
    prev.animate === next.animate &&
    prev.className === next.className,
);

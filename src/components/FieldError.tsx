/** Inline field error; announced when it appears. Renders nothing visible when empty. */
export function FieldError({ id, text }: { id: string; text?: string }) {
  return (
    <p id={id} role={text ? "alert" : undefined} className="text-sm font-medium text-destructive empty:hidden">
      {text ?? ""}
    </p>
  );
}

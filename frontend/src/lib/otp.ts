const CELLS = 6;

/** Western digits only: Arabic-Indic and Eastern Arabic-Indic digits are mapped, everything else dropped. */
function digitsOf(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");
}

/**
 * What a change in cell `index` does to the six code cells. One digit fills the cell (typing into a
 * filled cell reports old + new, and the new digit wins); several (paste, SMS/email autofill into
 * any cell) fill from `index` onward, extra digits dropped. Focus moves to the next empty cell, or
 * the last. Empty input clears the cell; input with no digits changes nothing.
 */
export function applyOtp(cells: string[], index: number, input: string): { cells: string[]; focus: number } {
  const next = [...cells];
  if (input === "") {
    next[index] = "";
    return { cells: next, focus: index };
  }
  let d = digitsOf(input);
  if (d === "") return { cells: next, focus: index };
  if (d.length === 2 && cells[index] !== "" && d[0] === cells[index]) d = d[1];
  for (let i = 0; i < d.length && index + i < CELLS; i++) next[index + i] = d[i];
  const after = Math.min(CELLS - 1, index + d.length);
  const empty = next.findIndex((c, i) => i >= after && c === "");
  return { cells: next, focus: empty === -1 ? CELLS - 1 : empty };
}

/** The code once all six cells hold a digit, else null. */
export function otpCode(cells: string[]): string | null {
  return cells.length === CELLS && cells.every((c) => /^\d$/.test(c)) ? cells.join("") : null;
}

/** One-at-a-time guard for verifying a code: `enter()` is true only when no verification is in flight. */
export function submitGate(): { enter(): boolean; release(): void } {
  let busy = false;
  return {
    enter() {
      if (busy) return false;
      busy = true;
      return true;
    },
    release() {
      busy = false;
    },
  };
}

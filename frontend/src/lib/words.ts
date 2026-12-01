/** How many words of the problem sentence are inked at scroll progress `progress` (0..1). */
export function litCount(progress: number, total: number): number {
  return Math.round(Math.min(1, Math.max(0, progress)) * total);
}

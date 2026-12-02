const W = 100;
const H = 32;

/** SVG polyline points for a bare trend line in a 100x32 box (highest value at the top). Empty under two points. */
export function sparkPoints(values: number[]): string {
  if (values.length < 2) return "";
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return values
    .map((v, i) => {
      const x = Math.round((i * W) / (values.length - 1));
      const y = hi === lo ? H / 2 : Math.round(H - ((v - lo) * H) / (hi - lo));
      return `${x},${y}`;
    })
    .join(" ");
}

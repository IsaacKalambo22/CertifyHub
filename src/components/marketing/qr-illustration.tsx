import { cn } from "@/lib/utils";

const SIZE = 25;

/** Deterministic module pattern: same output on every render, no randomness at runtime. */
function modules(seed: number): boolean[][] {
  let state = seed;
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const grid = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => next() > 0.52));

  const inFinder = (r: number, c: number) =>
    [
      [0, 0],
      [0, SIZE - 7],
      [SIZE - 7, 0],
    ].some(([fr, fc]) => r >= fr - 1 && r <= fr + 7 && c >= fc - 1 && c <= fc + 7);

  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (inFinder(r, c)) grid[r][c] = false;
  return grid;
}

function Finder({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width={7} height={7} rx={1.4} fill="currentColor" />
      <rect x={x + 1} y={y + 1} width={5} height={5} rx={0.9} fill="white" />
      <rect x={x + 2} y={y + 2} width={3} height={3} rx={0.6} fill="currentColor" />
    </g>
  );
}

/**
 * A decorative, non-scannable QR-style graphic for illustrative previews.
 * Real verification QR codes are generated per certificate in a later milestone.
 */
export function QrIllustration({ className, seed = 7 }: { className?: string; seed?: number }) {
  const grid = modules(seed);
  return (
    <svg
      viewBox={`-1 -1 ${SIZE + 2} ${SIZE + 2}`}
      className={cn("text-slate-900", className)}
      role="img"
      aria-label="Illustration of a QR code (not scannable)"
    >
      <rect x={-1} y={-1} width={SIZE + 2} height={SIZE + 2} rx={2} fill="white" />
      {grid.flatMap((row, r) =>
        row.map((on, c) => (on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} rx={0.25} fill="currentColor" /> : null)),
      )}
      <Finder x={0} y={0} />
      <Finder x={SIZE - 7} y={0} />
      <Finder x={0} y={SIZE - 7} />
    </svg>
  );
}

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const FULL_DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** The smallest of 1, 2, 5 × 10ⁿ steps that fits the maximum in at most four whole-number steps. */
export function axisStep(max: number): number {
  for (let magnitude = 1; ; magnitude *= 10) {
    for (const base of [1, 2, 5]) if (base * magnitude * 4 >= max) return base * magnitude;
  }
}

/** One column per day. Each day shows its value on hover or focus; a table carries the same data for screen readers. */
export function DailyColumns({ data, unit, caption }: { data: ReadonlyArray<{ day: string; count: number }>; unit: [one: string, many: string]; caption: string }) {
  const max = Math.max(...data.map((d) => d.count));
  const step = axisStep(max);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step).reverse();
  const label = (count: number) => `${count} ${count === 1 ? unit[0] : unit[1]}`;

  return (
    <div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3" aria-hidden>
        <div className="relative h-44 lg:h-64 w-6 text-right text-xs text-muted-foreground tabular-nums">
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(tick / top) * 100}%` }}>{tick}</span>
          ))}
        </div>
        <div className="relative h-44 lg:h-64">
          {ticks.map((tick) => (
            <div key={tick} className="absolute inset-x-0 border-t" style={{ bottom: `${(tick / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex">
            {data.map((d, i) => (
              <div key={d.day} className="group relative flex flex-1 items-end justify-center px-px">
                {d.count > 0 && (
                  <div className="w-full max-w-6 rounded-t-[4px] bg-chart-1 transition-opacity group-hover:opacity-80" style={{ height: `${(d.count / top) * 100}%` }} />
                )}
                <div
                  className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-lg border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md group-hover:block ${i < 3 ? "left-0" : i > data.length - 4 ? "right-0" : "left-1/2 -translate-x-1/2"}`}
                >
                  <div className="font-semibold">{label(d.count)}</div>
                  <div className="text-muted-foreground">{FULL_DAY.format(new Date(d.day))}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div />
        <div className="mt-2 flex justify-between text-xs text-muted-foreground">
          <span>{DAY.format(new Date(data[0].day))}</span>
          <span>Today</span>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">Show as a table</summary>
        <table className="mt-2 w-full max-w-xs text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead className="text-left text-muted-foreground">
            <tr><th scope="col" className="py-1 font-medium">Day (UTC)</th><th scope="col" className="py-1 text-right font-medium">{unit[1]}</th></tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.day} className="border-t"><td className="py-1">{DAY.format(new Date(d.day))}</td><td className="py-1 text-right tabular-nums">{d.count}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

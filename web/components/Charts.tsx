'use client';
// 🤖 Small charts for the Insights page, in plain HTML and CSS (no chart library). The rules they follow: thin bars with
// a rounded end at the data and a square end at the baseline, hairline gridlines, a 2px gap in the card's own colour
// between marks that touch, a legend once there are two series, a tooltip on hover or tap (and with the arrow keys once
// the chart has focus), and "Show as a table" for every number. The colours are the dark steps of a colour-blind-safe
// palette, checked against the card (#171a21): blue, orange and aqua pass the colour-blindness checks next to each other.
import { Fragment, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

export const COLORS = {
  blue: '#338ced', // series 1
  orange: '#e76624', // series 2
  aqua: '#00a888', // series 3
  gray: '#747a88', // what a highlighted series is compared with
  warn: '#f5b942', // the site's amber
  bad: '#eb6263',
};

/** The blue ramp from dark (little) to light (a lot): on a dark page more is lighter. */
const RAMP = ['#0e3d7e', '#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#9dc8f7', '#b6d5f8', '#cce3fd'];
const RGB = RAMP.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
/** A value from 0 to 1 as a colour of the ramp (in between its steps, mixed). */
export function heat(v: number): string {
  const x = Math.min(1, Math.max(0, v || 0)) * (RGB.length - 1);
  const i = Math.min(RGB.length - 2, Math.floor(x)), f = x - i;
  return `rgb(${RGB[i].map((a, j) => Math.round(a + (RGB[i + 1][j] - a) * f)).join(',')})`;
}

/** Round numbers for an axis from 0 to at least max, about n steps of 1, 2, 2.5 or 5 × 10ⁿ. */
export function niceTicks(max: number, n = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / n, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw - 1e-12)!;
  const steps = Math.ceil(max / step - 1e-9);
  return Array.from({ length: steps + 1 }, (_, i) => +(i * step).toPrecision(12));
}

// ---------------- the frame: title, legend, table view ----------------
export type Key = { name: string; color: string; kind?: 'bar' | 'dash' };
export type TableData = { cols: string[]; rows: ReactNode[][] };

/** A chart with its title and legend above it, and a button that shows the same numbers as a table. */
export function Figure({ title, keys, table, children }: { title: string; keys?: Key[]; table?: TableData; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="chart card">
      <figcaption className="chart-head">
        <b>{title}</b>
        {keys && keys.length > 0 && (
          <span className="legend">
            {keys.map((k) => (
              <span key={k.name}>
                <i className={`key ${k.kind || 'bar'}`} style={{ '--c': k.color } as CSSProperties} aria-hidden="true" />
                {k.name}
              </span>
            ))}
          </span>
        )}
        {table && (
          <button type="button" className="link" onClick={() => setAsTable(!asTable)} aria-pressed={asTable}>
            {asTable ? 'Show the chart' : 'Show as a table'}
          </button>
        )}
      </figcaption>
      {asTable && table ? <TableView {...table} /> : children}
    </figure>
  );
}

export function TableView({ cols, rows }: TableData) {
  return (
    <div className="scroll">
      <table className="grid nums">
        <thead><tr>{cols.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

// ---------------- tooltips ----------------
export type TipRow = { color?: string; value: string; label?: string };
type TipText = { title: string; rows: TipRow[] };
type Tip = TipText & { x: number; y: number };

function TipBox({ tip }: { tip: Tip | null }) {
  return (
    <div className="tip" style={tip ? { left: tip.x, top: tip.y } : { display: 'none' }} aria-live="polite">
      {tip && (
        <>
          <div className="t">{tip.title}</div>
          {tip.rows.map((r, i) => (
            <div className="r" key={i}>
              {r.color && <i style={{ background: r.color }} aria-hidden="true" />}
              <b>{r.value}</b>
              {r.label && <span>{r.label}</span>}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

/** Hover, tap and the arrow keys for a chart whose marks carry data-i (their number): the mark's tooltip shows above it.
 *  ← → move by one, ↑ ↓ by `down` (a row of a grid), Esc hides it. */
function useTips(n: number, text: (i: number) => TipText, down = 1) {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [act, setAct] = useState(-1);
  const show = (i: number) => {
    const root = box.current, el = root?.querySelector<HTMLElement>(`[data-i="${i}"]`);
    if (!root || !el) return;
    const mark = el.querySelector<HTMLElement>('[data-mark]'); // a column's tooltip sits on its bars, not on its whole height
    const a = root.getBoundingClientRect(), b = (mark && mark.offsetHeight ? mark : el).getBoundingClientRect();
    const half = Math.min(90, a.width / 2);
    setTip({ ...text(i), x: Math.min(Math.max(b.left + b.width / 2 - a.left, half), a.width - half), y: b.top - a.top });
    setAct(i);
  };
  const hide = () => {
    setTip(null);
    setAct(-1);
  };
  const point = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    if (!el || !box.current?.contains(el)) return hide();
    if (+el.dataset.i! !== act) show(+el.dataset.i!);
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') return hide();
    const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: down, ArrowUp: -down } as Record<string, number>)[e.key];
    if (step === undefined || !n) return;
    e.preventDefault();
    show(act < 0 ? 0 : Math.min(n - 1, Math.max(0, act + step)));
  };
  return { props: { ref: box, tabIndex: 0, onPointerMove: point, onPointerDown: point, onPointerLeave: hide, onKeyDown: key, onBlur: hide }, tip, act };
}

// ---------------- horizontal bars ----------------
export type Series = { name: string; color: string };

/** One row per thing, a bar per series (side by side, a 2px gap between them), on one axis from 0 to max. The values of
 *  the series `label` are written at the ends of its bars. */
export function HBars({ rows, series, max, ticks, fmt, tickFmt = fmt, label, name }: {
  rows: { label: string; values: number[] }[]; series: Series[]; max: number; ticks: number[];
  fmt: (v: number) => string; tickFmt?: (v: number) => string; label?: number; name: string;
}) {
  const pct = (v: number) => `${(Math.min(Math.max(v || 0, 0), max) / max) * 100}%`;
  const { props, tip, act } = useTips(rows.length, (i) => ({
    title: rows[i].label,
    rows: series.map((s, j) => ({ color: s.color, value: fmt(rows[i].values[j]), label: series.length > 1 ? s.name : undefined })),
  }));
  return (
    <div className={`hbars chart-body${series.length > 1 ? ' pairs' : ''}`} role="group" aria-label={`${name}. Use the arrow keys to read each row.`} {...props}>
      {rows.map((r, i) => (
        <div className={`hrow${act === i ? ' on' : ''}`} key={i} data-i={i}>
          <div className="name" title={r.label}>{r.label}</div>
          <div className="plot">
            {ticks.map((t) => <i key={t} className={t ? 'gl' : 'gl zero'} style={{ left: pct(t) }} />)}
            {series.map((s, j) => (
              <div className="bl" key={j}>
                <span className="bar" style={{ width: pct(r.values[j]), background: s.color }} />
                {label === j && <span className="val">{fmt(r.values[j])}</span>}
              </div>
            ))}
          </div>
        </div>
      ))}
      {ticks.length > 1 && (
        <div className="hrow axis" aria-hidden="true">
          <div />
          <div className="plot">{ticks.map((t) => <span key={t} style={{ left: pct(t) }}>{tickFmt(t)}</span>)}</div>
        </div>
      )}
      <TipBox tip={tip} />
    </div>
  );
}

// ---------------- columns (stacked) ----------------
export type Col = { label: string; title: string; parts: number[] };

/** Columns from one baseline, each made of its series' parts stacked (with a 2px gap between them); the column is its
 *  own hit area, and its tooltip lists every series. `marker`: a dashed line between two columns (after column `at`). */
export function Columns({ cols, series, ticks, tickFmt, fmt, labels, marker, height = 200, name, total }: {
  cols: Col[]; series: Series[]; ticks: number[]; tickFmt: (v: number) => string; fmt: (v: number) => string;
  labels: number[]; marker?: { at: number; label: string } | null; height?: number; name: string; total?: string;
}) {
  const top = ticks[ticks.length - 1] || 1;
  const h = (v: number) => `${(Math.min(v, top) / top) * 100}%`;
  const x = (i: number) => `${(i / cols.length) * 100}%`;
  const { props, tip, act } = useTips(cols.length, (i) => {
    const rows = series.map((s, j) => ({ color: s.color, value: fmt(cols[i].parts[j]), label: s.name })).filter((_, j) => cols[i].parts[j] > 0);
    const out: TipRow[] = rows.length ? rows : [{ value: fmt(0) }];
    if (total && rows.length > 1) out.push({ value: fmt(cols[i].parts.reduce((a, b) => a + b, 0)), label: total });
    return { title: cols[i].title, rows: out };
  });
  return (
    <div className="cols chart-body" role="group" aria-label={`${name}. Use the arrow keys to read each column.`} {...props}>
      <div className="yax" style={{ height }} aria-hidden="true">
        {ticks.map((t) => <span key={t} style={{ bottom: h(t) }}>{tickFmt(t)}</span>)}
      </div>
      <div className="cplot" style={{ height }}>
        {ticks.map((t) => <i key={t} className={t ? 'gl' : 'gl zero'} style={{ bottom: h(t) }} />)}
        <div className="slots">
          {cols.map((c, i) => {
            const sum = c.parts.reduce((a, b) => a + b, 0);
            const last = c.parts.reduce((m, p, j) => (p > 0 ? j : m), -1);
            return (
              <div className={`slot${act === i ? ' on' : ''}`} key={i} data-i={i}>
                <div className="stack" style={{ height: h(sum) }} data-mark>
                  {c.parts.map((p, j) => p > 0 && <i key={j} className={j === last ? 'top' : ''} style={{ flexGrow: p, background: series[j].color }} />)}
                </div>
              </div>
            );
          })}
        </div>
        {marker && (
          <div className={`mark${marker.at + 1 > cols.length / 2 ? ' flip' : ''}`} style={{ left: x(marker.at + 1) }}>
            <span>{marker.label}</span>
          </div>
        )}
      </div>
      <div className="xax" aria-hidden="true">
        {labels.map((i) => <span key={i} style={{ left: `${((i + 0.5) / cols.length) * 100}%` }}>{cols[i].label}</span>)}
      </div>
      <TipBox tip={tip} />
    </div>
  );
}

// ---------------- heatmap ----------------
/** A grid of cells coloured by a value from 0 to max (more is lighter), with the colour scale under it. Column labels
 *  show every `every` columns (every other one of those on a phone), at the left edge of their cell. */
export function Heatmap({ rows, cols, long, values, max = 1, fmt, every, name, scale }: {
  rows: string[]; cols: string[]; long: (r: number, c: number) => string; values: number[][]; max?: number; fmt: (v: number) => string;
  every: number; name: string; scale: string;
}) {
  const w = cols.length;
  const { props, tip, act } = useTips(rows.length * w, (i) => ({
    title: long(Math.floor(i / w), i % w), rows: [{ value: fmt(values[Math.floor(i / w)][i % w]) }],
  }), w);
  return (
    <>
      <div className="heat chart-body" style={{ gridTemplateColumns: `2.6rem repeat(${w}, minmax(0, 1fr))` }} role="group"
        aria-label={`${name}. Use the arrow keys to read each cell.`} {...props}>
        {rows.map((r, ri) => (
          <Fragment key={r}>
            <span className="rl">{r}</span>
            {cols.map((_, ci) => {
              const i = ri * w + ci;
              return <i key={ci} data-i={i} className={act === i ? 'on' : ''} style={{ background: heat(values[ri][ci] / max) }} />;
            })}
          </Fragment>
        ))}
        <span />
        {cols.map((c, ci) => <span key={ci} className={ci % (2 * every) ? 'cl odd' : 'cl'} aria-hidden="true">{ci % every ? '' : c}</span>)}
        <TipBox tip={tip} />
      </div>
      <div className="scale small muted">
        <span>{fmt(0)}</span>
        <i style={{ background: `linear-gradient(to right, ${RAMP.join(', ')})` }} aria-hidden="true" />
        <span>{fmt(max)}</span>
        <span>{scale}</span>
      </div>
    </>
  );
}

// ---------------- in tables and tiles ----------------
/** A value as a short bar and its number (the part not reached is a dim step of the same colour). */
export function Meter({ value, max = 1, min = 0, text, color = COLORS.blue, title }: {
  value: number; max?: number; min?: number; text: string; color?: string; title?: string;
}) {
  const w = Math.max(0, Math.min(1, (value - min) / (max - min))) * 100;
  return (
    <span className="meter" title={title}>
      <span className="track" style={{ '--c': color } as CSSProperties} aria-hidden="true"><span style={{ width: `${w}%` }} /></span>
      <span className="mv">{text}</span>
    </span>
  );
}

/** A chance's colour: blue when it's likely, amber when it's a toss-up, red when it's unlikely. */
export const chanceColor = (p: number) => (p >= 0.6 ? COLORS.blue : p >= 0.3 ? COLORS.warn : COLORS.bad);

/** Headline numbers: a label over each value. */
export function Tiles({ items }: { items: { label: string; value: string; help?: string }[] }) {
  return (
    <div className="tiles">
      {items.map((x) => (
        <div className="tile" key={x.label} title={x.help}>
          <div className="l">{x.label}{x.help ? <span aria-hidden="true"> ⓘ</span> : null}</div>
          <div className="v">{x.value}</div>
          {x.help && <span className="sr">{x.help}</span>}
        </div>
      ))}
    </div>
  );
}

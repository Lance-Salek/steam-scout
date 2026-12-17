import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PricePoint } from "../../../shared/types";
import { api } from "../api/client";
import { formatCents } from "../lib/format";
import styles from "./ChartPanel.module.css";

// Mirrors the tokens in global.css; Recharts writes these into SVG attributes.
const CHART = {
  line: "#3d8bfd",
  low: "#5cc28a",
  grid: "#2a303b",
  axis: "#737c8c",
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Round y-axis ticks in cents ($5, $10, $20 ...) with about four steps up to the highest price. */
function priceTicks(maxCents: number): number[] {
  const steps = [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000];
  const step = steps.find((candidate) => maxCents / candidate <= 4) ?? 50000;
  const top = Math.ceil((maxCents * 1.05) / step) * step;
  return Array.from({ length: top / step + 1 }, (_, index) => index * step);
}

const dayLabel = (t: number) =>
  new Date(t).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

/** Only the days where the price changed, newest first, for the table view. */
function priceChanges(points: PricePoint[]): PricePoint[] {
  return points.filter((point, index) => index === 0 || point.finalCents !== points[index - 1]!.finalCents).reverse();
}

interface TooltipProps {
  active?: boolean;
  payload?: { payload: PricePoint }[];
  currency: string;
}

function ChartTooltip({ active, payload, currency }: TooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className={styles.tooltip}>
      <span className="muted">{dayLabel(point.t)}</span>
      <strong className="tabular">
        {formatCents(point.finalCents, currency)}
        {point.discountPercent > 0 && <span className="muted"> ({point.discountPercent}% off)</span>}
      </strong>
    </div>
  );
}

export function PriceHistoryChart({ appid }: { appid: number }) {
  const [showTable, setShowTable] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["prices", appid],
    queryFn: () => api.prices(appid),
    staleTime: 30 * 60_000,
  });

  if (data?.isFree) return null;

  const points = data?.points ?? [];
  const currency = data?.currency ?? "USD";
  const lowestRecorded = points.reduce<number | null>(
    (min, point) => (min === null || point.finalCents < min ? point.finalCents : min),
    null,
  );
  // A step line only draws up to its last point, so repeat today's price at "now".
  const last = points.at(-1);
  const series = last && Date.now() - last.t > DAY_MS / 2 ? [...points, { ...last, t: Date.now() }] : points;
  const maxCents = Math.max(...points.map((point) => point.initialCents), data?.allTimeLow?.cents ?? 0, 1);
  const ticks = priceTicks(maxCents);
  const atLow = data?.current && data.allTimeLow && data.current.finalCents <= data.allTimeLow.cents;

  return (
    <section className="panel" aria-labelledby="prices-heading">
      <div className={styles.header}>
        <div>
          <h2 id="prices-heading" className="panel-title">
            Price history
          </h2>
          <div className={styles.stats}>
            <div>
              <span className={styles.statLabel}>Now</span>
              <span className={`${styles.statValue} tabular`}>
                {data?.current ? formatCents(data.current.finalCents, currency) : "—"}
              </span>
            </div>
            <div>
              <span className={styles.statLabel}>Lowest tracked here</span>
              <span className={`${styles.statValue} tabular`}>
                {lowestRecorded !== null ? formatCents(lowestRecorded, currency) : "—"}
              </span>
            </div>
            <div>
              <span className={styles.statLabel}>All-time low</span>
              <span className={`${styles.statValue} tabular`}>
                {data?.allTimeLow ? formatCents(data.allTimeLow.cents, "USD") : "—"}
              </span>
              {data?.allTimeLow && <span className="muted tabular">{dayLabel(data.allTimeLow.t)}</span>}
            </div>
          </div>
        </div>
        {atLow && <span className={styles.badge}>At its all-time low</span>}
      </div>

      {isLoading && <div className="skeleton" style={{ height: 200 }} />}
      {error && <p className="secondary">Price history is unavailable right now.</p>}

      {data && points.length < 2 && (
        <p className={`secondary ${styles.empty}`}>
          {points[0]
            ? `Steam Scout started tracking this game's price on ${dayLabel(points[0].t)}. The chart fills in as the price is recorded each day.`
            : "This game has no price on Steam yet."}
        </p>
      )}

      {data && points.length >= 2 && !showTable && (
        <div className={styles.chart} role="img" aria-label="Steam price over time">
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART.line} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={CHART.line} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(t: number) =>
                  new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
                }
                tick={{ fill: CHART.axis, fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                minTickGap={40}
              />
              <YAxis
                domain={[0, ticks.at(-1)!]}
                ticks={ticks}
                tickFormatter={(cents: number) => formatCents(cents, currency).replace(/\.00$/, "")}
                tick={{ fill: CHART.axis, fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                content={<ChartTooltip currency={currency} />}
                cursor={{ stroke: CHART.axis, strokeDasharray: "3 3" }}
              />
              {data.allTimeLow && (
                <ReferenceLine
                  y={data.allTimeLow.cents}
                  stroke={CHART.low}
                  strokeDasharray="4 4"
                  label={{ value: "All-time low", position: "insideTopLeft", fill: CHART.low, fontSize: 12 }}
                />
              )}
              <Area
                type="stepAfter"
                dataKey="finalCents"
                stroke={CHART.line}
                strokeWidth={2}
                fill="url(#priceFill)"
                isAnimationActive={false}
                activeDot={{ r: 4, stroke: "#161a21", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {data && points.length >= 2 && showTable && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Price changed on</th>
                <th scope="col">Price</th>
              </tr>
            </thead>
            <tbody>
              {priceChanges(points).map((point) => (
                <tr key={point.t}>
                  <td>{dayLabel(point.t)}</td>
                  <td className="tabular">
                    {formatCents(point.finalCents, currency)}
                    {point.discountPercent > 0 && ` (${point.discountPercent}% off)`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && (
        <div className={styles.footer}>
          <span className="muted">
            {points.length >= 2 ? `Steam price recorded daily since ${dayLabel(points[0]!.t)}. ` : ""}
            All-time low from CheapShark, across the stores it tracks.
          </span>
          {points.length >= 2 && (
            <button type="button" className="button button-ghost button-small" onClick={() => setShowTable(!showTable)}>
              {showTable ? "Show chart" : "Show as table"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

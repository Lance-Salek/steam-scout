import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PlayerPoint, PlayerRange } from "../../../shared/types";
import { api } from "../api/client";
import { formatCompact, formatNumber } from "../lib/format";
import styles from "./ChartPanel.module.css";

const RANGES: { value: PlayerRange; label: string }[] = [
  { value: "48h", label: "48 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "1y", label: "1 year" },
  { value: "all", label: "All time" },
];

// Recharts writes these into SVG attributes, where CSS variables aren't reliable,
// so the chart colours are mirrored from the tokens in global.css.
const CHART = {
  line: "#3d8bfd",
  grid: "#2a303b",
  axis: "#737c8c",
};

function tickFormatter(range: PlayerRange) {
  return (t: number) => {
    const date = new Date(t);
    if (range === "48h") return date.toLocaleTimeString("en-US", { hour: "numeric" });
    if (range === "7d" || range === "30d") return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return date.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
  };
}

function fullDate(t: number, range: PlayerRange) {
  const date = new Date(t);
  return range === "48h" || range === "7d"
    ? date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

/** Evenly spaced rows for the table view, always including the newest point. */
function sampleRows(points: PlayerPoint[], max = 24): PlayerPoint[] {
  if (points.length <= max) return [...points].reverse();
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => points[Math.round(i * step)]!).reverse();
}

interface TooltipProps {
  active?: boolean;
  payload?: { payload: PlayerPoint }[];
  range: PlayerRange;
}

function ChartTooltip({ active, payload, range }: TooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className={styles.tooltip}>
      <span className="muted">{fullDate(point.t, range)}</span>
      <strong className="tabular">{formatNumber(point.players)} players</strong>
    </div>
  );
}

export function PlayerChart({ appid }: { appid: number }) {
  const [range, setRange] = useState<PlayerRange>("30d");
  const [showTable, setShowTable] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["players", appid, range],
    queryFn: () => api.players(appid, range),
    placeholderData: keepPreviousData,
    staleTime: 10 * 60_000,
  });

  // While a new range loads, the previous range's points stay on screen.
  const points = data?.points ?? [];
  const rangeLabel = RANGES.find((option) => option.value === range)!.label.toLowerCase();

  return (
    <section className="panel" aria-labelledby="players-heading">
      <div className={styles.header}>
        <div>
          <h2 id="players-heading" className="panel-title">
            Players
          </h2>
          <div className={styles.stats}>
            <div>
              <span className={styles.statLabel}>Playing now</span>
              <span className={`${styles.statValue} tabular`}>
                {data?.current != null ? formatNumber(data.current) : "—"}
              </span>
            </div>
            <div>
              <span className={styles.statLabel}>Peak in range</span>
              <span className={`${styles.statValue} tabular`}>
                {data?.peak != null ? formatNumber(data.peak) : "—"}
              </span>
            </div>
          </div>
        </div>
        <div className="segmented" role="group" aria-label="Time range">
          {RANGES.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={range === option.value}
              onClick={() => setRange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && <div className="skeleton" style={{ height: 240 }} />}
      {error && <p className="secondary">Player history is unavailable right now.</p>}
      {data && points.length < 2 && (
        <p className={`secondary ${styles.empty}`}>
          {data.source === "local"
            ? "No player history for this game yet. Steam Scout records counts hourly for wishlisted games, so the chart fills in over time."
            : "Not enough data for this range yet."}
        </p>
      )}

      {data && points.length >= 2 && !showTable && (
        <div className={styles.chart} role="img" aria-label={`Concurrent players, ${rangeLabel}`}>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="playersFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART.line} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={CHART.line} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={tickFormatter(range)}
                tick={{ fill: CHART.axis, fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                minTickGap={40}
              />
              <YAxis
                tickFormatter={formatCompact}
                tick={{ fill: CHART.axis, fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip
                content={<ChartTooltip range={range} />}
                cursor={{ stroke: CHART.axis, strokeDasharray: "3 3" }}
              />
              <Area
                type="monotone"
                dataKey="players"
                stroke={CHART.line}
                strokeWidth={2}
                fill="url(#playersFill)"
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
                <th scope="col">Date</th>
                <th scope="col">Players</th>
              </tr>
            </thead>
            <tbody>
              {sampleRows(points).map((point) => (
                <tr key={point.t}>
                  <td>{fullDate(point.t, range)}</td>
                  <td className="tabular">{formatNumber(point.players)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && (
        <div className={styles.footer}>
          <span className="muted">
            {data.source === "steamcharts"
              ? "History from SteamCharts. Older periods are monthly averages."
              : "History recorded by Steam Scout."}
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

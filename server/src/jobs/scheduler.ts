import { config } from "../config.js";
import type { Repositories } from "../db/repositories.js";
import { runScheduledTasks } from "./tasks.js";

/**
 * Runs the scheduled tasks inside the server process, for self-hosting with
 * `npm start` or `npm run dev`. On Vercel there is no long-running process, so
 * Vercel Cron calls /api/cron/run instead (see vercel.json).
 */
export function startScheduler(repos: Repositories) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const report = await runScheduledTasks(repos);
      console.log(
        "[tasks]",
        Object.entries(report)
          .map(([name, result]) => `${name}: ${result}`)
          .join("; "),
      );
    } finally {
      running = false;
    }
  };

  const first = setTimeout(run, 15_000);
  const timer = setInterval(run, config.jobs.priceCheckMs);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

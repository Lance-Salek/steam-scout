import { Router } from "express";
import { config } from "../config.js";
import type { Repositories } from "../db/repositories.js";
import { runScheduledTasks } from "../jobs/tasks.js";
import { HttpError } from "../lib/errors.js";
import { safeEqual } from "../services/auth.js";

/**
 * The endpoint Vercel Cron calls on the schedule in vercel.json. Vercel sends the
 * CRON_SECRET environment variable as a bearer token, so nobody else can trigger it.
 */
export function cronRoutes(repos: Repositories) {
  const router = Router();

  router.get("/cron/run", async (req, res) => {
    if (!config.cronSecret) throw new HttpError(503, "Scheduled tasks are disabled: CRON_SECRET is not set");
    const header = req.get("authorization") ?? "";
    if (!safeEqual(header, `Bearer ${config.cronSecret}`)) throw new HttpError(401, "Unauthorized");
    res.json(await runScheduledTasks(repos));
  });

  return router;
}

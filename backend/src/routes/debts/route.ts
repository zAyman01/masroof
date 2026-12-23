import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import {
  defaultDeps,
  handleGetDebts,
  handleGetLinkable,
  handleLinkExpense,
  handlePayDebt,
  handlePostDebt,
  handlePreviewRepayment,
  handleScheduleDebt,
  handleUndoRepayment,
  handleUnlinkRepayment,
  handleWaiveDebtDates,
} from "./handler";

export const debtsRoute = new Hono<AppEnv>();

debtsRoute.get("/", (c) => handleGetDebts(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
debtsRoute.post("/", (c) => handlePostDebt(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
debtsRoute.post("/:id/schedule", (c) =>
  handleScheduleDebt(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/:id/schedule/waive", (c) =>
  handleWaiveDebtDates(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/:id/preview", (c) =>
  handlePreviewRepayment(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/:id/repayments", (c) =>
  handlePayDebt(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.get("/:id/linkable", (c) =>
  handleGetLinkable(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/:id/link", (c) =>
  handleLinkExpense(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/repayments/:id/undo", (c) =>
  handleUndoRepayment(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/repayments/:id/unlink", (c) =>
  handleUnlinkRepayment(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);

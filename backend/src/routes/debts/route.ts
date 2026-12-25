import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import {
  defaultDeps,
  handleDeleteReceipt,
  handleDeposits,
  handleLinkDeposit,
  handleConvertReceipt,
  handleEditReceipt,
  handleGetDebts,
  handleGetLinkable,
  handleLinkExpense,
  handlePatchDebt,
  handlePayDebt,
  handlePostDebt,
  handlePreviewRepayment,
  handleRecordReceipt,
  handleRestoreReceipt,
  handleScheduleDebt,
  handleUndoRepayment,
  handleUnlinkRepayment,
  handleWaiveDebtDates,
} from "./handler";

export const debtsRoute = new Hono<AppEnv>();

debtsRoute.get("/", (c) => handleGetDebts(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
debtsRoute.post("/", (c) => handlePostDebt(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
debtsRoute.patch("/:id", (c) =>
  handlePatchDebt(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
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
debtsRoute.get("/deposits", (c) =>
  handleDeposits(c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/:id/receipts/link", (c) =>
  handleLinkDeposit(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/receipts/:id/convert", (c) =>
  handleConvertReceipt(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/:id/receipts", (c) =>
  handleRecordReceipt(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.patch("/receipts/:id", (c) =>
  handleEditReceipt(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/receipts/:id/delete", (c) =>
  handleDeleteReceipt(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
debtsRoute.post("/receipts/:id/restore", (c) =>
  handleRestoreReceipt(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);

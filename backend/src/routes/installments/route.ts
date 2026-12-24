import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import {
  defaultDeps,
  handleCancelPlan,
  handleDeletePlan,
  handleGetDaftar,
  handleGameya,
  handleGetLinkable,
  handleLinkExpense,
  handleMoveFixedItem,
  handlePayInstallment,
  handlePostPlan,
  handlePreviewFixedItemMove,
  handlePreviewCancellation,
  handlePreviewPayment,
  handlePreviewRestore,
  handlePreviewSettlement,
  handleRestorePlan,
  handleSettlePlan,
  handleUndoPayment,
  handleUndoSettlement,
  handleUnlinkPayment,
  handleUnlinkSettlement,
  handleUpdatePlan,
} from "./handler";

export const installmentsRoute = new Hono<AppEnv>();

installmentsRoute.post("/gameya", (c) => handleGameya(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
installmentsRoute.post("/:id/payouts", (c) =>
  handleGameya(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }, c.req.param("id")),
);
installmentsRoute.post("/:id/payout-completion", (c) =>
  handleGameya(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }, c.req.param("id")),
);

installmentsRoute.get("/", (c) => handleGetDaftar(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
installmentsRoute.post("/", (c) => handlePostPlan(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
installmentsRoute.patch("/:id", (c) =>
  handleUpdatePlan(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.delete("/:id", (c) =>
  handleDeletePlan(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/preview", (c) =>
  handlePreviewPayment(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/payments", (c) =>
  handlePayInstallment(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/payments/:id/undo", (c) =>
  handleUndoPayment(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.get("/:id/linkable", (c) =>
  handleGetLinkable(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/link", (c) =>
  handleLinkExpense(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/payments/:id/unlink", (c) =>
  handleUnlinkPayment(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/settle/preview", (c) =>
  handlePreviewSettlement(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/settle", (c) =>
  handleSettlePlan(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/settlements/:id/undo", (c) =>
  handleUndoSettlement(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/settlements/:id/unlink", (c) =>
  handleUnlinkSettlement(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/cancel/preview", (c) =>
  handlePreviewCancellation(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/cancel", (c) =>
  handleCancelPlan(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/restore/preview", (c) =>
  handlePreviewRestore(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/:id/restore", (c) =>
  handleRestorePlan(c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/fixed-items/:id/move/preview", (c) =>
  handlePreviewFixedItemMove(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);
installmentsRoute.post("/fixed-items/:id/move", (c) =>
  handleMoveFixedItem(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
);

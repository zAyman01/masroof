import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import {
  defaultDeps,
  handleGetDaftar,
  handleGetLinkable,
  handleLinkExpense,
  handlePayInstallment,
  handlePostPlan,
  handlePreviewPayment,
  handleUndoPayment,
  handleUnlinkPayment,
  handleUpdatePlan,
} from "./handler";

export const installmentsRoute = new Hono<AppEnv>();

installmentsRoute.get("/", (c) => handleGetDaftar(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
installmentsRoute.post("/", (c) => handlePostPlan(c.req.raw, c.var.userId, { ...defaultDeps, getDb: () => c.var.db }));
installmentsRoute.patch("/:id", (c) =>
  handleUpdatePlan(c.req.raw, c.req.param("id"), c.var.userId, { ...defaultDeps, getDb: () => c.var.db }),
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

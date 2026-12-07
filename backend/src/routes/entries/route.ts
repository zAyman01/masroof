import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { defaultDeps as entriesDeps, handleEntries } from "./handler";
import { defaultDeps as entryDeps, handleDeleteEntry, handlePatchEntry, handleUndoEntries } from "./[id]/handler";

export const entriesRoute = new Hono<AppEnv>();
entriesRoute.post("/", (c) => handleEntries(c.req.raw, c.var.userId, { ...entriesDeps, getDb: () => c.var.db }));
entriesRoute.post("/undo-batch", (c) => handleUndoEntries(c.req.raw, c.var.userId, { ...entryDeps, getDb: () => c.var.db }));
entriesRoute.delete("/:id", (c) =>
  handleDeleteEntry(c.req.param("id"), c.var.userId, { ...entryDeps, getDb: () => c.var.db }),
);
entriesRoute.patch("/:id", (c) =>
  handlePatchEntry(c.req.raw, c.req.param("id"), c.var.userId, { ...entryDeps, getDb: () => c.var.db }),
);

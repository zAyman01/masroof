import { Hono, type Context } from "hono";
import { ZodError } from "zod";
import type { AppEnv } from "../../auth/middleware";
import { todayCairo } from "../../lib/today";
import { isChannelLedgerConflict } from "../../services/channel-ledger";
import {
  StatementError,
  deleteStatement,
  listStatements,
  payStatement,
  saveStatement,
  undoStatement,
} from "../../services/statements";
import { channelConflictResponse } from "../channel-conflict";

export const statementsRoute = new Hono<AppEnv>();

function profileId(c: Context<AppEnv>) {
  if (c.var.userId === null) throw new StatementError("no profile");
  return c.var.userId;
}

statementsRoute.onError((e, c) => {
  if (e instanceof StatementError) return c.json({ error: e.message }, e.status);
  if (e instanceof ZodError) return c.json({ error: "invalid statement data" }, 400);
  if (isChannelLedgerConflict(e)) return channelConflictResponse(e);
  throw e;
});

function statementId(c: Context<AppEnv>) {
  const raw = c.req.param("id") ?? "";
  if (!/^[1-9]\d{0,9}$/.test(raw) || Number(raw) > 2147483647) throw new StatementError("invalid statement id", 400);
  return Number(raw);
}

statementsRoute.get("/", async (c) => c.json(await listStatements(c.var.db, profileId(c), todayCairo())));

statementsRoute.post("/", async (c) => {
  await saveStatement(c.var.db, profileId(c), null, await c.req.json().catch(() => null));
  return c.json({ ok: true });
});

statementsRoute.put("/:id", async (c) => {
  await saveStatement(c.var.db, profileId(c), statementId(c), await c.req.json().catch(() => null));
  return c.json({ ok: true });
});

statementsRoute.delete("/:id", async (c) => {
  await deleteStatement(c.var.db, profileId(c), statementId(c));
  return c.json({ ok: true });
});

statementsRoute.post("/:id/pay", async (c) => {
  await payStatement(c.var.db, profileId(c), statementId(c), await c.req.json().catch(() => null), todayCairo());
  return c.json({ ok: true });
});

statementsRoute.post("/:id/undo", async (c) => {
  const body = await c.req.json<{ requestId?: unknown }>().catch(() => null);
  await undoStatement(c.var.db, profileId(c), statementId(c), todayCairo(), body?.requestId);
  return c.json({ ok: true });
});

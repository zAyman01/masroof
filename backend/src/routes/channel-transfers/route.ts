import { Hono } from "hono";
import type { AppEnv } from "../../auth/middleware";
import { handleCreateChannelTransfer, handleDeleteChannelTransfer, handleListChannelTransfers, handlePatchChannelTransfer } from "./handler";

export const channelTransfersRoute = new Hono<AppEnv>();
channelTransfersRoute.get("/", (c) => handleListChannelTransfers(c.var.userId, c.var.db, c.req.query("date")));
channelTransfersRoute.post("/", (c) => handleCreateChannelTransfer(c.req.raw, c.var.userId, c.var.db));
channelTransfersRoute.patch("/:id", (c) => handlePatchChannelTransfer(c.req.raw, c.req.param("id"), c.var.userId, c.var.db));
channelTransfersRoute.delete("/:id", (c) => handleDeleteChannelTransfer(c.req.param("id"), c.var.userId, c.var.db));

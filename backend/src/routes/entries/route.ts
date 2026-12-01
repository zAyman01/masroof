import { Hono } from "hono";
import { handleEntries } from "./handler";
import { handleDeleteEntry, handlePatchEntry } from "./[id]/handler";

export const entriesRoute = new Hono();
entriesRoute.post("/", (c) => handleEntries(c.req.raw));
entriesRoute.delete("/:id", (c) => handleDeleteEntry(c.req.param("id")));
entriesRoute.patch("/:id", (c) => handlePatchEntry(c.req.raw, c.req.param("id")));

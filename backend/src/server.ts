import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { closeDb, getDb } from "./db/client";

const port = Number(process.env.PORT ?? 3001);

async function main() {
  await getDb();
  const app = createApp();
  const server = serve({ fetch: app.fetch, port }, (info) => {
    console.log(`Masroof backend listening on http://localhost:${info.port}`);
  });

  const shutdown = async () => {
    server.close();
    await closeDb();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

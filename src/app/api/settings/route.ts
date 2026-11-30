import { handleGetSettings, handlePostSettings } from "./handler";

export const runtime = "nodejs";

export function GET(): Promise<Response> {
  return handleGetSettings();
}

export function POST(req: Request): Promise<Response> {
  return handlePostSettings(req);
}

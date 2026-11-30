import { handleParse } from "./handler";

export const runtime = "nodejs";

export function POST(req: Request): Promise<Response> {
  return handleParse(req);
}

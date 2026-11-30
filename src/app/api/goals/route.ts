import { handleGetGoals, handlePostGoals } from "./handler";

export const runtime = "nodejs";

export function GET(): Promise<Response> {
  return handleGetGoals();
}

export function POST(req: Request): Promise<Response> {
  return handlePostGoals(req);
}

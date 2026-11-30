import { handleDeleteEntry, handlePatchEntry } from "./handler";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(_req: Request, { params }: Ctx): Promise<Response> {
  const { id } = await params;
  return handleDeleteEntry(id);
}

export async function PATCH(req: Request, { params }: Ctx): Promise<Response> {
  const { id } = await params;
  return handlePatchEntry(req, id);
}

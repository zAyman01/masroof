import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "./api";
import { deleteServerThread, previewThreadDeletion } from "./server-threads";

vi.mock("./api", () => ({ apiFetch: vi.fn() }));

const preview = { conversationId: 7, memories: [{ id: "m1", text: "Prefers tea" }], token: "v2" };
const fetchMock = vi.mocked(apiFetch);

beforeEach(() => fetchMock.mockReset());

describe("thread deletion", () => {
  it("loads affected memories without deleting", async () => {
    fetchMock.mockResolvedValue(Response.json(preview));
    expect(await previewThreadDeletion(7)).toEqual(preview);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith("/api/agent/threads/7/deletion-preview");
  });

  it("submits the reviewed token and returns a changed preview for reconfirmation", async () => {
    fetchMock.mockResolvedValue(Response.json({ status: "changed", preview }, { status: 409 }));
    expect(await deleteServerThread(7, "v1")).toEqual({ status: "changed", preview });
    expect(fetchMock).toHaveBeenCalledWith("/api/agent/threads/7/delete", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "v1" }),
    });
  });

  it("propagates failures and reports successful deletion", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(previewThreadDeletion(7)).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(deleteServerThread(7, "v1")).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(Response.json({ status: "deleted" }));
    expect(await deleteServerThread(7, "v1")).toEqual({ status: "deleted" });
  });
});

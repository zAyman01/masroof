import type { ChannelLedgerConflict } from "@/services/channel-ledger";

export function channelConflictResponse(error: ChannelLedgerConflict): Response {
  return Response.json({ error: error.message, code: error.reason, ...error.details }, { status: 409 });
}

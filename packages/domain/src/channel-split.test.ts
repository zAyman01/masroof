import { describe, expect, it } from "vitest";
import { buildChannelSplitProposal } from "./channel-split";

describe("buildChannelSplitProposal", () => {
  it("calculates percentage shares in integer piasters with residual remaining in source", () => {
    expect(
      buildChannelSplitProposal({
        mode: "percentage",
        income: 1001,
        destinations: [
          { channelId: 1, shareBasisPoints: 3333 },
          { channelId: 2, shareBasisPoints: 3333 },
          { channelId: 3, shareBasisPoints: 3334 },
        ],
      }),
    ).toEqual({
      transfers: [
        { channelId: 1, amount: 333 },
        { channelId: 2, amount: 333 },
        { channelId: 3, amount: 333 },
      ],
      sourceRetained: 2,
      shortfall: 0,
    });
  });

  it("allows undistributed percentage shares", () => {
    expect(buildChannelSplitProposal({ mode: "percentage", income: 1000, destinations: [{ channelId: 1, shareBasisPoints: 2500 }] })).toEqual({
      transfers: [{ channelId: 1, amount: 250 }],
      sourceRetained: 750,
      shortfall: 0,
    });
  });

  it("prefills flat amounts without rescaling when income changes", () => {
    const destinations = [{ channelId: 1, flatAmount: 600 }, { channelId: 2, flatAmount: 500 }];

    expect(buildChannelSplitProposal({ mode: "flat_amount", income: 1200, destinations })).toMatchObject({ shortfall: 0, sourceRetained: 100 });
    expect(buildChannelSplitProposal({ mode: "flat_amount", income: 1000, destinations })).toMatchObject({ shortfall: 100, sourceRetained: 0 });
    expect(buildChannelSplitProposal({ mode: "flat_amount", income: 1500, destinations })).toMatchObject({ shortfall: 0, sourceRetained: 400 });
  });

  it("rejects invalid shares and over-allocation", () => {
    expect(() => buildChannelSplitProposal({ mode: "percentage", income: 100, destinations: [{ channelId: 1, shareBasisPoints: 10001 }] })).toThrow();
    expect(() =>
      buildChannelSplitProposal({
        mode: "percentage",
        income: 100,
        destinations: [{ channelId: 1, shareBasisPoints: 5001 }, { channelId: 2, shareBasisPoints: 5000 }],
      }),
    ).toThrow();
  });
});

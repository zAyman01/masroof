import { describe, expect, it } from "vitest";
import { buildChannelAllocation } from "./channel-split";

describe("buildChannelAllocation", () => {
  it("applies percentage shares and keeps the flooring remainder in the source", () => {
    expect(
      buildChannelAllocation({
        mode: "percentage",
        income: 1001,
        destinations: [
          { channelId: 1, shareBasisPoints: 3333 },
          { channelId: 2, shareBasisPoints: 3333 },
          { channelId: 3, shareBasisPoints: 3334 },
        ],
      }),
    ).toEqual({
      allocations: [
        { channelId: 1, requested: 333, applied: 333 },
        { channelId: 2, requested: 333, applied: 333 },
        { channelId: 3, requested: 333, applied: 333 },
      ],
      allocated: 999,
      sourceRetained: 2,
      shortfall: 0,
    });
  });

  it("applies flat amounts exactly when the income covers them", () => {
    expect(
      buildChannelAllocation({
        mode: "flat_amount",
        income: 18000,
        destinations: [{ channelId: 1, flatAmount: 5000 }, { channelId: 2, flatAmount: 4000 }],
      }),
    ).toEqual({
      allocations: [
        { channelId: 1, requested: 5000, applied: 5000 },
        { channelId: 2, requested: 4000, applied: 4000 },
      ],
      allocated: 9000,
      sourceRetained: 9000,
      shortfall: 0,
    });
  });

  it("applies flat amounts proportionally when the income is short", () => {
    expect(
      buildChannelAllocation({
        mode: "flat_amount",
        income: 4000,
        destinations: [{ channelId: 1, flatAmount: 5000 }, { channelId: 2, flatAmount: 4000 }],
      }),
    ).toEqual({
      allocations: [
        { channelId: 1, requested: 5000, applied: 2222 },
        { channelId: 2, requested: 4000, applied: 1777 },
      ],
      allocated: 3999,
      sourceRetained: 1,
      shortfall: 5001,
    });
  });

  it("keeps every configured destination at zero when there is no income", () => {
    expect(
      buildChannelAllocation({ mode: "flat_amount", income: 0, destinations: [{ channelId: 1, flatAmount: 5000 }, { channelId: 2, flatAmount: 4000 }] }),
    ).toMatchObject({ allocated: 0, sourceRetained: 0, shortfall: 9000 });
  });

  it("rejects over-allocating percentage shares", () => {
    expect(() =>
      buildChannelAllocation({
        mode: "percentage",
        income: 100,
        destinations: [{ channelId: 1, shareBasisPoints: 5001 }, { channelId: 2, shareBasisPoints: 5000 }],
      }),
    ).toThrow();
  });
});

/**
 * Every tunable threshold (SPEC §9 and friends). Money values are integer piasters.
 * Detectors and services read these; never hardcode a threshold elsewhere.
 */
export const CONFIG = {
  confidence: {
    /** Fewer completed cycles than this suppresses all findings. */
    minCycles: 3,
    /** At or above this many completed cycles, confidence is `high`; below it `medium`. */
    highCycles: 5,
  },
  fixedDrift: {
    /** Series must rise in each of this many latest cycles... */
    risingCycles: 3,
    /** ...by at least this fraction in total. */
    minTotalRise: 0.1,
  },
  priceIncrease: {
    /** Stable series: variation within this fraction. */
    stableMaxVariation: 0.05,
    /** Latest step must be at least this fraction. */
    minStep: 0.05,
  },
  paydayFrontLoading: {
    /** Early share must be >= multiplier x (earlyDays / cycle length)... */
    multiplier: 1.5,
    earlyDays: 7,
    /** ...and at least this share of variable spend. */
    minShare: 0.35,
  },
  commitmentRatio: {
    /** fixed / income above this fraction. */
    maxRatio: 0.5,
  },
  smallPurchaseCluster: {
    /** At least this many small purchases in a cycle... */
    minCount: 15,
    /** ...totalling at least this share of variable spend. */
    minShare: 0.1,
  },
  categoryTrend: {
    /** Category at least this far above its trailing median (fraction)... */
    minRise: 0.2,
    /** ...over this many trailing cycles... */
    trailingCycles: 3,
    /** ...and at least this many piasters above (200 EGP). */
    minRisePiasters: 20_000,
  },
  recurring: {
    minCharges: 3,
    minGapDays: 28,
    maxGapDays: 32,
    /** Earlier amounts must be within this fraction of their median. */
    amountTolerance: 0.1,
    /** Latest amount may differ from the median by up to this fraction (price change). */
    maxLatestStep: 0.5,
  },
  /** Parse confidence below this is flagged low. */
  lowConfidence: 0.7,
  /** Same amount and category within this many minutes flags a possible duplicate. */
  duplicateWindowMin: 10,
  /** Purchases strictly under this many piasters count as small (50 EGP). */
  smallPurchaseMax: 5_000,
  /** Completed cycles included in a ledger snapshot. */
  lookbackCycles: 6,
  ranking: {
    /** Score weight by confidence. */
    highWeight: 1,
    mediumWeight: 0.6,
    /** Score is multiplied by this once per "not helpful" vote on the finding type. */
    notHelpfulDecay: 0.5,
  },
  /** Cycles a dismissed finding stays hidden. */
  dismissCycles: 2,
  /** Cycles a snoozed finding stays hidden. */
  snoozeCycles: 1,
  capture: {
    /** Max audio upload to /api/parse (5 MB). */
    maxAudioBytes: 5 * 1024 * 1024,
    /** Max recording length the client allows. */
    maxAudioSeconds: 60,
    /** Max text input to /api/parse. */
    maxTextChars: 1000,
    /** Max receipt image upload to /api/evidence (10 MB). */
    maxImageBytes: 10 * 1024 * 1024,
    /** Max receipt photos attached to one message. */
    maxImagesPerMessage: 3,
    /**
     * Max bytes of receipt evidence one user may hold (250 MB).
     *
     * The request rate limit bounds how often a user can upload, not how much they can keep. At
     * three 10 MB photos per message and 150 uploads a day, a user could otherwise park a
     * gigabyte a day in a bucket the service pays for.
     */
    maxEvidenceBytesPerUser: 250 * 1024 * 1024,
  },
} as const;

type Widen<T> = { -readonly [K in keyof T]: T[K] extends number ? number : Widen<T[K]> };

/** Shape of CONFIG with numeric literals widened, so detectors and tests can pass custom thresholds. */
export type Config = Widen<typeof CONFIG>;

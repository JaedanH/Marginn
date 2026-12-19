import { describe, test } from "node:test";
import { deepEqual, equal, ok } from "node:assert/strict";
import {
  computePriceStats,
  medianOfSorted,
  percentile,
  trimmedMean,
} from "../supabase/functions/_shared/whitelistStats.ts";

describe("whitelist price stats", () => {
  test("median, p25, and p75 use linear interpolation", () => {
    const sorted = [10, 20, 30, 40];
    equal(medianOfSorted(sorted), 25);
    equal(percentile(sorted, 0.25), 17.5);
    equal(percentile(sorted, 0.75), 32.5);
  });

  test("computePriceStats drops invalid prices and reports count", () => {
    const stats = computePriceStats([0.2, 10, 20, 30, 40, 9000, Number.NaN]);
    ok(stats);
    equal(stats?.count, 4);
    equal(stats?.median, 25);
    equal(stats?.p25, 17.5);
    equal(stats?.p75, 32.5);
  });

  test("trimmed mean drops 10% from each tail on a larger sample", () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];
    // 10% of 10 = 1 from each end → 2..9, mean 5.5
    equal(trimmedMean(sorted), 5.5);
    const stats = computePriceStats(sorted);
    equal(stats?.trimmed, 5.5);
  });

  test("empty or all-invalid input returns null", () => {
    equal(computePriceStats([]), null);
    equal(computePriceStats([0.1, 8000]), null);
  });

  test("a single price is its own median and percentiles", () => {
    deepEqual(computePriceStats([42]), {
      count: 1,
      median: 42,
      p25: 42,
      p75: 42,
      trimmed: 42,
    });
  });
});

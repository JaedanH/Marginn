import { describe, test } from "node:test";
import { equal, throws } from "node:assert/strict";
import {
  balanceDueGbp,
  holdDepositGbp,
  markCollected,
  markWalkInSale,
  placeReservation,
  rulesConfigured,
  settleReservations,
  tillDecision,
  validateReserveRules,
  type ReservationRecord,
  type ReserveRules,
} from "../src/charity/reserveRules.ts";

const RULES: ReserveRules = {
  holdDepositPercent: 10,
  graceWindowHours: 24,
  maxConcurrentReserves: 1,
};

function place(partial: Partial<Parameters<typeof placeReservation>[0]> = {}) {
  return placeReservation({
    itemId: "item-1",
    shopId: "shop-1",
    railPriceGbp: 20,
    rules: RULES,
    existing: [],
    now: Date.parse("2026-12-15T12:00:00Z"),
    id: "res-1",
    collectionCode: "123456",
    ...partial,
  });
}

describe("shop reserve rules", () => {
  test("there is no preset, and 0 is a valid deposit and window", () => {
    equal(rulesConfigured({ holdDepositPercent: null, graceWindowHours: null, maxConcurrentReserves: null }), false);
    equal(validateReserveRules({ holdDepositPercent: 0, graceWindowHours: 0, maxConcurrentReserves: 0 }), null);
    equal(holdDepositGbp(20, 0), 0);
    equal(balanceDueGbp(20), 20);
  });

  test("the hold deposit is not taken off the balance", () => {
    const created = place().created;
    equal(created.depositGbp, 2);
    equal(created.balanceDueGbp, 20);
    equal(created.payment, "not_charged");
    equal(created.depositOutcome, "none");
    equal(created.status, "reserved_grace");
  });

  test("a second reserve is queued when the cap is full, then starts after expiry", () => {
    const first = place();
    const second = placeReservation({
      itemId: "item-2",
      shopId: "shop-1",
      railPriceGbp: 30,
      rules: RULES,
      existing: first.reservations,
      now: Date.parse("2026-12-15T12:00:00Z"),
      id: "res-2",
      collectionCode: "654321",
    });
    equal(second.created.status, "queued");
    const later = Date.parse("2026-12-16T12:00:00Z");
    const settled = settleReservations(second.reservations, () => RULES, later);
    const expired = settled.reservations.find((row) => row.id === "res-1");
    const promoted = settled.reservations.find((row) => row.id === "res-2");
    equal(expired?.status, "sold_online_deposit_retained");
    equal(expired?.depositOutcome, "retained_test");
    equal(expired?.payment, "not_charged");
    equal(promoted?.status, "reserved_grace");
  });

  test("expiry blocks the till, and a walk-in during the window refunds the deposit in test mode", () => {
    const held = place().reservations;
    const during = tillDecision(held, "item-1", Date.parse("2026-12-15T18:00:00Z"));
    equal(during.block, false);
    equal(during.walkIn, true);
    equal(during.title, "reserved — grace window");
    const sold = markWalkInSale(held, "item-1", Date.parse("2026-12-15T18:00:00Z"));
    equal(sold[0]?.status, "sold_in_store");
    equal(sold[0]?.depositOutcome, "refunded_test");
    equal(sold[0]?.payment, "not_charged");

    const after = settleReservations(held, () => RULES, Date.parse("2026-12-16T13:00:00Z")).reservations;
    const decision = tillDecision(after, "item-1", Date.parse("2026-12-16T13:00:00Z"));
    equal(decision.block, true);
    equal(decision.detail.includes("sold online — deposit retained"), true);
  });

  test("a grace window of 0 becomes sold online immediately and still does not charge a card", () => {
    const created = place({
      rules: { holdDepositPercent: 0, graceWindowHours: 0, maxConcurrentReserves: 4 },
    }).created;
    equal(created.depositGbp, 0);
    equal(created.status, "sold_online_deposit_retained");
    equal(created.depositOutcome, "none");
    equal(created.balanceDueGbp, 20);
    const decision = tillDecision([created], "item-1", Date.parse("2026-12-15T12:00:00Z"));
    equal(decision.block, true);
  });

  test("collection keeps the full rail price due", () => {
    const held = place().reservations;
    const collected = markCollected(held, "res-1", "123456");
    equal(collected[0]?.status, "collected");
    equal(collected[0]?.balanceDueGbp, 20);
    throws(() => markCollected(held, "res-1", "000000"), /does not match/);
  });

  test("unset rules refuse a reserve", () => {
    throws(
      () => place({ rules: { holdDepositPercent: null, graceWindowHours: 24, maxConcurrentReserves: 2 } }),
      /no preset/,
    );
  });
});

describe("reservation shape", () => {
  test("records stay not_charged", () => {
    const row: ReservationRecord = place().created;
    equal(row.payment, "not_charged");
  });
});

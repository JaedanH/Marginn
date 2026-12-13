import { describe, test } from "node:test";
import { deepEqual, equal } from "node:assert/strict";
import { gtinSearchForms, gtinsMatch, isPlaceholderGtin } from "../supabase/functions/_shared/gtinMatch.ts";

describe("strict barcode equivalence", () => {
  test("accepts the same code and a UPC-12 / EAN-13 leading zero", () => {
    equal(gtinsMatch("0075992731324", "0075992731324"), true);
    equal(gtinsMatch("0075992731324", "075992731324"), true);
    equal(gtinsMatch("075992731324", "0075992731324"), true);
    equal(gtinsMatch("0045496420055", "045496420055"), true);
    equal(gtinsMatch("045496420055", "0045496420055"), true);
    equal(gtinsMatch("0045496420055", "00045496420055"), true);
    equal(gtinsMatch(" 0045496-420055 ", "0045496420055"), true);
  });

  test("treats 1234567890128 and counting-run codes as placeholders, not product codes", () => {
    equal(isPlaceholderGtin("1234567890128"), true);
    equal(isPlaceholderGtin("01234567890128"), true);
    equal(isPlaceholderGtin("0000000000000"), true);
    equal(isPlaceholderGtin("0045496420055"), false);
    equal(isPlaceholderGtin("0075992731324"), false);
    equal(isPlaceholderGtin("5030917285257"), false);
    equal(isPlaceholderGtin("5099902987613"), false);
  });

  test("rejects a different code, including the dummy Wu-Tang false positive", () => {
    equal(gtinsMatch("1234567890128", "093624933129"), false);
    equal(gtinsMatch("1234567890128", "123456789012"), false);
    equal(gtinsMatch("1234567890128", "0075992731324"), false);
    equal(gtinsMatch("1234567890128", ""), false);
    equal(gtinsMatch("", "1234567890128"), false);
    equal(gtinsMatch("0045496420055", "5030917285257"), false);
  });

  test("searches the scanned code and its UPC/EAN twin only", () => {
    deepEqual(gtinSearchForms("0045496420055"), ["0045496420055", "045496420055"]);
    deepEqual(gtinSearchForms("075992731324"), ["0075992731324", "075992731324"]);
    deepEqual(gtinSearchForms("1234567890128"), ["1234567890128"]);
    deepEqual(gtinSearchForms("5030917285257"), ["5030917285257"]);
  });
});

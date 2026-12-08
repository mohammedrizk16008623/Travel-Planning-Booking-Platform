
import assert from "node:assert/strict";
import test from "node:test";

import {
  pageFromQuery,
} from "../src/features/platform/pagination.ts";

test("missing page defaults to page 1", () => {
  assert.equal(pageFromQuery(undefined), 1);
  assert.equal(pageFromQuery(""), 1);
});

test("valid positive page numbers are accepted", () => {
  assert.equal(pageFromQuery("1"), 1);
  assert.equal(pageFromQuery("2"), 2);
  assert.equal(pageFromQuery("10"), 10);
  assert.equal(pageFromQuery("100"), 100);
});

test("negative and zero pages are rejected", () => {
  assert.equal(pageFromQuery("0"), 1);
  assert.equal(pageFromQuery("-1"), 1);
  assert.equal(pageFromQuery("-10"), 1);
});

test("fractional pages are rejected", () => {
  assert.equal(pageFromQuery("1.5"), 1);
  assert.equal(pageFromQuery("2.25"), 1);
});

test("non-numeric pages are rejected", () => {
  assert.equal(pageFromQuery("abc"), 1);
  assert.equal(pageFromQuery("NaN"), 1);
  assert.equal(pageFromQuery("Infinity"), 1);
});

test("unsafe integers are rejected", () => {
  assert.equal(
    pageFromQuery("9007199254740992"),
    1,
  );
});

test("array parameters use the first value", () => {
  assert.equal(
    pageFromQuery(["3", "5"]),
    3,
  );
});

test("leading and trailing spaces are handled", () => {
  assert.equal(pageFromQuery(" 4 "), 4);
});

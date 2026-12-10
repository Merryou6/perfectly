import assert from "node:assert/strict";
import { test } from "node:test";
import { validateCustomFieldValue } from "./customization.service";

test("community date fields enforce real calendar dates and inclusive bounds", () => {
  const range = { earliest: "2024-02-29", latest: "2024-03-01" };
  assert.doesNotThrow(() => validateCustomFieldValue("DATE", range, "2024-02-29"));
  assert.doesNotThrow(() => validateCustomFieldValue("DATE", range, "2024-03-01"));
  for (const date of ["2024-02-28", "2024-02-30", "2024-03-02", "2024-03-00"]) assert.throws(
    () => validateCustomFieldValue("DATE", range, date), /超出定义的类型或范围/,
  );
  assert.throws(() => validateCustomFieldValue("DATE", { earliest: "2024-03-01", latest: "2024-02-29" }, "2024-03-01"), /日期字段范围/);
  assert.throws(() => validateCustomFieldValue("NUMBER", range, 12), /只适用于日期字段/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { isDisposableAcceptanceDatabase } from "./health.controller";

test("write-capable smoke tests require explicit acceptance mode and an isolated local database", () => {
  assert(isDisposableAcceptanceDatabase("test", "yes", "mysql://local@127.0.0.1:3307/perfectly_test_ci"));
  for (const [mode, flag, url] of [
    ["production", "yes", "mysql://local@127.0.0.1:3307/perfectly_test_ci"],
    ["test", "", "mysql://local@127.0.0.1:3307/perfectly_test_ci"],
    ["test", "yes", "mysql://local@127.0.0.1:3307/perfectly"],
    ["test", "yes", "mysql://local@db.example/perfectly_test_ci"],
    ["test", "yes", "mysql://local@127.0.0.1/perfectly_test_ci?socket=/tmp/other"],
    ["test", "yes", "not-a-url"],
  ]) assert(!isDisposableAcceptanceDatabase(mode, flag, url));
});

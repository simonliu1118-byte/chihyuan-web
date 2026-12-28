import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("進出編輯不會重抓清單", () => {
  for (const name of ["Customer", "Item", "SalesOrder", "Defect", "WorkLog"]) {
    const source = readFileSync(`src/runtime/modules/${name}OperationalPage.tsx`, "utf8");
    const from = source.indexOf("const listQuery = {"), deps = source.slice(from).match(/\n  \}, \[([^\]]*)\]\);/)[1];
    assert.match(deps, /refreshEpoch/, name);
    assert.doesNotMatch(deps, /editing|creating/, name);
    assert.match(source.slice(from), /if \(!formOpen\.current\)/, name);
  }
});

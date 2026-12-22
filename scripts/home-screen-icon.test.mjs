import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync,existsSync} from "node:fs";

// V0.34.12 加到主畫面（使用者 2026-12-22）：藍底 CY 圖示，名稱「志遠管理」。
test("home-screen icons and manifest are wired", () => {
  const html = readFileSync("index.html", "utf8");
  assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" \/>/);
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);
  assert.match(html, /<meta name="apple-mobile-web-app-title" content="志遠管理" \/>/);
  const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
  assert.equal(manifest.name, "志遠管理");
  assert.equal(manifest.short_name, "志遠管理");
  for (const icon of manifest.icons) assert.ok(existsSync("public" + icon.src), icon.src);
  for (const file of ["apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) {
    const png = readFileSync("public/" + file);
    assert.equal(png.subarray(1, 4).toString("ascii"), "PNG", file);
  }
});

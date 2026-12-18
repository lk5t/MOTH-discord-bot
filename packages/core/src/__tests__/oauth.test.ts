import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { dashboardFields, dashboardOrigin, discordCallback } from "../env.js";

const schema = z.object(dashboardFields).transform(dashboardOrigin);
test("OAuth uses the published HTTP port even for stale URLs", () => {
  for (const [url, port, expected] of [
    [undefined, undefined, "http://localhost:29468"],
    ["http://example.org:3000/", undefined, "http://example.org:29468"],
    ["http://example.org", "29469", "http://example.org:29469"],
    ["http://[::1]:3000", "29468", "http://[::1]:29468"],
    ["https://example.org/", "29468", "https://example.org"],
    ["https://example.org:8443", "29468", "https://example.org:8443"],
  ]) {
    const value = schema.parse({ DASHBOARD_URL:url, DASHBOARD_PORT:port });
    assert.equal(value.DASHBOARD_URL,expected);
    assert.equal(discordCallback(value.DASHBOARD_URL), expected + "/api/auth/callback");
  }
});

test("invalid ports and dashboard paths cannot become OAuth links", () => {
  for (const port of ["bad", 0, 65536, -1, 1.5]) assert.equal(schema.safeParse({DASHBOARD_PORT:port}).success,false);
  for (const url of ["bad","ftp://example.org","https://example.org/api/auth/callback","https://example.org/?bad=1"])
    assert.equal(schema.safeParse({DASHBOARD_URL:url}).success,false);
});

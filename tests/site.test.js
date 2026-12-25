import test from "node:test";
import assert from "node:assert/strict";
import { apiBaseUrl, loginHomeUrl, loginUrl, wwwUrl } from "../src/config/site.js";

test("public site defaults and the API example base use the current domain", () => {
  assert.equal(loginUrl, "https://login.verdantflare.ai/sign-in");
  assert.equal(loginHomeUrl, "https://login.verdantflare.ai/");
  assert.equal(wwwUrl, "https://www.verdantflare.ai");
  assert.equal(apiBaseUrl, "https://api.verdantflare.ai/v1");
});

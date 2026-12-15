import assert from "node:assert/strict";
import test from "node:test";
import { safeReturnTo, roleHome, loginUrl } from "../src/features/platform/navigation.ts";
import { emailError, passwordError, phoneError, tokenError } from "../src/features/auth/validation.ts";

test("return destinations preserve local action parameters and reject redirects or API mutations", () => {
  assert.equal(safeReturnTo("/blog/new?draft=42#editor"), "/blog/new?draft=42#editor");
  for (const unsafe of ["https://evil.test", "//evil.test", "/\\evil.test", "/%5cevil.test", "/%2fevil.test", "/%0a/evil.test", "/api/auth/logout", "/foo/../api/auth/logout", "/login?next=/login", "/session/refresh", "javascript:alert(1)", "/%", undefined, ["/account"]]) {
    assert.equal(safeReturnTo(unsafe), "/account", String(unsafe));
  }
  assert.equal(loginUrl("/blog/new?draft=42"), "/login?next=%2Fblog%2Fnew%3Fdraft%3D42");
});

test("roles land on an existing authorized workspace", () => {
  assert.equal(roleHome("admin"), "/admin");
  assert.equal(roleHome("user"), "/account");
  assert.equal(roleHome("hotel_moderator"), "/account/hotel");
  assert.equal(roleHome("airline_moderator"), "/account/airline");
});

test("account input constraints match the API password and email-code rules", () => {
  for (const weak of ["", "12345678", "abcdefgh", "abc123"]) assert(passwordError(weak));
  assert.equal(passwordError("Example123"), undefined);
  assert.equal(emailError("sam@example.test"), undefined);
  assert(emailError("sam@"));
  assert.equal(tokenError("a".repeat(64)), undefined);
  assert(tokenError("a".repeat(63)));
  assert(tokenError("x".repeat(64)));
  for (const phone of ["", "+20 100 123 4567", "01001234567", "(02) 2736-5000"]) assert.equal(phoneError(phone), undefined, phone);
  for (const phone of ["abc", "123", "+20 100 abc 4567", "1".repeat(16), "20+1001234567"]) assert(phoneError(phone), phone);
});

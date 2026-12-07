import { describe, expect, it } from "vitest";
import { safeRedirect } from "@/lib/auth/redirect";

/**
 * The guard on `?redirect_url=`.
 *
 * Clerk sends people wherever this says once they have signed in, which
 * makes an unchecked value an open redirect on the one page where somebody
 * has just typed a password. The cases below are the ones an attacker
 * actually tries, not a survey of URL syntax.
 */
describe("safeRedirect", () => {
  it("keeps a same-site path", () => {
    expect(safeRedirect("/join/abc")).toBe("/join/abc");
    expect(safeRedirect("/companies?tab=all")).toBe("/companies?tab=all");
  });

  it("rejects an absolute URL", () => {
    expect(safeRedirect("https://evil.test/login")).toBeUndefined();
    expect(safeRedirect("http://evil.test")).toBeUndefined();
  });

  it("rejects a protocol-relative URL", () => {
    // `//evil.test` is a URL, not a path, and a naive startsWith("/") check
    // waves it straight through.
    expect(safeRedirect("//evil.test")).toBeUndefined();
  });

  it("rejects a backslash-prefixed path", () => {
    // Some browsers and parsers treat \ as / here, so /\evil.test can
    // resolve as //evil.test.
    expect(safeRedirect("/\\evil.test")).toBeUndefined();
  });

  it("rejects anything that is not a non-empty string", () => {
    expect(safeRedirect(undefined)).toBeUndefined();
    expect(safeRedirect("")).toBeUndefined();
    expect(safeRedirect(["/a", "/b"])).toBeUndefined();
    expect(safeRedirect(42)).toBeUndefined();
  });

  it("rejects an absurdly long value", () => {
    expect(safeRedirect("/" + "a".repeat(600))).toBeUndefined();
  });
});

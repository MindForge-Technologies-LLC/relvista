import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), currentUser: vi.fn(), resolve: vi.fn(), memberships: vi.fn(),
  get: vi.fn(), set: vi.fn(),
}));
vi.mock("react", () => ({ cache: (fn: unknown) => fn }));
vi.mock("@clerk/nextjs/server", () => ({ auth: mocks.auth, currentUser: mocks.currentUser }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.get, set: mocks.set }) }));
vi.mock("@/lib/db/client", () => ({ unscoped: {
  resolveClerkUser: mocks.resolve, userOrganisations: mocks.memberships,
} }));

import { readContext } from "@/lib/auth/context";
import { switchWorkspaceAction } from "@/app/actions/workspace";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ userId: "user_1" });
  mocks.currentUser.mockResolvedValue({ firstName: "Rep", lastName: "One",
    primaryEmailAddress: { emailAddress: "rep@example.test", verification: { status: "verified" } } });
  mocks.resolve.mockResolvedValue([{ user_id: "1", email: "rep@example.test", name: "Rep One", avatar_url: null }]);
  mocks.memberships.mockResolvedValue([
    { org_id: "1", slug: "alpha", name: "Alpha", role: "owner" },
    { org_id: "2", slug: "bravo", name: "Bravo", role: "viewer" },
  ]);
});

describe("workspace preference", () => {
  it("uses the selected workspace and its role, not the first membership", async () => {
    mocks.get.mockReturnValue({ value: "bravo" });
    expect((await readContext())?.org).toMatchObject({ id: 2, role: "viewer" });
  });
  it("never grants access through a forged or revoked preference", async () => {
    mocks.get.mockReturnValue({ value: "stranger" });
    expect((await readContext())?.org.id).toBe(1);
    expect(await readContext("stranger")).toBeNull();
  });
  it("checks live membership before saving a switch", async () => {
    expect(await switchWorkspaceAction("stranger")).toMatchObject({ ok: false });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(await switchWorkspaceAction("bravo")).toEqual({ ok: true });
    expect(mocks.set).toHaveBeenCalledWith("crm_workspace", "bravo", expect.objectContaining({ httpOnly: true, sameSite: "lax" }));
  });
  it("refuses an unauthenticated switch", async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    expect(await switchWorkspaceAction("alpha")).toMatchObject({ ok: false });
    expect(mocks.set).not.toHaveBeenCalled();
  });
});

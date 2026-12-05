import { beforeEach, describe, expect, it, vi } from "vitest";
import { canControlCelebration, requireController } from "../lib/control.server";

const PRIMARY_ADMIN_EMAIL = "zacpaul437@gmail.com";

const state = vi.hoisted(() => ({
  authorization: undefined as string | undefined,
  user: null as null | { id: string; email: string },
  allowedEmails: [] as string[],
  roleUpsert: vi.fn(),
  deviceMaybeSingle: vi.fn(),
  deviceUpdate: vi.fn(),
}));

vi.mock("@tanstack/react-start/server", () => ({
  getRequestHeader: () => state.authorization,
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    auth: { getUser: vi.fn(async () => ({ data: { user: state.user } })) },
    from: vi.fn((table: string) => {
      if (table === "user_roles") return { upsert: state.roleUpsert };
      if (table === "devices") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: state.deviceMaybeSingle }) }),
          update: () => ({ eq: state.deviceUpdate }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.authorization = "Bearer verified-token";
  state.user = { id: "admin-id", email: PRIMARY_ADMIN_EMAIL };
  state.roleUpsert.mockResolvedValue({ error: null });
  state.deviceMaybeSingle.mockResolvedValue({ data: null });
  state.deviceUpdate.mockResolvedValue({ error: null });
});

describe("Parish administrator access", () => {
  it("lets zacpaul437@gmail.com transcribe despite a stale device token", async () => {
    const controller = await requireController("old-revoked-device", "control");

    expect(controller).toEqual({ kind: "admin", id: "admin-id", label: PRIMARY_ADMIN_EMAIL });
    expect(state.deviceMaybeSingle).not.toHaveBeenCalled();
    expect(state.roleUpsert).toHaveBeenCalledWith(
      { user_id: "admin-id", role: "admin" },
      { onConflict: "user_id,role" },
    );
  });

  it("lets med3156987655@gmail.com transcribe without a device code", async () => {
    state.user = { id: "second-admin-id", email: "med3156987655@gmail.com" };

    const controller = await requireController(null, "control");

    expect(controller).toEqual({ kind: "admin", id: "second-admin-id", label: "med3156987655@gmail.com" });
    expect(state.roleUpsert).toHaveBeenCalledWith(
      { user_id: "second-admin-id", role: "admin" },
      { onConflict: "user_id,role" },
    );
  });

  it("does not grant admin control to another verified email", async () => {
    state.user = { id: "other-id", email: "autre@example.com" };

    await expect(requireController(null, "control")).rejects.toThrow("Connectez-vous avec");
    expect(state.roleUpsert).not.toHaveBeenCalled();
  });

  it("still allows a paired device when no admin is signed in", async () => {
    state.authorization = undefined;
    state.user = null;
    state.deviceMaybeSingle.mockResolvedValue({
      data: { id: "device-id", name: "Tablette autel", revoked_at: null, can_transcribe: true, can_control: true },
    });

    const controller = await requireController("valid-device-token", "control");

    expect(controller).toEqual({ kind: "device", id: "device-id", label: "Tablette autel" });
  });

  it("lets the admin resume a session started by another device", () => {
    const celebration = { controller_device_id: "other-device", controller_user_id: null };

    expect(canControlCelebration({ kind: "admin", id: "admin-id", label: PRIMARY_ADMIN_EMAIL }, celebration)).toBe(true);
    expect(canControlCelebration({ kind: "device", id: "my-device", label: "Tablette" }, celebration)).toBe(false);
  });
});

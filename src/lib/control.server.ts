// Server-only authorization for controlling transcription sessions.
import { getRequestHeader } from "@tanstack/react-start/server";
import { PRIMARY_ADMIN_EMAIL } from "./types";

export async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export type Controller = { kind: "device" | "admin"; id: string; label: string };

export function canControlCelebration(c: Controller, cel: { controller_device_id: string | null; controller_user_id: string | null }) {
  if (c.kind === "admin") return true;
  return cel.controller_device_id === c.id;
}

/** The sole admin, verified from its bearer token. A missing role row is repaired without blocking transcription. */
export async function getAdminUser(accessToken?: string | null) {
  const auth = getRequestHeader("authorization");
  const jwt = accessToken || (auth?.startsWith("Bearer ") ? auth.slice(7) : null);
  if (!jwt) return null;
  const db = await admin();
  const { data } = await db.auth.getUser(jwt);
  const user = data.user;
  if (!user || user.email?.trim().toLowerCase() !== PRIMARY_ADMIN_EMAIL) return null;
  const { error } = await db.from("user_roles").upsert(
    { user_id: user.id, role: "admin" },
    { onConflict: "user_id,role" },
  );
  if (error) console.error("Impossible de réparer le rôle administrateur", error);
  return user;
}

export async function requireAdmin() {
  const u = await getAdminUser();
  if (!u) throw new Error("Accès réservé aux administrateurs");
  return u;
}

/** The verified admin never needs a pairing code; other controllers use a paired device. */
export async function requireController(deviceToken?: string | null, need: "transcribe" | "control" = "transcribe", accessToken?: string | null): Promise<Controller> {
  const u = await getAdminUser(accessToken);
  if (u) return { kind: "admin", id: u.id, label: u.email ?? PRIMARY_ADMIN_EMAIL };

  if (deviceToken) {
    const db = await admin();
    const hash = await sha256(deviceToken);
    const { data: dev } = await db.from("devices").select("*").eq("token_hash", hash).maybeSingle();
    if (!dev || dev.revoked_at) throw new Error(`Session administrateur introuvable : connectez-vous avec ${PRIMARY_ADMIN_EMAIL}.`);
    if (need === "transcribe" && !dev.can_transcribe) throw new Error("Cet appareil n'a pas le droit de transcrire");
    if (need === "control" && !dev.can_control) throw new Error("Cet appareil n'a pas le droit de contrôler la session");
    await db.from("devices").update({ last_seen_at: new Date().toISOString() }).eq("id", dev.id);
    return { kind: "device", id: dev.id, label: dev.name };
  }
  throw new Error(`Connectez-vous avec ${PRIMARY_ADMIN_EMAIL} pour lancer la transcription.`);
}

export async function audit(actor: string, action: string, details?: Record<string, unknown>) {
  const db = await admin();
  await db.from("audit_log").insert({ actor, action, details: (details ?? null) as never });
}

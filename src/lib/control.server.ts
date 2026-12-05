// Server-only authorization for controlling transcription sessions.
import { getRequestHeader } from "@tanstack/react-start/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bearer(accessToken?: string | null) {
  if (accessToken) return accessToken;
  const auth = getRequestHeader("authorization");
  return auth?.startsWith("Bearer ") ? auth.slice(7) : null;
}

/** True where the private server key exists (Lovable hosting); Netlify runs without it. */
export function hasServiceKey() {
  return !!process.env["SUPABASE_SERVICE_ROLE_KEY"];
}

/**
 * Database client for server functions. With the private key: full access.
 * Without it (e.g. Netlify): acts as the signed-in admin through the public key, so access rules apply.
 */
export async function admin(accessToken?: string | null): Promise<SupabaseClient<Database>> {
  if (hasServiceKey()) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return supabaseAdmin;
  }
  const url = process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Configuration de la base de données manquante sur le serveur");
  const jwt = bearer(accessToken);
  return createClient<Database>(url, key, {
    global: { headers: jwt ? { Authorization: `Bearer ${jwt}` } : {} },
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
  });
}

export type Controller = { kind: "device" | "admin"; id: string; label: string };

export function canControlCelebration(c: Controller, cel: { controller_device_id: string | null; controller_user_id: string | null }) {
  if (c.kind === "admin") return true;
  return cel.controller_device_id === c.id;
}

/** An allowed admin, verified from its bearer token and the database allowlist. */
export async function getAdminUser(accessToken?: string | null) {
  const jwt = bearer(accessToken);
  if (!jwt) return null;
  const db = await admin(jwt);
  const { data } = await db.auth.getUser(jwt);
  const user = data.user;
  if (!user?.email) return null;
  const { data: allowed, error: allowError } = await db.rpc("is_allowed_admin_email", { _email: user.email });
  if (allowError || !allowed) {
    if (allowError) console.error("Impossible de vérifier l'adresse administrateur", allowError);
    return null;
  }
  if (!hasServiceKey()) {
    const { data: claimed, error: claimError } = await db.rpc("claim_admin_role");
    if (claimError || !claimed) {
      if (claimError) console.error("Impossible de confirmer le rôle administrateur", claimError);
      return null;
    }
    return user;
  }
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

  if (deviceToken && hasServiceKey()) {
    const db = await admin();
    const hash = await sha256(deviceToken);
    const { data: dev } = await db.from("devices").select("*").eq("token_hash", hash).maybeSingle();
    if (!dev || dev.revoked_at) throw new Error("Session administrateur introuvable : connectez-vous avec un compte administrateur autorisé.");
    if (need === "transcribe" && !dev.can_transcribe) throw new Error("Cet appareil n'a pas le droit de transcrire");
    if (need === "control" && !dev.can_control) throw new Error("Cet appareil n'a pas le droit de contrôler la session");
    await db.from("devices").update({ last_seen_at: new Date().toISOString() }).eq("id", dev.id);
    return { kind: "device", id: dev.id, label: dev.name };
  }
  throw new Error("Connectez-vous avec un compte administrateur autorisé pour lancer la transcription.");
}

export async function audit(actor: string, action: string, details?: Record<string, unknown>, accessToken?: string | null) {
  const db = await admin(accessToken);
  const { error } = await db.from("audit_log").insert({ actor, action, details: (details ?? null) as never });
  if (error) console.error("Journal d'activité non écrit", error.message);
}

import { supabase } from "@/integrations/supabase/client";

/** Returns the signed-in access token, waiting briefly for a session that is still loading. */
export async function getAccessToken(waitMs = 4000): Promise<string | null> {
  const first = await supabase.auth.getSession();
  if (first.data.session?.access_token) return first.data.session.access_token;

  const fromEvent = await new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => { sub.subscription.unsubscribe(); resolve(null); }, waitMs);
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (!session?.access_token) return;
      clearTimeout(timer); sub.subscription.unsubscribe(); resolve(session.access_token);
    });
  });
  if (fromEvent) return fromEvent;

  const refreshed = await supabase.auth.refreshSession().catch(() => null);
  return refreshed?.data.session?.access_token ?? null;
}

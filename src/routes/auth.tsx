import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Connexion administrateur — Paroisse d'Oran" },
      { name: "description", content: "Espace réservé à l'équipe paroissiale." },
      { property: "og:title", content: "Connexion — Paroisse d'Oran" },
      { property: "og:description", content: "Espace réservé à l'équipe paroissiale." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "up") {
        const { data: allowed, error: checkError } = await supabase.rpc("is_allowed_admin_email", { _email: email });
        if (checkError) throw new Error("Impossible de vérifier cette adresse. Réessayez.");
        if (!allowed) {
          toast.error("La création de compte est réservée aux adresses administrateur autorisées. Les fidèles n'ont pas besoin de compte.");
          return;
        }
      }
      const { data, error } = mode === "in"
        ? await supabase.auth.signInWithPassword({ email, password: pw })
        : await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: `${window.location.origin}/admin` } });
      if (error) { toast.error(error.message); return; }
      qc.removeQueries({ queryKey: ["me"] });
      if (mode === "up" && !data.session) { toast.success("Vérifiez votre e-mail pour confirmer le compte."); return; }
      nav({ to: "/admin" });
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-sm space-y-6 py-10">
      <h1 className="font-display text-4xl">{mode === "in" ? "Connexion" : "Créer un compte"}</h1>
      <p className="text-sm text-muted-foreground">Espace réservé aux administrateurs. Les fidèles suivent le direct et les archives sans compte.</p>
      <form onSubmit={submit} className="space-y-3">
        <Input type="email" required placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input type="password" required minLength={8} placeholder="Mot de passe" value={pw} onChange={(e) => setPw(e.target.value)} />
        <Button className="w-full" disabled={busy}>{mode === "in" ? "Se connecter" : "S'inscrire"}</Button>
      </form>
      <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="text-sm text-muted-foreground underline underline-offset-4">
        {mode === "in" ? "Pas de compte ? S'inscrire" : "Déjà un compte ? Se connecter"}
      </button>
    </div>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AudioLines, FileAudio, Mic, MonitorUp, Pause, Play, Square, Loader2 } from "lucide-react";
import { whoAmIController, startCelebration, setCelebrationStatus, transcribeChunk, endCelebration } from "@/lib/parish.functions";
import { activeCelebrationQuery } from "@/lib/queries";
import { DEVICE_TOKEN_KEY } from "@/lib/types";
import { supabase } from "@/integrations/supabase/client";
import { captureAudio, canShareTabAudio, canCaptureFile, type AudioSource, type Capture } from "@/lib/audio";
import { getAccessToken } from "@/lib/session";
import { TranscriptLive } from "@/components/TranscriptLive";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";

export const Route = createFileRoute("/enregistrer")({
  head: () => ({
    meta: [
      { title: "Enregistrement — Paroisse d'Oran" },
      { name: "description", content: "Transcription réservée à l’administrateur et aux appareils autorisés." },
      { property: "og:title", content: "Enregistrement — Paroisse d'Oran" },
      { property: "og:description", content: "Écran de transcription réservé." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Recorder,
});

const CHUNK_MS = 10000;

function blobToB64(b: Blob) {
  return new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] ?? "");
    r.onerror = rej;
    r.readAsDataURL(b);
  });
}

const accessToken = () => getAccessToken(1500);

function Recorder() {
  const who = useServerFn(whoAmIController);
  const start = useServerFn(startCelebration);
  const setStatus = useServerFn(setCelebrationStatus);
  const chunk = useServerFn(transcribeChunk);
  const end = useServerFn(endCelebration);
  const { data: active, refetch } = useQuery(activeCelebrationQuery);

  const [token, setToken] = useState<string | null>(null);
  const [ctrl, setCtrl] = useState<{ ok: boolean; label?: string; error?: string } | null>(null);
  const [title, setTitle] = useState("");
  const [type, setType] = useState("Messe du vendredi");
  const [lang, setLang] = useState<"fr" | "ar">("fr");
  const [source, setSource] = useState<AudioSource>("display");
  const [tabAudio, setTabAudio] = useState(true);
  const [fileAudio, setFileAudio] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [liveSource, setLiveSource] = useState<AudioSource>("display");
  const [checkKey, setCheckKey] = useState(0);
  const [consent, setConsent] = useState(false);
  const [launchCode, setLaunchCode] = useState("");
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const loopRef = useRef(false);
  const stopSourceRef = useRef<(() => void) | null>(null);
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    const ok = canShareTabAudio();
    setTabAudio(ok);
    setFileAudio(canCaptureFile());
    if (!ok) setSource("microphone");
  }, []);

  useEffect(() => {
    let cancelled = false;
    setCtrl(null);
    (async () => {
      // Wait for a session that is still loading so the admin is never wrongly refused.
      const at = await getAccessToken();
      // A signed-in admin never uses a (possibly stale) device code.
      const tk = at ? null : localStorage.getItem(DEVICE_TOKEN_KEY);
      const r = await who({ data: { deviceToken: tk, accessToken: at } });
      if (cancelled) return;
      if (!r.ok && tk) localStorage.removeItem(DEVICE_TOKEN_KEY);
      setToken(r.ok ? tk : null);
      setCtrl(r);
    })().catch((e) => !cancelled && setCtrl({ ok: false, error: (e as Error).message ?? String(e) }));
    return () => { cancelled = true; };
  }, [who, checkKey]);

  // Re-check as soon as a sign-in completes in this tab.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") setCheckKey((k) => k + 1);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => () => stopAudio(), []);

  function stopAudio() {
    loopRef.current = false;
    recRef.current?.state === "recording" && recRef.current.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    stopSourceRef.current?.();
    stopSourceRef.current = null;
    streamRef.current = null;
    setRecording(false);
  }

  // Each chunk is a self-contained recording so the server can decode it alone.
  function recordOne() {
    const stream = streamRef.current;
    if (!stream || !loopRef.current) return;
    const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
    const rec = new MediaRecorder(new MediaStream(stream.getAudioTracks()), { mimeType: mime });
    recRef.current = rec;
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = async () => {
      if (loopRef.current) recordOne();
      const blob = new Blob(parts, { type: mime });
      if (blob.size < 2000 || !idRef.current) return;
      setPending((n) => n + 1);
      try {
        await chunk({ data: { deviceToken: token, accessToken: await accessToken(), id: idRef.current, audio: await blobToB64(blob), mime } });
      } catch (e) { toast.error((e as Error).message); }
      finally { setPending((n) => n - 1); }
    };
    rec.start();
    setTimeout(() => rec.state === "recording" && rec.stop(), CHUNK_MS);
  }

  // Sound is captured first, inside the click, so the browser does not refuse for lack of a gesture.
  function acquire() { return captureAudio(source, file); }

  function startAudio(id: string, cap: Capture) {
    idRef.current = id;
    streamRef.current = cap.stream;
    stopSourceRef.current = cap.stop ?? null;
    setLiveSource(cap.used);
    if (cap.note) toast.message(cap.note);
    const ended = cap.used === "display" ? cap.stream.getVideoTracks() : cap.used === "file" ? cap.stream.getAudioTracks() : [];
    ended.forEach((track) => track.addEventListener("ended", () => {
      stopAudio();
      toast.message(cap.used === "file" ? "Fichier terminé. Cliquez sur Terminer pour générer le résumé." : "Partage arrêté. Cliquez sur Reprendre pour choisir de nouveau le son.");
    }, { once: true }));
    loopRef.current = true;
    setRecording(true);
    recordOne();
  }

  async function onStart() {
    if (launchCode.trim() !== "2033") { toast.error("Code de lancement incorrect"); return; }
    setBusy(true);
    let cap: Capture | null = null;
    try {
      cap = await acquire();
      const r = await start({ data: { deviceToken: token, accessToken: await accessToken(), title, type, lang, consent, launchCode } });
      startAudio(r.id, cap);
      cap = null;
      refetch();
    } catch (e) {
      cap?.stream.getTracks().forEach((t) => t.stop());
      cap?.stop?.();
      toast.error((e as Error).message);
    }
    setBusy(false);
  }

  async function onPause() {
    if (!active) return;
    stopAudio();
    await setStatus({ data: { deviceToken: token, accessToken: await accessToken(), id: active.id, status: "paused" } }).catch((e) => toast.error(e.message));
    refetch();
  }

  async function onResume() {
    if (!active) return;
    try {
      const cap = await acquire();
      await setStatus({ data: { deviceToken: token, accessToken: await accessToken(), id: active.id, status: "live" } });
      startAudio(active.id, cap);
      refetch();
    } catch (e) { toast.error((e as Error).message); }
  }

  async function onEnd() {
    if (!active || !confirm("Terminer la célébration et générer le résumé ?")) return;
    stopAudio();
    setBusy(true);
    try { await end({ data: { deviceToken: token, accessToken: await accessToken(), id: active.id } }); toast.success("Célébration terminée"); }
    catch (e) { toast.error((e as Error).message); }
    setBusy(false);
    refetch();
  }

  if (!ctrl) return <Loader2 className="mx-auto mt-20 h-6 w-6 animate-spin" />;
  if (!ctrl.ok) return (
    <div className="mx-auto max-w-sm space-y-4 py-16 text-center">
      <p className="font-display text-3xl">Connexion requise</p>
      <p className="text-muted-foreground">{ctrl.error}</p>
      <div className="flex justify-center gap-3">
        <Button onClick={() => setCheckKey((k) => k + 1)}>Réessayer</Button>
        <Button asChild variant="outline"><Link to="/auth">Se connecter</Link></Button>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-4xl">Enregistrement</h1>
        <span className="text-sm text-muted-foreground">{ctrl.label}</span>
      </header>

      {!active ? (
        <div className="space-y-4 rounded-2xl border border-border bg-card p-6">
          <Input placeholder="Titre (ex. Messe du vendredi)" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Input placeholder="Type de célébration" value={type} onChange={(e) => setType(e.target.value)} />
          <div className="space-y-2 rounded-xl border border-border bg-background/60 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold"><AudioLines className="h-4 w-4 text-gold" />Source du son</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {tabAudio && <Button type="button" variant={source === "display" ? "default" : "outline"} onClick={() => setSource("display")}>
                <MonitorUp className="me-2 h-4 w-4" />Onglet ou écran
              </Button>}
              <Button type="button" variant={source === "microphone" ? "default" : "outline"} onClick={() => setSource("microphone")}>
                <Mic className="me-2 h-4 w-4" />Microphone
              </Button>
              {fileAudio && <Button type="button" variant={source === "file" ? "default" : "outline"} onClick={() => setSource("file")}>
                <FileAudio className="me-2 h-4 w-4" />Fichier audio/vidéo
              </Button>}
            </div>
            {source === "file" && <Input type="file" accept="audio/*,video/*" aria-label="Fichier audio ou vidéo" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
            {!tabAudio && source === "microphone" && <p className="text-sm font-medium text-muted-foreground">Les téléphones ne laissent aucun site capter leur son interne : le micro écoute le haut-parleur ou le prêtre. Pour un enregistrement déjà fait, choisissez « Fichier audio/vidéo ».</p>}
            {source === "file" && <p className="text-sm font-medium text-muted-foreground">Le fichier est lu et transcrit en direct, sans micro.</p>}
            {tabAudio && source === "display" && <p className="text-sm font-medium text-muted-foreground">Aucun micro nécessaire : choisissez l’onglet qui joue l’homélie et cochez « Partager l’audio de l’onglet ».</p>}
          </div>
          <div className="flex gap-2">
            {(["fr", "ar"] as const).map((l) => (
              <Button key={l} type="button" variant={lang === l ? "default" : "outline"} onClick={() => setLang(l)}>{l === "fr" ? "Français" : "العربية"}</Button>
            ))}
          </div>
          <label className="flex items-start gap-3 text-sm">
            <Checkbox checked={consent} onCheckedChange={(v) => setConsent(!!v)} className="mt-0.5" />
            Le célébrant consent à la transcription de l'homélie. L'audio n'est pas conservé.
          </label>
          <label className="block text-sm font-medium">Code de lancement
            <input type="password" inputMode="numeric" autoComplete="off" value={launchCode} onChange={(e) => setLaunchCode(e.target.value)} placeholder="••••" className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-base" />
          </label>
          <Button size="lg" className="w-full" disabled={!consent || busy || (source === "file" && !file)} onClick={onStart}><AudioLines className="me-2 h-4 w-4" />Démarrer la transcription</Button>
        </div>
      ) : (
        <div className="space-y-4 rounded-2xl border border-border bg-card p-6">
          <p className="font-display text-2xl">{active.title}</p>
          <p className="flex items-center gap-2 text-sm">
            <span className={`h-2.5 w-2.5 rounded-full ${recording ? "animate-pulse bg-live" : "bg-muted-foreground"}`} />
            {recording ? (liveSource === "display" ? "Son partagé actif" : liveSource === "file" ? "Lecture du fichier en cours" : "Micro actif") : active.status === "paused" ? "En pause" : "Capture coupée — reprenez pour continuer"}
            {pending > 0 && <span className="text-muted-foreground">· {pending} segment(s) en cours</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            {recording
              ? <Button variant="outline" onClick={onPause}><Pause className="me-2 h-4 w-4" />Pause</Button>
              : <Button onClick={onResume}><Play className="me-2 h-4 w-4" />Reprendre</Button>}
            <Button variant="destructive" disabled={busy} onClick={onEnd}>{busy ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Square className="me-2 h-4 w-4" />}Terminer</Button>
          </div>
        </div>
      )}

      {active && <TranscriptLive celebrationId={active.id} live sourceLang={active.source_lang} />}
    </div>
  );
}

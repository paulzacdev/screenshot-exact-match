export type AudioSource = "display" | "microphone" | "file";

export type Capture = { stream: MediaStream; used: AudioSource; note?: string; stop?: () => void };

/** Phones and some browsers cannot share tab audio; they only offer the microphone or a file. */
export function canShareTabAudio() {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
}

/** Playing a file and capturing its sound works in Chrome, Edge and Firefox, including on Android. */
export function canCaptureFile() {
  if (typeof document === "undefined") return false;
  const el = document.createElement("audio") as HTMLAudioElement & { captureStream?: unknown; mozCaptureStream?: unknown };
  return typeof el.captureStream === "function" || typeof el.mozCaptureStream === "function";
}

const MIC_DENIED =
  "Le navigateur bloque le micro. Touchez le cadenas à côté de l’adresse du site → Micro → Autoriser, puis relancez.";

async function microphone(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
  } catch (e) {
    const name = (e as DOMException)?.name;
    if (name === "NotAllowedError" || name === "SecurityError") throw new Error(MIC_DENIED);
    if (name === "NotFoundError") throw new Error("Aucun micro trouvé sur cet appareil.");
    throw e;
  }
}

async function fromFile(file: File): Promise<Capture> {
  const el = document.createElement("audio") as HTMLAudioElement & {
    captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream;
  };
  const url = URL.createObjectURL(file);
  el.src = url;
  el.preload = "auto";
  await el.play();
  const stream = (el.captureStream ?? el.mozCaptureStream)!.call(el);
  const stop = () => { el.pause(); URL.revokeObjectURL(url); };
  return { stream, used: "file", stop };
}

/**
 * Starts sound capture right away, inside the click, so the browser never refuses for lack of a gesture.
 * Tab/screen sound falls back to the microphone instead of stopping when sharing is refused or silent.
 */
export async function captureAudio(source: AudioSource, file?: File | null): Promise<Capture> {
  if (source === "file") {
    if (!file) throw new Error("Choisissez d’abord un fichier audio ou vidéo.");
    return fromFile(file);
  }
  if (source === "microphone" || !canShareTabAudio()) return { stream: await microphone(), used: "microphone" };

  let note = "Partage du son refusé : le micro prend le relais.";
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (stream.getAudioTracks().length) return { stream, used: "display" };
    stream.getTracks().forEach((track) => track.stop());
    note = "Aucun son partagé (case « Partager l’audio » non cochée) : le micro prend le relais.";
  } catch {
    /* refused or cancelled: fall back below */
  }
  return { stream: await microphone(), used: "microphone", note };
}

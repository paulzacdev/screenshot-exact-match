export type AudioSource = "display" | "microphone";

/** Phones and some browsers cannot share tab audio; they only offer the microphone. */
export function canShareTabAudio() {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";
}

function microphone() {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  });
}

/** Capture tab/system audio when available; otherwise fall back to the microphone instead of blocking. */
export async function captureAudio(source: AudioSource): Promise<MediaStream> {
  if (source === "microphone" || !canShareTabAudio()) return microphone();

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("Aucun son partagé. Choisissez un onglet et cochez « Partager l’audio de l’onglet ».");
  }
  return stream;
}

export type AudioSource = "display" | "microphone";

/** Capture tab/system audio when available, with microphone as an explicit option. */
export async function captureAudio(source: AudioSource): Promise<MediaStream> {
  if (source === "microphone") {
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  }

  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Le partage du son n'est pas disponible ici. Utilisez Chrome sur ordinateur et choisissez un onglet avec son.");
  }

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

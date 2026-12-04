import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureAudio } from "../lib/audio";

const getDisplayMedia = vi.fn();
const getUserMedia = vi.fn();
const mic = { getAudioTracks: () => [{ kind: "audio" }], getTracks: () => [] } as unknown as MediaStream;

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getDisplayMedia, getUserMedia },
  });
  getUserMedia.mockResolvedValue(mic);
});

describe("Audio source capture", () => {
  it("captures tab audio without requesting the microphone", async () => {
    const stream = { getAudioTracks: () => [{ kind: "audio" }], getTracks: () => [] } as unknown as MediaStream;
    getDisplayMedia.mockResolvedValue(stream);

    await expect(captureAudio("display")).resolves.toEqual({ stream, used: "display" });
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("switches to the microphone instead of failing when a silent tab is shared", async () => {
    const stop = vi.fn();
    getDisplayMedia.mockResolvedValue({ getAudioTracks: () => [], getTracks: () => [{ stop }] } as unknown as MediaStream);

    const r = await captureAudio("display");
    expect(stop).toHaveBeenCalledOnce();
    expect(r.used).toBe("microphone");
    expect(r.stream).toBe(mic);
  });

  it("switches to the microphone instead of failing when sharing is refused", async () => {
    getDisplayMedia.mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));

    const r = await captureAudio("display");
    expect(r.used).toBe("microphone");
  });

  it("uses the microphone when tab audio sharing is unavailable (phones)", async () => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });

    const r = await captureAudio("display");
    expect(r.used).toBe("microphone");
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("explains how to unblock a refused microphone", async () => {
    getUserMedia.mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));

    await expect(captureAudio("microphone")).rejects.toThrow("Autoriser");
  });
});

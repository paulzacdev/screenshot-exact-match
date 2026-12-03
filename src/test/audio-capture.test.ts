import { beforeEach, describe, expect, it, vi } from "vitest";
import { captureAudio } from "../lib/audio";

const getDisplayMedia = vi.fn();
const getUserMedia = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getDisplayMedia, getUserMedia },
  });
});

describe("Audio source capture", () => {
  it("captures tab audio without requesting the microphone", async () => {
    const stream = {
      getAudioTracks: () => [{ kind: "audio" }],
      getTracks: () => [],
    } as unknown as MediaStream;
    getDisplayMedia.mockResolvedValue(stream);

    await expect(captureAudio("display")).resolves.toBe(stream);
    expect(getDisplayMedia).toHaveBeenCalledWith(expect.objectContaining({ video: true }));
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("stops sharing and explains the missing audio when a silent tab is selected", async () => {
    const stop = vi.fn();
    getDisplayMedia.mockResolvedValue({
      getAudioTracks: () => [],
      getTracks: () => [{ stop }],
    } as unknown as MediaStream);

    await expect(captureAudio("display")).rejects.toThrow("Aucun son partagé");
    expect(stop).toHaveBeenCalledOnce();
  });

  it("falls back to the microphone when tab audio sharing is unavailable", async () => {
    const stream = { getAudioTracks: () => [{ kind: "audio" }], getTracks: () => [] } as unknown as MediaStream;
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
    getUserMedia.mockResolvedValue(stream);

    await expect(captureAudio("display")).resolves.toBe(stream);
    expect(getUserMedia).toHaveBeenCalledOnce();
  });
});

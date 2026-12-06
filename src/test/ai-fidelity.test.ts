import { beforeEach, describe, expect, it, vi } from "vitest";
import { transcribeAudio, translate, translateSegment, aiText, SUMMARY_INSTRUCTIONS } from "../lib/ai.server";

const gateway = vi.hoisted(() => ({ respond: vi.fn() }));
vi.mock("@lovable.dev/ai-gateway", () => ({
  generateResponse: gateway.respond,
  GatewayError: class extends Error {},
}));

beforeEach(() => {
  vi.clearAllMocks();
  gateway.respond.mockResolvedValue({ output_text: "نعم، نعم، [رحمة ؟]… [inaudible]" });
});

describe("Homily fidelity policy sent to the AI service", () => {
  it("adds English translation while preserving French and Arabic", async () => {
    gateway.respond.mockImplementation(async (request: { instructions: string }) => ({ output_text: request.instructions.includes("en anglais") ? "Mercy [inaudible]" : "الرحمة [inaudible]" }));
    const result = await translateSegment("La miséricorde [inaudible]", "fr");
    expect(result).toEqual({ text_fr: "La miséricorde [inaudible]", text_ar: "الرحمة [inaudible]", text_en: "Mercy [inaudible]" });
    expect(gateway.respond).toHaveBeenCalledTimes(2);
  });
  it("translates an Arabic homily into French and English", async () => {
    gateway.respond.mockImplementation(async (request: { instructions: string }) => ({ output_text: request.instructions.includes("en anglais") ? "Peace" : "La paix" }));
    expect(await translateSegment("السلام", "ar")).toEqual({ text_ar: "السلام", text_fr: "La paix", text_en: "Peace" });
  });
  it("preserves the original and Arabic when English translation fails", async () => {
    gateway.respond.mockImplementation(async (request: { instructions: string }) => {
      if (request.instructions.includes("en anglais")) throw new Error("Unavailable");
      return { output_text: "السلام" };
    });
    expect(await translateSegment("La paix", "fr")).toEqual({ text_fr: "La paix", text_ar: "السلام", text_en: null });
  });
  it("sends the audio as base64 to Cloudflare Whisper and keeps returned markers", async () => {
    process.env["LOVABLE_API_KEY"] = "k"; process.env["CLOUDFLARE_API_KEY"] = "c";
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, result: { text: " Oui, oui, [inaudible] " } })));
    vi.stubGlobal("fetch", f);
    const text = await transcribeAudio(new Uint8Array([1, 2, 3]), "audio/webm", "fr");
    expect(f.mock.calls[0]?.[0]).toContain("whisper-large-v3-turbo");
    expect(JSON.parse(f.mock.calls[0]?.[1].body).audio).toBe("AQID");
    expect(text).toBe("Oui, oui, [inaudible]");
    vi.unstubAllGlobals();
  });
  it("passes the original text to translation with uncertainty-preserving instructions", async () => {
    const source = "Oui, oui, [miséricorde ?]… [inaudible]";
    await translate(source, "ar");
    expect(gateway.respond.mock.calls[0]?.[0].input).toBe(source);
    expect(gateway.respond.mock.calls[0]?.[0].instructions).toContain("conserve [inaudible] tel quel");
    expect(gateway.respond.mock.calls[0]?.[0].instructions).toContain("Ne résous jamais une incertitude par déduction");
  });
  it("instructs summaries not to assert uncertain passages and to flag them", async () => {
    await aiText(SUMMARY_INSTRUCTIONS, "[miséricorde ?] [inaudible]", "medium");
    const instructions = gateway.respond.mock.calls[0]?.[0].instructions;
    expect(instructions).toContain("ne les utilise pas comme faits certains");
    expect(instructions).toContain('Signale-les dans "uncertain"');
  });
});
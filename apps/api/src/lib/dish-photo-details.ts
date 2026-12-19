import { z } from "zod";
import type { AppConfig } from "../config.js";
import { AppError } from "./errors.js";
import type { PhotoKind } from "./dish-photos.js";

/** What a partner would otherwise type for a new dish, read from its photo. Every field is a suggestion. */
export type DishPhotoDetails = {
  name: string;
  description: string | null;
  isVeg: boolean | null;
  allergens: string | null;
  pricePaise: number | null;
};

const PROMPT = `You help a home kitchen in India list a tiffin dish on a food delivery app. Look at the photo and reply with JSON only, no other text:
{"isFood": boolean, "name": string, "description": string, "isVeg": boolean | null, "allergens": string, "priceRupees": number | null}
- isFood: false if the photo doesn't show food or a drink; then leave the other fields empty.
- name: what Indian customers call it, at most 6 words, e.g. "Rajma Chawal Bowl".
- description: one sentence of what is visible in the meal, at most 25 words, e.g. "4 phulkas, dal tadka, aloo gobi, jeera rice and salad".
- isVeg: true for vegetarian (milk is fine), false if it has meat, fish or egg, null if you can't tell.
- allergens: comma-separated from Dairy, Gluten, Nuts, Peanuts, Soy, Egg, Fish, Shellfish, Sesame, Mustard; empty if none are likely.
- priceRupees: a fair home-kitchen price in rupees for this portion, or null if you can't tell.`;

const reply = z.object({
  isFood: z.boolean(),
  name: z.string().catch(""),
  description: z.string().catch(""),
  isVeg: z.boolean().nullable().catch(null),
  allergens: z.string().catch(""),
  priceRupees: z.number().nullable().catch(null),
});

/** The model's JSON, which some models wrap in prose or a ```json block. */
export function parseDishPhotoReply(text: string): DishPhotoDetails {
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  let parsed: z.infer<typeof reply>;
  try {
    parsed = reply.parse(JSON.parse(json ?? ""));
  } catch {
    throw new AppError(502, "Couldn't read this photo. Fill in the details yourself.", "PHOTO_NOT_READ");
  }
  const name = parsed.name.trim().slice(0, 80);
  if (!parsed.isFood || name.length < 2) {
    throw new AppError(422, "This doesn't look like a dish. Try a clearer photo of the food.", "NOT_A_DISH");
  }
  const rupees = parsed.priceRupees;
  return {
    name,
    description: parsed.description.trim().slice(0, 300) || null,
    isVeg: parsed.isVeg,
    allergens: parsed.allergens.trim().slice(0, 200) || null,
    // The same range a partner may enter.
    pricePaise: rupees !== null && rupees >= 1 && rupees <= 2000 ? Math.round(rupees) * 100 : null,
  };
}

/** What to tell the partner when the AI can't help, per feature. */
export type VisionMessages = { notSetUp: string; unavailable: string; notRead: string };

const DISH_MESSAGES: VisionMessages = {
  notSetUp: "Filling details from a photo isn't set up yet. Fill them in yourself.",
  unavailable: "Filling details from a photo isn't available right now. Fill them in yourself.",
  notRead: "Couldn't read this photo right now. Fill in the details yourself.",
};
// A busy or rate-limited model gets one more try on this one.
const GEMINI_FALLBACK = "gemini-3.5-flash";

/** Asks an AI model what dish the photo shows: Gemini if there is a key, else the Neon AI Gateway. */
export async function readDishPhoto(config: AppConfig, photo: Buffer, kind: PhotoKind): Promise<DishPhotoDetails> {
  return parseDishPhotoReply(await askVision(config, { prompt: PROMPT, photo, kind, maxTokens: 400, messages: DISH_MESSAGES }));
}

/**
 * Sends a photo and a prompt to an AI model and returns its text: Gemini if there is a key, else the
 * Neon AI Gateway's chat completions (an OpenAI-compatible endpoint that takes images).
 */
export async function askVision(
  config: AppConfig,
  input: { prompt: string; photo: Buffer; kind: PhotoKind; maxTokens: number; messages: VisionMessages; timeoutMs?: number },
): Promise<string> {
  if (config.GEMINI_API_KEY) return askGemini(config, config.GEMINI_API_KEY, input);
  if (config.NEON_AI_GATEWAY_BASE_URL && config.NEON_AI_GATEWAY_TOKEN) return askNeonGateway(config, input);
  throw new AppError(503, input.messages.notSetUp, "PHOTO_FILL_UNAVAILABLE");
}

type VisionInput = Parameters<typeof askVision>[1];

async function post(url: string, headers: Record<string, string>, body: unknown, input: VisionInput): Promise<Response> {
  try {
    return await fetch(url, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(input.timeoutMs ?? 30_000),
    });
  } catch (error) {
    console.error("Photo reading: AI request failed", error);
    throw new AppError(502, input.messages.notRead, "PHOTO_NOT_READ");
  }
}

async function refused(response: Response, service: string, input: VisionInput): Promise<never> {
  console.error(`Photo reading: ${service} refused`, response.status, (await response.text()).slice(0, 300));
  throw new AppError(503, input.messages.unavailable, "PHOTO_FILL_UNAVAILABLE");
}

async function askGemini(config: AppConfig, key: string, input: VisionInput): Promise<string> {
  const body = {
    contents: [
      { parts: [{ text: input.prompt }, { inline_data: { mime_type: input.kind.mimeType, data: input.photo.toString("base64") } }] },
    ],
    generationConfig: { responseMimeType: "application/json", temperature: 0.2, maxOutputTokens: input.maxTokens },
  };
  const models = [...new Set([config.GEMINI_MODEL, GEMINI_FALLBACK])];
  let response!: Response;
  for (const model of models) {
    response = await post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": key },
      body,
      input,
    );
    if (response.status !== 429 && response.status !== 503) break;
  }
  if (!response.ok) return refused(response, "Gemini", input);
  const data = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
}

async function askNeonGateway(config: AppConfig, input: VisionInput): Promise<string> {
  const response = await post(
    `${config.NEON_AI_GATEWAY_BASE_URL!.replace(/\/+$/, "")}/v1/chat/completions`,
    { authorization: `Bearer ${config.NEON_AI_GATEWAY_TOKEN}` },
    {
      model: config.DISH_PHOTO_MODEL,
      max_tokens: input.maxTokens,
      temperature: 0.2,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: input.prompt },
            { type: "image_url", image_url: { url: `data:${input.kind.mimeType};base64,${input.photo.toString("base64")}` } },
          ],
        },
      ],
    },
    input,
  );
  // 403 with unavailable_reason when the Neon account has no AI Gateway credits or the model is off.
  if (!response.ok) return refused(response, "Neon AI Gateway", input);
  const data = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = data.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : JSON.stringify(content ?? "");
}

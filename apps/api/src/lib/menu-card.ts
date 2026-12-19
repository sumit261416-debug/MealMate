import { z } from "zod";
import type { AppConfig } from "../config.js";
import { askVision, type VisionMessages } from "./dish-photo-details.js";
import type { PhotoKind } from "./dish-photos.js";
import { AppError } from "./errors.js";

/** One dish read from a photo of a kitchen's menu card. Suggestions only: the partner reviews them. */
export type MenuCardDish = {
  name: string;
  description: string | null;
  /** null when the card shows no price (or one outside ₹1–₹2000): the partner fills it in. */
  pricePaise: number | null;
  isVeg: boolean | null;
  /** The heading it was under, e.g. "Main course". */
  section: string | null;
};

/** The most dishes read from one photo. */
export const MAX_CARD_DISHES = 80;

const PROMPT = `You help a home kitchen in India put its menu on a food delivery app. The photo shows its menu: a printed card, a board or a handwritten page, maybe in Hindi or English. Reply with JSON only, no other text:
{"isMenu": boolean, "dishes": [{"name": string, "priceRupees": number | null, "description": string, "isVeg": boolean | null, "section": string}]}
- isMenu: false if the photo isn't a food menu or price list; then "dishes" is [].
- dishes: every dish or drink on the menu, in the order shown, at most ${MAX_CARD_DISHES}.
- name: as on the menu, in English letters (write Hindi names the way Indians spell them in English, e.g. "Aloo Paratha"), Title Case, fix obvious spelling mistakes, at most 8 words.
- A dish with more than one price (Half/Full, Small/Large, 4 pcs/8 pcs) is one entry per price, with the size in brackets, e.g. "Dal Makhani (Half)".
- priceRupees: the price shown, as a number; null if none is shown. Never guess a price.
- description: only what the menu itself says about the dish (e.g. "with 4 rotis and salad"); else "".
- isVeg: true or false from a veg/non-veg mark or the dish itself (paneer is veg; chicken, mutton, fish and egg are not); null if unsure.
- section: the heading it is listed under, e.g. "Thali", "Breads"; "" if none.
- Leave out taxes, delivery charges, phone numbers, addresses, timings and offers.`;

const reply = z.object({
  isMenu: z.boolean(),
  dishes: z
    .array(
      z.object({
        name: z.string().catch(""),
        priceRupees: z.number().nullable().catch(null),
        description: z.string().catch(""),
        isVeg: z.boolean().nullable().catch(null),
        section: z.string().catch(""),
      }),
    )
    .catch([]),
});

const MESSAGES: VisionMessages = {
  notSetUp: "Reading menu cards isn't set up yet. Add your dishes one by one.",
  unavailable: "Reading menu cards isn't available right now. Try again later, or add your dishes one by one.",
  notRead: "Couldn't read this menu right now. Try again, or add your dishes one by one.",
};

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

/** The model's JSON, which some models wrap in prose or a ```json block. */
export function parseMenuCardReply(text: string): MenuCardDish[] {
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  let parsed: z.infer<typeof reply>;
  try {
    parsed = reply.parse(JSON.parse(json ?? ""));
  } catch {
    throw new AppError(502, "Couldn't read this menu. Try a clearer, straight photo.", "MENU_NOT_READ");
  }
  if (!parsed.isMenu) {
    throw new AppError(422, "This doesn't look like a menu. Take a photo of your menu card or price list.", "NOT_A_MENU");
  }
  const seen = new Set<string>();
  const dishes: MenuCardDish[] = [];
  for (const dish of parsed.dishes) {
    const name = tidy(dish.name).slice(0, 100);
    const key = name.toLowerCase();
    if (name.length < 2 || seen.has(key)) continue;
    seen.add(key);
    const rupees = dish.priceRupees;
    dishes.push({
      name,
      description: dish.description.trim().slice(0, 400) || null,
      // The same range a partner may enter.
      pricePaise: rupees !== null && rupees >= 1 && rupees <= 2000 ? Math.round(rupees * 100) : null,
      isVeg: dish.isVeg,
      section: tidy(dish.section).slice(0, 60) || null,
    });
    if (dishes.length === MAX_CARD_DISHES) break;
  }
  if (dishes.length === 0) {
    throw new AppError(422, "No dishes could be read from this photo. Try a clearer, closer one.", "NO_DISHES");
  }
  return dishes;
}

/** Reads every dish and price from a photo of a menu card. */
export async function readMenuCard(config: AppConfig, photo: Buffer, kind: PhotoKind): Promise<MenuCardDish[]> {
  const text = await askVision(config, { prompt: PROMPT, photo, kind, maxTokens: 8000, messages: MESSAGES, timeoutMs: 90_000 });
  return parseMenuCardReply(text);
}

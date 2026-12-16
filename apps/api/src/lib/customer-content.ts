import { z } from "zod";
import { prisma } from "./prisma.js";

const SETTING_KEY = "customer_content";

const point = z.string().trim().min(1).max(300);
// Phone numbers end up in tel: and wa.me links, so only digits, spaces, + and - are allowed.
const phone = z
  .string()
  .trim()
  .max(20)
  .regex(/^[+\d\s-]*$/, "Use digits, spaces, + or - only");

/** Info pages in the customer app's Account tab, edited from the admin panel. */
export const customerContentSchema = z.object({
  foodSafety: z.object({
    fssaiLicenseNumber: z
      .string()
      .trim()
      .max(20)
      .regex(/^[A-Za-z0-9]*$/, "Use letters and digits only"),
    intro: z.string().trim().max(1000),
    points: z.array(point).max(15),
  }),
  support: z.object({
    phone,
    whatsapp: phone,
    email: z.union([z.literal(""), z.email().max(120)]),
    hours: z.string().trim().max(120),
    note: z.string().trim().max(500),
  }),
  cancellation: z.object({
    intro: z.string().trim().max(1000),
    points: z.array(point).max(15),
  }),
});

export type CustomerContent = z.infer<typeof customerContentSchema>;

/** Applies until an admin saves the content from the admin panel. */
export const DEFAULT_CUSTOMER_CONTENT: CustomerContent = {
  foodSafety: {
    fssaiLicenseNumber: "",
    intro: "Every home kitchen on MealMate is reviewed by our team before it can take orders.",
    points: [
      "Kitchens upload their FSSAI registration, which our team checks before approving them.",
      "Meals are cooked fresh for each meal slot.",
      "Tiffins are packed in sealed, food-grade containers.",
      "Spot a food quality or hygiene issue? Raise a ticket from Customer Support and we will review the kitchen.",
    ],
  },
  support: {
    phone: "",
    whatsapp: "",
    email: "",
    hours: "9:00 AM – 9:00 PM, all days",
    note: "Raise a ticket and our team will get back to you.",
  },
  cancellation: {
    intro: "Plans change. Here is how cancelling an order or skipping a meal works.",
    points: [
      "Cancel an order yourself from My orders: open the order and tap Cancel order. You can cancel any time before the kitchen accepts it, and after that until the cancellation window closes.",
      "Orders the kitchen has already started preparing cannot be cancelled.",
      "Cancelled orders are refunded in full to your original payment method. Banks usually take 5–7 working days.",
      "To skip a meal plan day, raise a ticket from Customer Support before the cancellation window closes.",
    ],
  },
};

export async function getCustomerContent(): Promise<CustomerContent> {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTING_KEY } });
  return { ...DEFAULT_CUSTOMER_CONTENT, ...customerContentSchema.partial().parse(row?.value ?? {}) };
}

export async function saveCustomerContent(content: CustomerContent) {
  return prisma.appSetting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value: content },
    update: { value: content },
  });
}

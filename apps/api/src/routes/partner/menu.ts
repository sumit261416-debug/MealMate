import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import type { AppConfig } from "../../config.js";
import { writeAuditLog } from "../../lib/audit.js";
import { readDishPhoto } from "../../lib/dish-photo-details.js";
import { MAX_CARD_DISHES, readMenuCard } from "../../lib/menu-card.js";
import {
  apiOrigin,
  detectPhoto,
  dishPhotoKey,
  MAX_PHOTO_BYTES,
  removeDishPhotoFile,
  stripPhotoMetadata,
  withImageUrl,
} from "../../lib/dish-photos.js";
import { AppError, sendError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { writePublicFile } from "../../lib/storage.js";

export const createItemSchema = z.object({
  menuId: z.string().optional(),
  name: z.string().min(2).max(100),
  description: z.string().max(400).optional(),
  pricePaise: z.coerce.number().int().min(100).max(200000), // ₹1 to ₹2000
  /** A lower price while the dish is on offer. */
  offerPricePaise: z.coerce.number().int().min(100).max(200000).nullable().optional(),
  isVeg: z.boolean().default(true),
  allergens: z.string().max(150).optional(),
  dailyCapacity: z.coerce.number().int().min(1).max(1000).optional(),
  isAvailable: z.boolean().default(true),
});

/** Dishes the partner kept after reviewing what was read from their menu card. */
export const bulkItemsSchema = z.object({
  items: z
    .array(createItemSchema.omit({ menuId: true, dailyCapacity: true, isAvailable: true, offerPricePaise: true }))
    .min(1, "Pick at least one dish")
    .max(MAX_CARD_DISHES),
});

export const updateItemSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(400).nullable().optional(),
  pricePaise: z.coerce.number().int().min(100).max(200000).optional(),
  /** null ends the dish offer. */
  offerPricePaise: z.coerce.number().int().min(100).max(200000).nullable().optional(),
  isVeg: z.boolean().optional(),
  allergens: z.string().max(150).nullable().optional(),
  dailyCapacity: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  isAvailable: z.boolean().optional(),
});

/** A dish offer must be cheaper than the dish. */
function checkOfferPrice(pricePaise: number, offerPricePaise: number | null) {
  if (offerPricePaise !== null && offerPricePaise >= pricePaise) {
    throw new AppError(400, "The offer price must be lower than the dish's price", "OFFER_PRICE_TOO_HIGH");
  }
}

const photoUpload = multer({ limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } }).single("photo");

function parsePhotoUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) =>
    photoUpload(req, res, (error: unknown) => {
      if (!error) resolve();
      else if (error instanceof multer.MulterError) {
        reject(
          new AppError(
            400,
            error.code === "LIMIT_FILE_SIZE" ? "Photos must be 5 MB or smaller" : error.message,
            "INVALID_PHOTO",
          ),
        );
      } else reject(error);
    }),
  );
}

export function createPartnerMenuRouter(config: AppConfig): Router {
  const router = Router();

  // Each read is a paid AI request.
  const photoDetailsLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 30,
    keyGenerator: (req) => req.authPartner!.id,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many photos read this hour. Fill in the details yourself.", code: "RATE_LIMITED" },
  });

  // Suggests a new dish's name, description, type, allergens and price from its photo. Saves nothing.
  router.post("/items/photo-details", photoDetailsLimiter, async (req, res) => {
    try {
      await parsePhotoUpload(req, res);
      const file = req.file;
      const kind = file && detectPhoto(file.buffer);
      if (!file || !kind) {
        throw new AppError(400, "Upload a JPG or PNG photo", "INVALID_PHOTO");
      }
      // Without the place and time it was taken: the photo leaves for the AI service.
      const photo = stripPhotoMetadata(file.buffer, kind);
      if (!photo) {
        throw new AppError(400, "This photo couldn't be read. Try another one.", "INVALID_PHOTO");
      }
      res.json(await readDishPhoto(config, photo, kind));
    } catch (error) {
      sendError(res, error);
    }
  });

  // A whole menu card is a bigger AI request than one dish photo.
  const menuCardLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    keyGenerator: (req) => req.authPartner!.id,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many menus read this hour. Try again later.", code: "RATE_LIMITED" },
  });

  // Reads every dish and price from a photo of the kitchen's menu card. Saves nothing: the partner
  // reviews the list, then adds the dishes with POST /items/bulk.
  router.post("/items/menu-card", menuCardLimiter, async (req, res) => {
    try {
      await parsePhotoUpload(req, res);
      const file = req.file;
      const kind = file && detectPhoto(file.buffer);
      if (!file || !kind) {
        throw new AppError(400, "Upload a JPG or PNG photo", "INVALID_PHOTO");
      }
      const photo = stripPhotoMetadata(file.buffer, kind);
      if (!photo) {
        throw new AppError(400, "This photo couldn't be read. Try another one.", "INVALID_PHOTO");
      }
      const [dishes, existing] = await Promise.all([
        readMenuCard(config, photo, kind),
        prisma.menuItem.findMany({ where: { menu: { partnerId: req.authPartner!.id } }, select: { name: true } }),
      ]);
      const have = new Set(existing.map((item) => item.name.trim().toLowerCase()));
      res.json({ dishes: dishes.map((dish) => ({ ...dish, alreadyOnMenu: have.has(dish.name.toLowerCase()) })) });
    } catch (error) {
      sendError(res, error);
    }
  });

  // Adds many dishes at once (from a menu card), without photos; those can be added to each dish later.
  router.post("/items/bulk", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const { items } = bulkItemsSchema.parse(req.body);
      const menu =
        (await prisma.menu.findFirst({ where: { partnerId }, orderBy: { createdAt: "asc" } })) ??
        (await prisma.menu.create({
          data: { partnerId, title: `${req.authPartner!.businessName} Daily Menu`, isPublished: false },
        }));
      const existing = await prisma.menuItem.findMany({ where: { menu: { partnerId } }, select: { name: true } });
      const have = new Set(existing.map((item) => item.name.trim().toLowerCase()));
      const fresh = items.filter((item) => {
        const key = item.name.trim().toLowerCase();
        if (have.has(key)) return false;
        have.add(key);
        return true;
      });
      const created = await prisma.$transaction(
        fresh.map((item) =>
          prisma.menuItem.create({
            data: {
              menuId: menu.id,
              name: item.name.trim(),
              description: item.description?.trim() || null,
              pricePaise: item.pricePaise,
              isVeg: item.isVeg,
              allergens: item.allergens?.trim() || null,
            },
          }),
        ),
      );
      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.menu_items.imported",
        entityType: "menu",
        entityId: menu.id,
        metadata: { partnerId, added: created.length, skippedDuplicates: items.length - created.length },
        ip: req.ip,
      });
      const origin = apiOrigin(req);
      res.status(201).json({
        added: created.length,
        skipped: items.length - created.length,
        items: created.map((item) => withImageUrl(item, origin)),
      });
    } catch (error) {
      sendError(res, error);
    }
  });

  async function findOwnItem(id: string, partnerId: string) {
    const item = await prisma.menuItem.findFirst({ where: { id, menu: { partnerId } } });
    if (!item) throw new AppError(404, "Menu item not found", "NOT_FOUND");
    return item;
  }

  router.get("/", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;

      let menus = await prisma.menu.findMany({
        where: { partnerId },
        include: {
          items: {
            orderBy: { createdAt: "asc" },
          },
        },
      });

      // If partner has no menu yet, auto-initialize their primary menu
      if (menus.length === 0) {
        const newMenu = await prisma.menu.create({
          data: {
            partnerId,
            title: `${req.authPartner!.businessName} Menu`,
            isPublished: false,
          },
          include: { items: true },
        });
        menus = [newMenu];
      }

      const origin = apiOrigin(req);
      res.json(menus.map((menu) => ({ ...menu, items: menu.items.map((item) => withImageUrl(item, origin)) })));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post("/items", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const body = createItemSchema.parse(req.body);
      checkOfferPrice(body.pricePaise, body.offerPricePaise ?? null);

      // Verify or find menu belonging to this partner
      let menu = body.menuId
        ? await prisma.menu.findFirst({
            where: { id: body.menuId, partnerId },
          })
        : await prisma.menu.findFirst({
            where: { partnerId },
          });

      if (!menu) {
        menu = await prisma.menu.create({
          data: {
            partnerId,
            title: `${req.authPartner!.businessName} Daily Menu`,
            isPublished: false,
          },
        });
      }

      const item = await prisma.menuItem.create({
        data: {
          menuId: menu.id,
          name: body.name.trim(),
          description: body.description?.trim() || null,
          pricePaise: body.pricePaise,
          offerPricePaise: body.offerPricePaise ?? null,
          isVeg: body.isVeg,
          allergens: body.allergens?.trim() || null,
          dailyCapacity: body.dailyCapacity ?? null,
          isAvailable: body.isAvailable,
        },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.menu_item.created",
        entityType: "menu_item",
        entityId: item.id,
        metadata: { partnerId, name: item.name, pricePaise: item.pricePaise },
        ip: req.ip,
      });

      res.status(201).json(withImageUrl(item, apiOrigin(req)));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch("/items/:id", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const body = updateItemSchema.parse(req.body);

      // Enforce item belongs to partner's menu
      const item = await prisma.menuItem.findFirst({
        where: {
          id: req.params.id,
          menu: { partnerId },
        },
      });

      if (!item) {
        throw new AppError(404, "Menu item not found", "NOT_FOUND");
      }
      const offerPricePaise = body.offerPricePaise !== undefined ? body.offerPricePaise : item.offerPricePaise;
      // A new price at or below the offer price ends the offer; an offer price sent with it must be lower.
      if (body.offerPricePaise !== undefined) checkOfferPrice(body.pricePaise ?? item.pricePaise, offerPricePaise);
      const keepOffer = offerPricePaise !== null && offerPricePaise < (body.pricePaise ?? item.pricePaise);

      const updated = await prisma.menuItem.update({
        where: { id: item.id },
        data: {
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.description !== undefined
            ? { description: body.description?.trim() || null }
            : {}),
          ...(body.pricePaise !== undefined ? { pricePaise: body.pricePaise } : {}),
          offerPricePaise: keepOffer ? offerPricePaise : null,
          ...(body.isVeg !== undefined ? { isVeg: body.isVeg } : {}),
          ...(body.allergens !== undefined
            ? { allergens: body.allergens?.trim() || null }
            : {}),
          ...(body.dailyCapacity !== undefined
            ? { dailyCapacity: body.dailyCapacity }
            : {}),
          ...(body.isAvailable !== undefined
            ? { isAvailable: body.isAvailable }
            : {}),
        },
      });

      res.json(withImageUrl(updated, apiOrigin(req)));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.delete("/items/:id", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;

      const item = await prisma.menuItem.findFirst({
        where: {
          id: req.params.id,
          menu: { partnerId },
        },
      });

      if (!item) {
        throw new AppError(404, "Menu item not found", "NOT_FOUND");
      }

      await prisma.menuItem.delete({
        where: { id: item.id },
      });
      removeDishPhotoFile(item.imageKey);

      res.json({ success: true, deletedId: item.id });
    } catch (error) {
      sendError(res, error);
    }
  });

  // The dish photo customers see. Each upload replaces the one before.
  router.put("/items/:id/photo", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const item = await findOwnItem(req.params.id, partnerId);
      await parsePhotoUpload(req, res);

      const file = req.file;
      const kind = file && detectPhoto(file.buffer);
      if (!file || !kind) {
        throw new AppError(400, "Upload a JPG or PNG photo", "INVALID_PHOTO");
      }
      const photo = stripPhotoMetadata(file.buffer, kind);
      if (!photo) {
        throw new AppError(400, "This photo couldn't be read. Try another one.", "INVALID_PHOTO");
      }

      const imageKey = dishPhotoKey(item.id, kind);
      await writePublicFile(imageKey, photo, kind.mimeType);
      // Only if the photo is still the one read above: of two uploads at once, one wins and nothing is orphaned.
      const { count } = await prisma.menuItem.updateMany({
        where: { id: item.id, imageKey: item.imageKey },
        data: { imageKey },
      });
      if (count === 0) {
        removeDishPhotoFile(imageKey);
        throw new AppError(409, "This dish changed meanwhile. Try again.", "PHOTO_CHANGED");
      }
      removeDishPhotoFile(item.imageKey);

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner.menu_item.photo_updated",
        entityType: "menu_item",
        entityId: item.id,
        metadata: { partnerId, bytes: photo.length, replaced: item.imageKey !== null },
        ip: req.ip,
      });

      res.json(withImageUrl({ ...item, imageKey }, apiOrigin(req)));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.delete("/items/:id/photo", async (req, res) => {
    try {
      const partnerId = req.authPartner!.id;
      const item = await findOwnItem(req.params.id, partnerId);
      if (item.imageKey) {
        const { count } = await prisma.menuItem.updateMany({
          where: { id: item.id, imageKey: item.imageKey },
          data: { imageKey: null },
        });
        if (count === 0) {
          throw new AppError(409, "This dish changed meanwhile. Try again.", "PHOTO_CHANGED");
        }
        removeDishPhotoFile(item.imageKey);
        await writeAuditLog({
          actorId: req.authUser!.id,
          action: "partner.menu_item.photo_removed",
          entityType: "menu_item",
          entityId: item.id,
          metadata: { partnerId },
          ip: req.ip,
        });
      }

      res.json(withImageUrl({ ...item, imageKey: null }, apiOrigin(req)));
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}

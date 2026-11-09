import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { writeAuditLog } from "../../lib/audit.js";
import { AppError, sendError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { deletePrivateFile, writePrivateFile } from "../../lib/storage.js";

const DOCUMENT_TYPES = ["fssai", "id_proof"] as const;
const MAX_BYTES = 5 * 1024 * 1024;

// The stored type comes from the file's bytes, never the client: admins open these inline.
const SIGNATURES = [
  { mimeType: "application/pdf", ext: "pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  { mimeType: "image/jpeg", ext: "jpg", magic: [0xff, 0xd8, 0xff] },
  { mimeType: "image/png", ext: "png", magic: [0x89, 0x50, 0x4e, 0x47] },
];

const upload = multer({ limits: { fileSize: MAX_BYTES, files: 1 } }).single("file");

function parseUpload(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) =>
    upload(req, res, (error: unknown) => {
      if (!error) resolve();
      else if (error instanceof multer.MulterError) {
        reject(
          new AppError(
            400,
            error.code === "LIMIT_FILE_SIZE" ? "Files must be 5 MB or smaller" : error.message,
            "INVALID_UPLOAD",
          ),
        );
      } else reject(error);
    }),
  );
}

export function createPartnerDocumentsRouter(): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    try {
      const partner = req.authPartner!;
      await parseUpload(req, res);
      const { docType } = z.object({ docType: z.enum(DOCUMENT_TYPES) }).parse(req.body);

      const file = req.file;
      const kind = file && SIGNATURES.find((s) => s.magic.every((byte, i) => file.buffer[i] === byte));
      if (!file || !kind) {
        throw new AppError(400, "Upload a PDF, JPG or PNG file", "INVALID_UPLOAD");
      }

      const storageKey = `partners/${partner.id}/${randomUUID()}.${kind.ext}`;
      await writePrivateFile(storageKey, file.buffer);
      const document = await prisma.partnerDocument.create({
        data: {
          partnerId: partner.id,
          docType,
          storageKey,
          // Echoed in the admin download's Content-Disposition header, so keep it to safe characters.
          originalName: file.originalname.replace(/[^\w. -]/g, "_").slice(-100) || `document.${kind.ext}`,
          mimeType: kind.mimeType,
        },
        select: { id: true, docType: true, originalName: true, mimeType: true, createdAt: true },
      });

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner_document.uploaded",
        entityType: "partner_document",
        entityId: document.id,
        metadata: { partnerId: partner.id, docType, bytes: file.size },
        ip: req.ip,
      });

      res.status(201).json(document);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.delete("/:id", async (req, res) => {
    try {
      const partner = req.authPartner!;
      if (partner.status === "approved") {
        throw new AppError(403, "Verified documents can't be removed. Contact MealMate support.", "DOCUMENT_LOCKED");
      }
      const document = await prisma.partnerDocument.findFirst({
        where: { id: req.params.id, partnerId: partner.id },
      });
      if (!document) {
        throw new AppError(404, "Document not found", "NOT_FOUND");
      }

      // The record goes first: a failed file delete then leaves only an unreferenced private file
      // (logged for cleanup), never a record pointing at a missing file.
      await prisma.partnerDocument.delete({ where: { id: document.id } });
      await deletePrivateFile(document.storageKey).catch((error) =>
        console.error("Orphaned document file", document.storageKey, error),
      );

      await writeAuditLog({
        actorId: req.authUser!.id,
        action: "partner_document.deleted",
        entityType: "partner_document",
        entityId: document.id,
        metadata: { partnerId: partner.id, docType: document.docType },
        ip: req.ip,
      });

      res.json({ success: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}

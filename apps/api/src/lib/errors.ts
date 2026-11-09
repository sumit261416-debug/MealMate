import type { Response } from "express";
import { ZodError } from "zod";

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code = "APP_ERROR",
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** "contactPhone" → "Contact phone" */
const fieldLabel = (key: string) =>
  key.charAt(0).toUpperCase() + key.slice(1).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);

export function sendError(res: Response, error: unknown): void {
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }

  if (error instanceof ZodError) {
    const [first] = error.issues;
    const field = first.path.filter((key): key is string => typeof key === "string").at(-1);
    res.status(400).json({
      // The first problem, named after its field, so apps can show it as-is.
      error: field ? `${fieldLabel(field)}: ${first.message}` : first.message,
      code: "VALIDATION_ERROR",
      details: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  console.error("Unhandled error", error);
  res.status(500).json({ error: "Internal server error", code: "INTERNAL" });
}

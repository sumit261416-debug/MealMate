import nodemailer, { type Transporter } from "nodemailer";
import { z } from "zod";
import { codeEmail, type CodeApp, type CodePurpose } from "./code-email.js";
import { OTP_TTL_MINUTES } from "./otp.js";

/**
 * Sends one-time codes by email through any SMTP server, such as Gmail.
 *
 * Outside production every code is also printed to the API log, and without SMTP settings it is
 * only printed, so sign-up and reset work on a laptop. In production without SMTP settings, codes
 * are off: sign-up needs no code and reset requests go to the admin support queue.
 */
const emailEnv = z.object({
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().min(1),
  SMTP_PASS: z.string().min(1),
  MAIL_FROM: z.string().min(3),
});

const isProduction = () => process.env.NODE_ENV === "production";
/** process.env with empty values left out, so `KEY=` in a .env file counts as unset. */
const setEnv = () => Object.fromEntries(Object.entries(process.env).filter(([, value]) => value?.trim()));
const emailSettings = () => (process.env.SMTP_HOST?.trim() ? emailEnv.parse(setEnv()) : null);

/** Whether codes go out, so sign-up asks for one and reset sends one. */
export const codesByEmail = (): boolean => !isProduction() || emailSettings() !== null;

/** Emails a code. Throws if the mail server refuses it. */
export async function sendCodeEmail(input: {
  to: string;
  code: string;
  purpose: CodePurpose;
  app: CodeApp;
  name?: string | null;
}): Promise<void> {
  if (!isProduction()) console.log(`[otp] email to ${input.to}: ${input.code}`);
  const settings = emailSettings();
  if (!settings) {
    if (isProduction()) throw new Error("No SMTP settings");
    return;
  }
  const { subject, text, html } = codeEmail({ ...input, minutes: OTP_TTL_MINUTES });
  const mail = { from: settings.MAIL_FROM, to: input.to, subject, text, html };
  try {
    await mailer(settings).sendMail(mail);
  } catch (error) {
    // A pooled connection the server closed while idle fails once; a fresh one usually works.
    console.warn("Code email failed, retrying once:", (error as Error).message);
    await mailer(settings).sendMail(mail);
  }
}

let transport: Transporter | undefined;
function mailer(settings: z.infer<typeof emailEnv>): Transporter {
  transport ??= nodemailer.createTransport({
    host: settings.SMTP_HOST,
    port: settings.SMTP_PORT,
    secure: settings.SMTP_PORT === 465,
    auth: { user: settings.SMTP_USER, pass: settings.SMTP_PASS },
    connectionTimeout: 10_000,
    // Keeps the signed-in connection between emails, so a code doesn't wait for a new SMTP login.
    pool: true,
    maxConnections: 2,
  });
  return transport;
}

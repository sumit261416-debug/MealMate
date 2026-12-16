/** The email that carries a sign-up or password reset code, in the apps' colours. */
export type CodePurpose = "signup" | "password_reset";
export type CodeApp = "customer" | "partner";

const COLORS = {
  band: "#0b3b27",
  accent: "#f59e0b",
  onBandMuted: "#a9cdb9",
  page: "#f7f3ec",
  card: "#ffffff",
  line: "#ebe4d6",
  text: "#16211b",
  muted: "#6f7c73",
  codeBg: "#e2f3e9",
  codeText: "#0b3b27",
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'SF Mono', Menlo, Consolas, 'Courier New', monospace";

const COPY: Record<CodePurpose, { title: string; action: string; notYou: string }> = {
  signup: {
    title: "Verify your email",
    action: "to finish creating your account",
    notYou: "If you didn't try to create an account, ignore this email. No account is made without this code.",
  },
  password_reset: {
    title: "Reset your password",
    action: "to choose a new password",
    notYou: "If you didn't ask for this, ignore this email. Your password stays the same.",
  },
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function codeEmail(input: {
  code: string;
  purpose: CodePurpose;
  app: CodeApp;
  minutes: number;
  name?: string | null;
}): { subject: string; text: string; html: string } {
  const { code, purpose, app, minutes } = input;
  const copy = COPY[purpose];
  const appName = app === "partner" ? "MealMate Partner app" : "MealMate app";
  const firstName = input.name?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const intro = `Enter this code in the ${appName} ${copy.action}.`;
  const warning = `This code works for ${minutes} minutes. Never share it with anyone, including MealMate staff.`;
  const footer = `Sent by MealMate because this email address was entered in the ${appName}.`;
  const subject = `${code} is your MealMate code`;

  const text = [greeting, "", intro, "", code, "", warning, "", copy.notYou, "", "—", footer].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Your code is ${code}. It works for ${minutes} minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.page};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;background:${COLORS.card};border:1px solid ${COLORS.line};border-radius:16px;border-collapse:separate;overflow:hidden;">
<tr><td align="center" style="background:${COLORS.band};padding:28px 32px;font-family:${FONT};font-size:28px;line-height:34px;font-weight:800;color:#ffffff;">Meal<span style="color:${COLORS.accent};">Mate</span>${
    app === "partner" ? ` <span style="font-size:18px;font-weight:700;color:${COLORS.onBandMuted};">Partner</span>` : ""
  }</td></tr>
<tr><td style="padding:32px;font-family:${FONT};color:${COLORS.text};">
<h1 style="margin:0 0 16px;font-size:22px;line-height:28px;font-weight:800;color:${COLORS.text};">${copy.title}</h1>
<p style="margin:0 0 8px;font-size:16px;line-height:24px;">${escapeHtml(greeting)}</p>
<p style="margin:0 0 24px;font-size:16px;line-height:24px;">${intro}</p>
<div style="background:${COLORS.codeBg};border-radius:12px;padding:20px 12px 20px 22px;text-align:center;font-family:${MONO};font-size:34px;line-height:40px;font-weight:800;letter-spacing:10px;color:${COLORS.codeText};">${code}</div>
<p style="margin:24px 0 0;font-size:14px;line-height:22px;color:${COLORS.muted};">This code works for <strong style="color:${COLORS.text};">${minutes} minutes</strong>. Never share it with anyone, including MealMate staff.</p>
<p style="margin:12px 0 0;font-size:14px;line-height:22px;color:${COLORS.muted};">${copy.notYou}</p>
</td></tr>
<tr><td style="padding:20px 32px;border-top:1px solid ${COLORS.line};font-family:${FONT};font-size:12px;line-height:18px;color:${COLORS.muted};">${footer}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, text, html };
}

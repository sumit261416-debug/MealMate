/**
 * The payment page sends people back to `…/payment-result` (PAYMENT_RETURN_PATH in lib/api).
 * The payment flow reads that link itself, so the router stays on the current screen.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (path.includes('payment-result')) return initial ? '/' : null;
  return path;
}

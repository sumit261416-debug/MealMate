import { getApiBaseUrl } from "@/lib/config";

type Support = { email: string; phone: string };

/** The support contact set in the admin panel under App content. */
async function getSupport(): Promise<Support | null> {
  try {
    const response = await fetch(`${getApiBaseUrl()}/v1/customer/content`, { cache: "no-store" });
    return response.ok ? ((await response.json()) as { support: Support }).support : null;
  } catch {
    return null;
  }
}

export async function Contact() {
  const support = await getSupport();
  if (!support?.email && !support?.phone) {
    return <p>Open Account → Customer Support in the MealMate app and raise a ticket.</p>;
  }
  return (
    <ul>
      {support.email && (
        <li>
          Email: <a href={`mailto:${support.email}`}>{support.email}</a>
        </li>
      )}
      {support.phone && (
        <li>
          Phone: <a href={`tel:${support.phone.replace(/[\s-]/g, "")}`}>{support.phone}</a>
        </li>
      )}
    </ul>
  );
}

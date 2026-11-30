// Płatności za vouchery przez Stripe Checkout (płatność na stronie Stripe: BLIK albo karta, w tym Apple Pay i Google Pay).
// Klucz STRIPE_SECRET_KEY i sekret webhooka STRIPE_WEBHOOK_SECRET są zaszyfrowanymi zmiennymi w Cloudflare Pages.

export const CENNIK = {
  Kadr: { kwota: 129000, opis: "1 godzina w studiu i 8 zdjęć po obróbce. Voucher ważny 12 miesięcy." },
  Seria: { kwota: 229000, opis: "2,5 godziny w studiu i 15 zdjęć po obróbce. Voucher ważny 12 miesięcy." },
  "Opowieść": { kwota: 449000, opis: "4 godziny w studiu, 25 zdjęć po obróbce, makijaż i fryzura. Voucher ważny 12 miesięcy." },
};

export async function stripe(env, metoda, sciezka, pola) {
  const body = pola ? new URLSearchParams(pola).toString() : undefined;
  const odp = await fetch(`https://api.stripe.com/v1/${sciezka}`, {
    method: metoda,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const dane = await odp.json().catch(() => ({}));
  if (!odp.ok) throw new Error(`Stripe ${odp.status}: ${dane.error?.message || "błąd"}`);
  return dane;
}

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Sprawdza nagłówek Stripe-Signature (t=…,v1=…) i odrzuca zdarzenia starsze niż 5 minut.
export async function sprawdzPodpisStripe(env, tresc, naglowek) {
  if (!env.STRIPE_WEBHOOK_SECRET || !naglowek) return false;
  let t = null; const v1 = [];
  for (const kv of naglowek.split(",")) {
    const [k, v] = kv.split("=");
    if (k === "t") t = v; else if (k === "v1") v1.push(v);
  }
  if (!t || !v1.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const klucz = await crypto.subtle.importKey("raw", enc.encode(env.STRIPE_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const oczekiwany = hex(await crypto.subtle.sign("HMAC", klucz, enc.encode(`${t}.${tresc}`)));
  return v1.some((s) => s.length === oczekiwany.length && [...s].reduce((r, c, i) => r | (c.charCodeAt(0) ^ oczekiwany.charCodeAt(i)), 0) === 0);
}

// Dzisiejsza data w Warszawie (YYYY-MM-DD).
export function dzisWarszawa() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date());
}

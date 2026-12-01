// Cloudflare Pages Function: przyjmuje zamówienie vouchera.
// Gdy jest ustawiony STRIPE_SECRET_KEY, tworzy płatność Stripe Checkout i zwraca jej adres;
// voucher powstaje i wychodzi mailem po opłaceniu (functions/api/stripe-webhook.js).
// Bez klucza działa jak dawniej: zamówienie trafia mailem do Michała, a płatność jest przelewem.
import { CENNIK, stripe } from "../_lib/stripe.js";

const DO = "michal@michalciemiega.pl";
const OD = "Formularz michalciemiega.pl <formularz@michalciemiega.pl>";
const PAKIETY = ["Kadr – 1290 zł", "Seria – 2290 zł", "Opowieść – 4490 zł"];

function odpowiedz(status, komunikat) {
  return new Response(JSON.stringify({ komunikat }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

const czysc = (v, max = 1000) => String(v || "").trim().slice(0, max);
const html = (t) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export async function onRequestPost({ request, env }) {
  let dane;
  try {
    dane = await request.formData();
  } catch {
    return odpowiedz(400, "Nie udało się odczytać formularza.");
  }
  if (czysc(dane.get("strona"))) return odpowiedz(200, "Zamówienie wysłane.");

  const z = {
    pakiet: czysc(dane.get("pakiet"), 60),
    imie: czysc(dane.get("imie"), 150),
    email: czysc(dane.get("email"), 200),
    dla: czysc(dane.get("dla"), 100),
    faktura: czysc(dane.get("faktura"), 500),
    regulamin: czysc(dane.get("regulamin"), 10),
  };

  if (!PAKIETY.includes(z.pakiet) || !z.imie || !z.email || z.regulamin !== "tak") {
    return odpowiedz(400, "Uzupełnij wymagane pola formularza.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(z.email)) return odpowiedz(400, "Sprawdź adres e-mail.");

  if (env.STRIPE_SECRET_KEY) {
    const nazwa = z.pakiet.split(" ")[0];
    const c = CENNIK[nazwa];
    const adres = new URL(request.url).origin;
    try {
      const s = await stripe(env, "POST", "checkout/sessions", {
        mode: "payment",
        locale: "pl",
        submit_type: "pay",
        customer_email: z.email,
        // Przelewy24 nie przyjął działalności (lista zakazanych branż P24), więc tylko BLIK i karta
        // (z kartą Stripe pokazuje też Apple Pay i Google Pay).
        "allowed_payment_method_types[0]": "blik",
        "allowed_payment_method_types[1]": "card",
        // Pole na kod rabatowy (kody tworzymy w panelu Stripe jako kody promocyjne).
        allow_promotion_codes: "true",
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "pln",
        "line_items[0][price_data][unit_amount]": String(c.kwota),
        "line_items[0][price_data][product_data][name]": `Voucher na sesję zdjęciową – ${nazwa}`,
        "line_items[0][price_data][product_data][description]": c.opis,
        "payment_intent_data[description]": `Voucher ${nazwa} – michalciemiega.pl`,
        "metadata[pakiet]": nazwa,
        "metadata[kupujaca]": z.imie,
        "metadata[dla]": z.dla,
        "metadata[faktura]": z.faktura.slice(0, 480),
        success_url: `${adres}/voucher/dziekuje/?s={CHECKOUT_SESSION_ID}`,
        cancel_url: `${adres}/#voucher`,
      });
      return new Response(JSON.stringify({ url: s.url }), { headers: { "content-type": "application/json; charset=utf-8" } });
    } catch (e) {
      return odpowiedz(502, "Nie udało się rozpocząć płatności. Spróbuj za chwilę albo napisz na michal@michalciemiega.pl.");
    }
  }
  if (!env.RESEND_API_KEY) {
    return odpowiedz(503, "Formularz chwilowo nie działa. Napisz na michal@michalciemiega.pl.");
  }

  const wiersze = [
    ["Pakiet", z.pakiet],
    ["Kupująca", z.imie],
    ["E-mail", z.email],
    ["Imię na voucherze", z.dla || "bez imienia"],
    ["Dane do faktury", z.faktura || "na imię i nazwisko"],
    ["Regulamin", "zaakceptowany"],
  ];

  const odp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: OD,
      to: [DO],
      reply_to: z.email,
      subject: `Zamówienie vouchera: ${z.pakiet.split(" ")[0]} (${z.imie})`,
      text: wiersze.map(([k, v]) => `${k}: ${v}`).join("\n"),
      html: `<table cellpadding="6">${wiersze
        .map(([k, v]) => `<tr><td valign="top"><b>${html(k)}</b></td><td>${html(v).replace(/\n/g, "<br>")}</td></tr>`)
        .join("")}</table>`,
    }),
  });

  if (!odp.ok) return odpowiedz(502, "Nie udało się wysłać zamówienia. Napisz na michal@michalciemiega.pl.");
  return odpowiedz(200, "Zamówienie wysłane.");
}

export function onRequest() {
  return odpowiedz(405, "Ten adres przyjmuje tylko formularz.");
}

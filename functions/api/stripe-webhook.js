// Webhook Stripe: po opłaceniu zamówienia tworzy voucher, wysyła go kupującej
// i powiadamia Michała (z danymi do faktury, jeśli kupujący podał NIP).
import { sprawdzPodpisStripe, dzisWarszawa } from "../_lib/stripe.js";
import { nowyKodPozaKartami, dodajMiesiace, PAKIETY } from "../_lib/admin.js";
import { wyslijVoucher } from "../_lib/wysylka.js";

const DO = "michal@michalciemiega.pl";
const OD = "Strona michalciemiega.pl <formularz@michalciemiega.pl>";
const ok = (t = "ok") => new Response(t, { status: 200 });

const zl = (gr) => (gr / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2 }) + " zł";

async function powiadom(env, v, s, wysylka) {
  const wiersze = [
    ["Pakiet", v.pakiet],
    ["Kod", v.kod],
    ["Kwota", zl(s.amount_total) + (s.total_details?.amount_discount ? ` (rabat z kodu: ${zl(s.total_details.amount_discount)})` : "")],
    ["Kupująca", v.kupujaca],
    ["E-mail", v.email],
    ["Imię na voucherze", v.dla || "bez imienia"],
    ["Faktura", v.faktura || "nie (osoba prywatna bez NIP)"],
    ["Data zakupu", v.data_zakupu],
    ["Płatność Stripe", s.payment_intent || s.id],
    ["Voucher do kupującej", wysylka.ok ? "wysłany automatycznie" : "NIE WYSŁANY – wyślij z panelu /admin/"],
  ];
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: OD, to: [DO], reply_to: v.email,
      subject: `Opłacony voucher ${v.pakiet} (${v.kupujaca})${v.faktura ? " – wystaw fakturę" : ""}`,
      text: wiersze.map(([k, w]) => `${k}: ${w}`).join("\n") + (v.faktura ? "\n\nFakturę na firmę wystaw w Betterfly najpóźniej do 15. dnia następnego miesiąca." : "\n\nSprzedaż bez faktury: wpisz ją do ewidencji sprzedaży."),
    }),
  });
}

async function zrealizuj(env, request, s) {
  const istniejacy = await env.DB.prepare("SELECT * FROM vouchery WHERE stripe_sesja = ?").bind(s.id).first();
  if (istniejacy) {
    // Zdarzenie przyszło drugi raz: dosyłamy voucher tylko, jeśli poprzednio się nie udało.
    if (!istniejacy.wyslany_at) {
      const w = await wyslijVoucher(env, request.url, istniejacy);
      if (!w.ok) throw new Error("wysyłka");
    }
    return;
  }
  const m = s.metadata || {};
  const pakiet = PAKIETY.includes(m.pakiet) ? m.pakiet : null;
  const email = s.customer_details?.email || s.customer_email;
  if (!pakiet || !email) throw new Error("brak danych zamówienia");
  const dataZakupu = dzisWarszawa();
  const v = {
    pakiet, email,
    kupujaca: m.kupujaca || s.customer_details?.name || email,
    dla: m.dla || null,
    faktura: m.faktura || null,
    data_zakupu: dataZakupu,
    wazny_do: dodajMiesiace(dataZakupu, 12),
  };
  for (let proba = 0; proba < 5 && !v.kod; proba++) {
    const kod = await nowyKodPozaKartami(env);
    try {
      await env.DB.prepare("INSERT INTO vouchery (kod, pakiet, kupujaca, email, dla, data_zakupu, wazny_do, stripe_sesja, kwota_gr, faktura) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(kod, v.pakiet, v.kupujaca, v.email, v.dla, v.data_zakupu, v.wazny_do, s.id, s.amount_total, v.faktura).run();
      v.kod = kod;
    } catch (e) {
      if (String(e).includes("stripe_sesja")) return; // równoległe drugie zdarzenie już to zrobiło
      if (!String(e).includes("UNIQUE")) throw e;
    }
  }
  if (!v.kod) throw new Error("kod");
  const w = await wyslijVoucher(env, request.url, v);
  await powiadom(env, v, s, w);
}

export async function onRequestPost({ request, env }) {
  const tresc = await request.text();
  if (!(await sprawdzPodpisStripe(env, tresc, request.headers.get("stripe-signature")))) {
    return new Response("zły podpis", { status: 400 });
  }
  const zd = JSON.parse(tresc);
  const s = zd.data?.object;
  const oplacona =
    (zd.type === "checkout.session.completed" && s?.payment_status === "paid") ||
    zd.type === "checkout.session.async_payment_succeeded";
  if (!oplacona) return ok("pominięte");
  try {
    await zrealizuj(env, request, s);
  } catch (e) {
    // 500 sprawia, że Stripe ponowi zdarzenie później.
    return new Response("błąd: " + String(e).slice(0, 200), { status: 500 });
  }
  return ok();
}

export function onRequest() {
  return new Response("Tylko POST od Stripe.", { status: 405 });
}

// Wysyłka gotowego vouchera (PDF) do kupującej. Używa jej panel (/api/admin/vouchery/[kod]/wyslij)
// i webhook Stripe po opłaceniu zamówienia.
import { voucherPdf } from "./voucher-pdf.js";
import { dataSlownie } from "./admin.js";

const OD = "Michał Ciemięga <michal@michalciemiega.pl>";
const KOPIA = "michal@michalciemiega.pl";

export async function pobierzFoto(env, adres) {
  const r = await env.ASSETS.fetch(new URL("/assets/voucher-foto.jpg", adres));
  if (!r.ok || !(r.headers.get("content-type") || "").includes("jpeg")) return null;
  return new Uint8Array(await r.arrayBuffer());
}

export async function zrobPdf(env, adres, v) {
  return voucherPdf({ pakiet: v.pakiet, kod: v.kod, waznyDo: dataSlownie(v.wazny_do), dla: v.dla || "" }, await pobierzFoto(env, adres));
}

export async function wyslijVoucher(env, adres, v) {
  const pdf = await zrobPdf(env, adres, v);
  let bin = ""; for (const b of pdf) bin += String.fromCharCode(b);
  const tekst =
`Dzień dobry,

w załączniku przesyłam voucher na sesję w pakiecie ${v.pakiet}. Kod vouchera to ${v.kod}, a voucher jest ważny do ${dataSlownie(v.wazny_do)}.${v.faktura ? " Fakturę wyślę osobną wiadomością." : ""}

Aby umówić sesję, wystarczy wypełnić formularz na michalciemiega.pl i wpisać w nim kod. Rodzaj sesji i termin osoba obdarowana wybiera sama. Voucher można przekazać innej osobie.

Dziękuję i pozdrawiam
Michał Ciemięga
michalciemiega.pl`;
  const odp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: OD, to: [v.email], bcc: [KOPIA], reply_to: KOPIA,
      subject: `Voucher na sesję – ${v.pakiet}`,
      text: tekst,
      attachments: [{ filename: `voucher-${v.kod}.pdf`, content: btoa(bin) }],
    }),
  });
  if (!odp.ok) return { ok: false, szczegoly: (await odp.text()).slice(0, 300) };
  await env.DB.prepare("UPDATE vouchery SET wyslany_at = datetime('now') WHERE kod = ?").bind(v.kod).run();
  return { ok: true };
}

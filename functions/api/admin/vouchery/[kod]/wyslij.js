import { json } from "../../../../_lib/admin.js";
import { wyslijVoucher } from "../../../../_lib/wysylka.js";

export async function onRequestPost({ request, env, params }) {
  const v = await env.DB.prepare("SELECT * FROM vouchery WHERE kod = ?").bind(params.kod).first();
  if (!v) return json(404, { komunikat: "Nie ma takiego kodu." });
  const w = await wyslijVoucher(env, request.url, v);
  if (!w.ok) return json(502, { komunikat: "Resend nie przyjął wiadomości.", szczegoly: w.szczegoly });
  return json(200, { komunikat: `Voucher wysłany na ${v.email}.` });
}

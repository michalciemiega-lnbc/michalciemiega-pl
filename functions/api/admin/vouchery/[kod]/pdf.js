import { json } from "../../../../_lib/admin.js";
import { zrobPdf } from "../../../../_lib/wysylka.js";

export async function onRequestGet({ request, env, params }) {
  const v = await env.DB.prepare("SELECT * FROM vouchery WHERE kod = ?").bind(params.kod).first();
  if (!v) return json(404, { komunikat: "Nie ma takiego kodu." });
  const pdf = await zrobPdf(env, request.url, v);
  return new Response(pdf, {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="voucher-${v.kod}.pdf"`,
      "cache-control": "no-store",
    },
  });
}

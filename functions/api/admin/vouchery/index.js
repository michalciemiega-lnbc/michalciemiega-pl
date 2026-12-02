import { json, nowyKodPozaKartami, normalizujKod, dodajMiesiace, PAKIETY } from "../../../_lib/admin.js";

const czysc = (v, max = 200) => String(v || "").trim().slice(0, max);

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(
    "SELECT v.*, (k.kod IS NOT NULL) AS z_karty FROM vouchery v LEFT JOIN karty k ON k.kod = v.kod ORDER BY v.utworzony_at DESC"
  ).all();
  const wolne = await env.DB.prepare(
    "SELECT k.kod FROM karty k LEFT JOIN vouchery v ON v.kod = k.kod WHERE v.kod IS NULL ORDER BY k.kod"
  ).all();
  return json(200, { vouchery: results, wolne_karty: wolne.results.map((r) => r.kod) });
}

export async function onRequestPost({ request, env }) {
  const d = await request.json().catch(() => ({}));
  const pakiet = czysc(d.pakiet, 20);
  const kupujaca = czysc(d.kupujaca, 150);
  const email = czysc(d.email, 200);
  const dla = czysc(d.dla, 100);
  const dataZakupu = /^\d{4}-\d{2}-\d{2}$/.test(d.data_zakupu || "") ? d.data_zakupu : new Date().toISOString().slice(0, 10);
  if (!PAKIETY.includes(pakiet) || !kupujaca || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json(400, { komunikat: "Uzupełnij pakiet, kupującą i poprawny e-mail." });
  }
  const waznyDo = dodajMiesiace(dataZakupu, 12);
  const wstaw = (kod) => env.DB.prepare("INSERT INTO vouchery (kod, pakiet, kupujaca, email, dla, data_zakupu, wazny_do) VALUES (?,?,?,?,?,?,?)")
    .bind(kod, pakiet, kupujaca, email, dla || null, dataZakupu, waznyDo).run();

  // Voucher na karcie PVC: kod jest już wydrukowany na karcie.
  if (czysc(d.kod_karty)) {
    const kod = normalizujKod(d.kod_karty);
    const karta = kod && (await env.DB.prepare("SELECT 1 FROM karty WHERE kod = ?").bind(kod).first());
    if (!karta) return json(400, { komunikat: "Nie ma karty z takim kodem. Sprawdź kod na odwrocie karty." });
    try {
      await wstaw(kod);
      return json(200, { kod });
    } catch (e) {
      if (String(e).includes("UNIQUE")) return json(409, { komunikat: `Karta ${kod} jest już przypisana do innego vouchera.` });
      throw e;
    }
  }

  for (let proba = 0; proba < 5; proba++) {
    const kod = await nowyKodPozaKartami(env);
    try {
      await wstaw(kod);
      return json(200, { kod });
    } catch (e) {
      if (!String(e).includes("UNIQUE")) throw e;
    }
  }
  return json(500, { komunikat: "Nie udało się nadać kodu." });
}

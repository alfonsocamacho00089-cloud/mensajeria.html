import https from "node:https";

const BCV_URL = "https://www.bcv.org.ve/tasas-informativas-sistema-bancario";
const GITHUB_PROXIMA =
  "https://raw.githubusercontent.com/alfonsocamacho00089-cloud/BcvEuroapp.py/main/Bcveuro_proxima.json";
const GITHUB_VIGENTE =
  "https://raw.githubusercontent.com/alfonsocamacho00089-cloud/BcvEuroapp.py/main/Bcveuro_vigente.json";

const agent = new https.Agent({ rejectUnauthorized: false });

function limpiarTasa(texto) {
  if (!texto) return null;
  const limpio = texto.replace(/<[^>]+>/g, "").replace(/\./g, "").replace(",", ".").trim();
  const num = parseFloat(limpio);
  return Number.isFinite(num) && num > 0 ? num.toFixed(2) : null;
}

function parsearFechaAISO(fechaStr) {
  if (!fechaStr || typeof fechaStr !== "string") return null;
  // Soporta DD-MM-YYYY o DD/MM/YYYY
  const m = fechaStr.trim().match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function fechaCaracasISO(offsetDias = 0) {
  const base = new Date(Date.now() + offsetDias * 86400000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(base);

  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  return `${y}-${m}-${d}`;
}

function extraerTasasHTML(html) {
  const dolarMatch = html.match(/id=["']dolar["'][\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/i);
  const euroMatch = html.match(/id=["']euro["'][\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/i);
  const fechaMatch = html.match(/class=["'][^"']*date-display-single[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

  const precio_dolar = limpiarTasa(dolarMatch?.[1]);
  const precio_euro = limpiarTasa(euroMatch?.[1]);
  const fecha = fechaMatch ? fechaMatch[1].replace(/<[^>]+>/g, "").trim() : null;

  if (!precio_dolar || !precio_euro) return null;
  return { precio_dolar, precio_euro, fecha: fecha || "Fecha no encontrada" };
}

async function fetchGitHubRespaldo() {
  const [resP, resV] = await Promise.all([
    fetch(`${GITHUB_PROXIMA}?t=${Date.now()}`, { cache: "no-store" }),
    fetch(`${GITHUB_VIGENTE}?t=${Date.now()}`, { cache: "no-store" })
  ]);
  const dataP = resP.ok ? await resP.json() : null;
  const dataV = resV.ok ? await resV.json() : null;
  const itemP = Array.isArray(dataP) ? dataP[0] : null;
  const itemV = Array.isArray(dataV) ? dataV[0] : null;
  return { itemP, itemV };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Cache-Control", "s-maxage=300, stale-while-revalidate=120");

  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    const resp = await fetch(BCV_URL, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      },
      agent
    });

    if (!resp.ok) throw new Error(`BCV HTTP ${resp.status}`);
    const html = await resp.text();
    const actual = extraerTasasHTML(html);
    if (!actual) throw new Error("No se pudieron parsear dólar/euro del HTML");

    const { itemP, itemV } = await fetchGitHubRespaldo();

    const hoyISO = fechaCaracasISO(0);
    const fechaActualISO = parsearFechaAISO(actual.fecha);
    const estadoActual = fechaActualISO && fechaActualISO > hoyISO ? "proxima" : "vigente";

    const items = [];

    if (estadoActual === "proxima") {
      items.push({
        banco: "BCV Oficial",
        precio_dolar: actual.precio_dolar,
        precio_euro: actual.precio_euro,
        fecha: actual.fecha,
        estado: "proxima",
        fuente: "vercel-bcv"
      });

      const vigenteRef = itemV || itemP;
      if (vigenteRef) {
        items.push({
          banco: "BCV Oficial",
          precio_dolar: vigenteRef.precio_dolar,
          precio_euro: vigenteRef.precio_euro,
          fecha: vigenteRef.fecha,
          estado: "vigente",
          fuente: "github-respaldo"
        });
      }
    } else {
      items.push({
        banco: "BCV Oficial",
        precio_dolar: actual.precio_dolar,
        precio_euro: actual.precio_euro,
        fecha: actual.fecha,
        estado: "vigente",
        fuente: "vercel-bcv"
      });

      const proxISO = itemP ? parsearFechaAISO(itemP.fecha) : null;
      if (itemP && proxISO && fechaActualISO && proxISO > fechaActualISO) {
        items.push({
          banco: "BCV Oficial",
          precio_dolar: itemP.precio_dolar,
          precio_euro: itemP.precio_euro,
          fecha: itemP.fecha,
          estado: "proxima",
          fuente: "github-respaldo"
        });
      }
    }

    return res.status(200).json(items);
  } catch (err) {
    try {
      const { itemP, itemV } = await fetchGitHubRespaldo();
      const fallback = [];
      if (itemV) fallback.push({ ...itemV, estado: "vigente", fuente: "github-fallback" });
      if (itemP) fallback.push({ ...itemP, estado: "proxima", fuente: "github-fallback" });
      if (fallback.length) return res.status(200).json(fallback);
    } catch (_) {}

    return res.status(502).json({ error: "Error consultando BCV", detalle: err.message });
  }
}

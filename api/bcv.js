import https from "node:https";

const BCV_URL = "https://www.bcv.org.ve/tasas-informativas-sistema-bancario";
const GITHUB_MAIN =
  "https://raw.githubusercontent.com/alfonsocamacho00089-cloud/BcvEuroapp.py/main/Bcveuro.json";
const GITHUB_PROXIMA =
  "https://raw.githubusercontent.com/alfonsocamacho00089-cloud/BcvEuroapp.py/main/Bcveuro_proxima.json";
const GITHUB_VIGENTE =
  "https://raw.githubusercontent.com/alfonsocamacho00089-cloud/BcvEuroapp.py/main/Bcveuro_vigente.json";

function limpiarTasa(texto) {
  if (!texto) return null;
  const limpio = texto.replace(/<[^>]+>/g, "").replace(/\./g, "").replace(",", ".").trim();
  const num = parseFloat(limpio);
  return Number.isFinite(num) && num > 0 ? num.toFixed(2) : null;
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

function fetchBCVHtml(url, timeoutMs = 12000, saltos = 0) {
  return new Promise((resolve, reject) => {
    if (saltos > 4) return reject(new Error("Demasiadas redirecciones BCV"));

    const req = https.get(
      url,
      {
        rejectUnauthorized: false,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          const nextUrl = new URL(res.headers.location, url).toString();
          res.resume();
          return resolve(fetchBCVHtml(nextUrl, timeoutMs, saltos + 1));
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`BCV HTTP ${res.statusCode}`));
        }
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => resolve(raw));
      }
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error("BCV timeout")));
    req.on("error", reject);
  });
}

async function fetchGitHubRespaldo() {
  const [resP, resV] = await Promise.all([
    fetch(`${GITHUB_PROXIMA}?t=${Date.now()}`, { cache: "no-store" }),
    fetch(`${GITHUB_VIGENTE}?t=${Date.now()}`, { cache: "no-store" })
  ]);
  let itemP = resP.ok ? (await resP.json())?.[0] || null : null;
  let itemV = resV.ok ? (await resV.json())?.[0] || null : null;

  if (!itemP || !itemV) {
    const resMain = await fetch(`${GITHUB_MAIN}?t=${Date.now()}`, { cache: "no-store" });
    if (resMain.ok) {
      const arr = await resMain.json();
      if (Array.isArray(arr)) {
        itemP = itemP || arr.find((x) => x.estado === "proxima") || null;
        itemV = itemV || arr.find((x) => x.estado === "vigente") || null;
      }
    }
  }

  return { itemP, itemV };
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Cache-Control", "s-maxage=900, stale-while-revalidate=300");

  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    const html = await fetchBCVHtml(BCV_URL);
    const actual = extraerTasasHTML(html);
    if (!actual) throw new Error("No se pudieron parsear dólar/euro del HTML");

    const { itemP, itemV } = await fetchGitHubRespaldo();
    const fechaActual = String(actual.fecha || "").trim();
    const vigenteDistinta = [itemV, itemP].find(
      (x) => x?.fecha && String(x.fecha).trim() !== fechaActual
    );

    

const payload = [
      {
        banco: "BCV Oficial",
        precio_dolar: actual.precio_dolar,
        precio_euro: actual.precio_euro,
        fecha: actual.fecha,
        estado: "proxima",
        fuente: "vercel-bcv"
      }
    ];

    if (vigenteDistinta) {
      payload.push({
        banco: "BCV Oficial",
        precio_dolar: vigenteDistinta.precio_dolar,
        precio_euro: vigenteDistinta.precio_euro,
        fecha: vigenteDistinta.fecha,
        estado: "vigente",
        fuente: "github-respaldo"
      });
    }

    return res.status(200).json(payload);
  } catch (err) {
    const codigo = err?.cause?.code || err?.code || null;
    const motivo = err?.message || "Error desconocido";

    try {
      const { itemP, itemV } = await fetchGitHubRespaldo();
      const fallback = [itemP, itemV].filter(Boolean).map((x) => ({
        ...x,
        fuente: "github-fallback",
        motivo_bcv: motivo,
        codigo_bcv: codigo
      }));
      if (fallback.length) return res.status(200).json(fallback);
    } catch (_) {}

    return res.status(502).json({ error: "Error consultando BCV", detalle: motivo, codigo });
  }
}

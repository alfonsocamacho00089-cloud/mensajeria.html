import https from "node:https";

function descargarHTMLBCV(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        rejectUnauthorized: false,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml"
        }
      },
      (resp) => {
        if (resp.statusCode >= 300 && resp.statusCode < 400 && resp.headers.location) {
          const nextUrl = new URL(resp.headers.location, url).toString();
          resp.resume();
          return resolve(descargarHTMLBCV(nextUrl, timeoutMs));
        }
        if (resp.statusCode !== 200) {
          resp.resume();
          return reject(new Error(`BCV HTTP ${resp.statusCode}`));
        }
        let raw = "";
        resp.setEncoding("utf8");
        resp.on("data", (chunk) => (raw += chunk));
        resp.on("end", () => resolve(raw));
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error("Timeout BCV"));
    });
    req.on("error", reject);
  });
}

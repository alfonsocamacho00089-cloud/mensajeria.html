export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=30");

    if (req.method === "OPTIONS") return res.status(200).end();

    const headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Origin": "https://p2p.binance.com",
        "Referer": "https://p2p.binance.com/"
    };

    const payTypes = [
        "Banesco", "Mercantil", "Provincial", "BancoDeVenezuela",
        "BNC", "Bancamiga", "PagoMovil", "TransferenciaBancaria",
        "Banplus", "Bancaribe"
    ];

    async function fetchTramo(tradeType) {
        const resp = await fetch("https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search", {
            method: "POST",
            headers,
            body: JSON.stringify({
                asset: "USDT",
                fiat: "VES",
                merchantCheck: true,
                page: 1,
                payTypes,
                publisherType: "merchant",
                rows: 20,
                tradeType,
                transAmount: ""
            })
        });

        if (!resp.ok) throw new Error(`Binance ${tradeType} HTTP ${resp.status}`);
        const json = await resp.json();
        const precios = (json?.data || [])
            .map(item => parseFloat(item?.adv?.price))
            .filter(n => !isNaN(n) && n > 0);

        if (!precios.length) return { primeros_5: 0, ultimos_5: 0, promedio: 0 };

        const primeros5 = precios.slice(0, 5);
        const ultimos5 = precios.slice(-5);
        const combinados = [...primeros5, ...ultimos5];
        const avg = arr => Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2));

        return {
            primeros_5: avg(primeros5),
            ultimos_5: avg(ultimos5),
            promedio: avg(combinados)
        };
    }

    try {
        const [compras_buy, ventas_sell] = await Promise.all([
            fetchTramo("BUY"),
            fetchTramo("SELL")
        ]);

        let yadio = null;
        try {
            const yResp = await fetch("https://api.yadio.io/json/VES", { headers });
            if (yResp.ok) {
                const yJson = await yResp.json();
                const rate = yJson?.USD?.rate;
                if (rate) yadio = { title: "Yadio API", price: Number(rate) };
            }
        } catch (_) {}
if (!compras_buy.promedio && !ventas_sell.promedio) {
            throw new Error("Binance devolvió tasas en 0");
}
        return res.status(200).json({
            binance_p2p: { compras_buy, ventas_sell },
            ...(yadio ? { yadio } : {}),
            actualizado_en: new Date().toISOString()
        });
    } catch (err) {
        return res.status(502).json({ error: "Error P2P en Vercel", detalle: err.message });
    }
}

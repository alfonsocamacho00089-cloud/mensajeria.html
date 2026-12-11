export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    // Vercel guarda la respuesta en caché 60 segundos para no saturar Binance
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=30");

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    async function consultarBinance(tradeType) {
        const response = await fetch("https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0"
            },
            body: JSON.stringify({
                fiat: "VES",
                page: 1,
                rows: 10,
                tradeType: tradeType, // "BUY" o "SELL"
                asset: "USDT",
                countries: [],
                proMerchantAds: false,
                shieldMerchantAds: false,
                filterType: "all",
                periods: [],
                additionalKycVerifyFilter: 0,
                publisherType: "merchant"
            })
        });

        const data = await response.json();
        const anuncios = Array.isArray(data?.data) ? data.data : [];

        // Filtrar precios válidos y sacar promedio (saltando el primero si quieres evitar anuncios gancho)
        const precios = anuncios
            .map(item => parseFloat(item?.adv?.price))
            .filter(n => !isNaN(n) && n > 0)
            .slice(1, 6);

        if (precios.length === 0) return 0;
        const suma = precios.reduce((acc, val) => acc + val, 0);
        return parseFloat((suma / precios.length).toFixed(2));
    }

    try {
        const [buyPromedio, sellPromedio] = await Promise.all([
            consultarBinance("BUY"),
            consultarBinance("SELL")
        ]);

        if (!buyPromedio && !sellPromedio) {
            throw new Error("Sin datos de Binance P2P");
        }

        // Devuelve exactamente la misma estructura que ya lee tu app
        return res.status(200).json({
            binance_p2p: {
                compras_buy: { promedio: buyPromedio },
                ventas_sell: { promedio: sellPromedio }
            },
            actualizado_en: new Date().toISOString()
        });
    } catch (error) {
        return res.status(502).json({
            error: "No se pudo consultar Binance P2P",
            detalle: error.message
        });
    }
}

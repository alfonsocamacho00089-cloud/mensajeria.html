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

    const avg = arr => Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2));

    function resumirPrecios(precios) {
        if (!precios.length) return { primeros_5: 0, ultimos_5: 0, promedio: 0 };
        const primeros5 = precios.slice(0, 5);
        const ultimos5 = precios.slice(-5);
        return {
            primeros_5: avg(primeros5),
            ultimos_5: avg(ultimos5),
            promedio: avg([...primeros5, ...ultimos5])
        };
    }

    async function fetchBinanceTramo(tradeType) {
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
            .filter(n => Number.isFinite(n) && n > 0);

        return resumirPrecios(precios);
    }

    async function fetchBybitBuy() {
        const resp = await fetch("https://api2.bybit.com/fiat/otc/item/online", {
            method: "POST",
            headers: {
                "User-Agent": headers["User-Agent"],
                "Accept": "application/json",
                "Content-Type": "application/json",
                "Origin": "https://www.bybit.com",
                "Referer": "https://www.bybit.com/"
            },
            body: JSON.stringify({
                userId: "",
                tokenId: "USDT",
                currencyId: "VES",
                payment: [],
                side: "1", // 1 = BUY en Bybit P2P
                size: "20",
                page: "1",
                authMaker: false,
                canTrade: false
            })
        });

        if (!resp.ok) throw new Error(`Bybit HTTP ${resp.status}`);
        const json = await resp.json();
        const items = json?.result?.items || [];
        const precios = items
            .map(item => parseFloat(item?.price))
            .filter(n => Number.isFinite(n) && n > 0);

        const stats = resumirPrecios(precios);
        return {
            title: "Bybit P2P Buy",
            price: stats.promedio,
            ...stats
        };
    }

    try {
        const [compras_buy, ventas_sell, bybitRes, yadioRes] = await Promise.all([
            fetchBinanceTramo("BUY"),
            fetchBinanceTramo("SELL"),
            fetchBybitBuy().catch(() => null),
            fetch("https://api.yadio.io/json/VES", { headers })
                .then(r => (r.ok ? r.json() : null))
                .catch(() => null)
        ]);

        let yadio = null;
        const yRate = yadioRes?.USD?.rate;
        if (yRate && Number.isFinite(Number(yRate))) {
            yadio = { title: "Yadio API", price: Number(Number(yRate).toFixed(2)) };
        }

        if (!compras_buy.promedio && !ventas_sell.promedio && !bybitRes?.price && !yadio?.price) {
            throw new Error("Todas las fuentes devolvieron tasas en 0");
        }

        const ahoraIso = new Date().toISOString();

        return res.status(200).json({
            binance_p2p: { compras_buy, ventas_sell },
            bybit_buy: bybitRes || { title: "Bybit P2P Buy", price: 0, primeros_5: 0, ultimos_5: 0, promedio: 0 },
            ...(yadio ? { yadio } : {}),
            actualizado_en: ahoraIso
        });
    } catch (err) {
        return res.status(502).json({ error: "Error P2P en Vercel", detalle: err.message });
    }
            }

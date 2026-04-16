const express = require("express");
const axios = require("axios");
const fs = require("fs");
const app = express();

app.use(express.raw({ type: "*/*" }));

// Load cookies from JSON
function loadCookiesFromJson() {
    const file = __dirname + "/cookie.json";
    let cookies = [];

    if (fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, "utf-8"));

        if (Array.isArray(data)) {
            data.forEach(cookie => {
                let isExpired = false;

                if (cookie.expirationDate && cookie.expirationDate > 0) {
                    if (cookie.expirationDate < Date.now() / 1000) {
                        isExpired = true;
                    }
                }

                if (!isExpired && cookie.name && cookie.value) {
                    cookies.push(`${cookie.name}=${cookie.value}`);
                }
            });
        }
    }

    return cookies;
}

// Load cookies from txt
function loadCookiesFromTxt() {
    const file = __dirname + "/cookie.txt";
    let cookies = [];

    if (fs.existsSync(file)) {
        const lines = fs.readFileSync(file, "utf-8").split("\n");

        lines.forEach(line => {
            if (!line || line.startsWith("#")) return;

            const parts = line.split("\t");
            if (parts.length >= 7) {
                const domain = parts[0];
                const expiration = parseInt(parts[4]);
                const name = parts[5];
                const value = parts[6];

                if (
                    domain.includes("answerthepublic.com") &&
                    (expiration === 0 || expiration > Date.now() / 1000)
                ) {
                    cookies.push(`${name}=${value}`);
                }
            }
        });
    }

    return cookies;
}

app.all("*", async (req, res) => {
    try {
        let requestUri = req.originalUrl;

        let targetDomain = "answerthepublic.com";

        if (requestUri.startsWith("/cdn-proxy")) {
            targetDomain = "atp-cdn.neilpatelapi.com";
            requestUri = requestUri.replace("/cdn-proxy", "") || "/";
        }

        const targetUrl = `https://${targetDomain}${requestUri}`;

        // Headers forwarding
        let headers = {};

        const allowedHeaders = [
            "accept", "accept-language", "cache-control",
            "content-type", "origin", "referer", "user-agent"
        ];

        allowedHeaders.forEach(h => {
            if (req.headers[h]) {
                headers[h] = req.headers[h];
            }
        });

        // Rewrite referer/origin
        if (headers["referer"]) {
            headers["referer"] = headers["referer"]
                .replace(req.headers.host, targetDomain);
        }

        if (headers["origin"]) {
            headers["origin"] = headers["origin"]
                .replace(req.headers.host, targetDomain);
        }

        // Cookies
        let cookies = [
            ...loadCookiesFromTxt(),
            ...loadCookiesFromJson()
        ];

        if (cookies.length) {
            headers["cookie"] = cookies.join("; ");
        }

        headers["host"] = targetDomain;

        // Request
        const response = await axios({
            url: targetUrl,
            method: req.method,
            headers: headers,
            data: req.body,
            responseType: "arraybuffer",
            maxRedirects: 5,
            validateStatus: () => true,
        });

        // Set headers back
        Object.entries(response.headers).forEach(([key, value]) => {
            if (![
                "content-length",
                "transfer-encoding",
                "content-encoding"
            ].includes(key.toLowerCase())) {
                res.setHeader(key, value);
            }
        });

        res.setHeader("Access-Control-Allow-Origin", "*");

        let body = response.data;

        const contentType = response.headers["content-type"] || "";

        if (
            contentType.includes("text") ||
            contentType.includes("json") ||
            contentType.includes("javascript")
        ) {
            let text = body.toString();

            const host = req.headers.host;
            const protocol = host.includes("localhost") ? "http" : "https";

            text = text
                .replace(/answerthepublic\.com/g, host)
                .replace(/atp-cdn\.neilpatelapi\.com/g, `${host}/cdn-proxy`);

            body = text;
        }

        res.status(response.status).send(body);

    } catch (err) {
        console.error(err.message);
        res.status(502).json({
            error: "Proxy Error",
            message: err.message
        });
    }
});

app.listen(3000, () => {
    console.log("Proxy running on http://localhost:3000");
});

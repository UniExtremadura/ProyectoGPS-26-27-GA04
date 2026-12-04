// Generador de tráfico para el dashboard de Grafana (Práctica 5 · GPS · Centinela).
//
// Abre Centinela en un navegador real (Edge o Chrome ya instalados), navega por las páginas y
// realiza operaciones de negocio durante unos minutos. Faro, desde el navegador, envía los datos
// a Grafana Cloud. También arranca un servidor estático sobre ../src si no hay ninguno en el puerto.
//
// Uso (desde la carpeta scripts/):
//   npm install
//   node generar-trafico.mjs                       # 10 minutos, un ciclo cada ~20 s
//   node generar-trafico.mjs --minutos 30 --ritmo 15
//   node generar-trafico.mjs --ver                 # muestra la ventana del navegador
//   node generar-trafico.mjs --url http://localhost:8000   (por defecto)

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { crearSolicitudAleatoria, cancelarUnaPropia, gestionarAlmacen, operacionesPiezas } from "./acciones-pagina.mjs";

// ---------- Argumentos ----------
const args = process.argv.slice(2);
function opcion(nombre, porDefecto) {
    const i = args.indexOf("--" + nombre);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : porDefecto;
}
const MINUTOS = Number(opcion("minutos", "10"));
const RITMO_S = Number(opcion("ritmo", "20"));
const BASE = opcion("url", "http://localhost:8000").replace(/\/$/, "");
const VER = args.includes("--ver");
const aqui = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(aqui, opcion("src", "../src"));

if (!Number.isFinite(MINUTOS) || MINUTOS < 0 || !Number.isFinite(RITMO_S) || RITMO_S < 1) {
    console.error("Argumentos no válidos: --minutos debe ser >= 0 y --ritmo >= 1.");
    process.exit(1);
}

const log = (m) => console.log(`[${new Date().toLocaleTimeString("es-ES")}] ${m}`);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const alea = (min, max) => min + Math.random() * (max - min);

// ---------- Servidor estático (solo si no hay uno ya) ----------
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

function arrancarServidor() {
    const url = new URL(BASE);
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) { return Promise.resolve(null); }
    return new Promise((resolve) => {
        const srv = http.createServer((req, res) => {
            const ruta = decodeURIComponent(new URL(req.url, BASE).pathname);
            const fichero = path.resolve(SRC, "." + (ruta === "/" ? "/index.html" : ruta));
            if (!fichero.startsWith(SRC + path.sep) && fichero !== SRC) { res.writeHead(403).end("Prohibido"); return; }
            fs.readFile(fichero, (err, data) => {
                if (err) { res.writeHead(404).end("No encontrado"); return; }
                res.writeHead(200, { "Content-Type": MIME[path.extname(fichero)] || "application/octet-stream" }).end(data);
            });
        });
        srv.once("error", (e) => {
            if (e.code === "EADDRINUSE") { log(`Ya hay un servidor en ${BASE}; lo reutilizo.`); resolve(null); }
            else { console.error("No se pudo arrancar el servidor:", e.message); process.exit(1); }
        });
        srv.listen(Number(url.port) || 80, "127.0.0.1", () => { log(`Sirviendo ${SRC} en ${BASE}`); resolve(srv); });
    });
}

// ---------- Navegador ----------
async function abrirNavegador() {
    const intentos = [{ channel: "msedge" }, { channel: "chrome" }, {}];
    for (const extra of intentos) {
        try { return await chromium.launch({ headless: !VER, ...extra }); } catch (e) { /* probar el siguiente */ }
    }
    console.error("\nNo he encontrado un navegador. Instala Microsoft Edge o Google Chrome,");
    console.error("o ejecuta:  npx playwright-core install chromium\n");
    process.exit(1);
}

async function ir(page, fichero) {
    await page.goto(`${BASE}/${fichero}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500); // deja cargar el SDK de Faro y que se vacíe su cola
}

// ---------- Un ciclo = una "sesión corta" de uso ----------
async function ciclo(page, n, totales) {
    const pausa = () => page.waitForTimeout(alea(800, 2500));
    log(`Ciclo ${n}: navegación y operaciones`);

    await ir(page, "index.html"); await pausa();
    await ir(page, "catalogo.html"); await pausa();

    await ir(page, "solicitar.html");
    if (Math.random() < 0.3) {
        await page.evaluate(crearSolicitudAleatoria, true);               // solicitud sin tarea
        totales.rechazos++;
        await pausa();
    }
    const nueva = await page.evaluate(crearSolicitudAleatoria, false);
    if (nueva.exito) { totales.solicitudes++; }
    if (Math.random() < 0.4) {
        const otra = await page.evaluate(crearSolicitudAleatoria, false);
        if (otra.exito) { totales.solicitudes++; }
    }
    await pausa();

    await ir(page, "mis-solicitudes.html");
    if (Math.random() < 0.2) { await page.evaluate(cancelarUnaPropia); }
    await pausa();

    if (Math.random() < 0.4) { await ir(page, "historico.html?codigo=P-001"); await pausa(); }

    await ir(page, "almacen.html");
    const gestion = await page.evaluate(gestionarAlmacen);
    totales.entregas += gestion.entregadas;
    if (Math.random() < 0.3) { await pausa(); await page.evaluate(operacionesPiezas); }

    await page.waitForTimeout(2500); // margen para que Faro envíe el último lote
    log(`Ciclo ${n} listo → aceptadas ${gestion.aceptadas}, rechazadas ${gestion.rechazadas}, entregadas ${gestion.entregadas}`);
}

// ---------- Programa principal ----------
const servidor = await arrancarServidor();
const navegador = await abrirNavegador();
const contexto = await navegador.newContext({ viewport: { width: 1280, height: 720 }, locale: "es-ES" });
const page = await contexto.newPage();
page.on("pageerror", (e) => log(`Error JS en la página: ${e.message}`));

const totales = { ciclos: 0, solicitudes: 0, entregas: 0, rechazos: 0 };
const fin = Date.now() + MINUTOS * 60_000;
log(`Generando tráfico durante ${MINUTOS} min (un ciclo cada ~${RITMO_S} s). Ctrl+C para parar.`);

let parar = false;
process.on("SIGINT", () => { parar = true; log("Parando tras el ciclo actual…"); });

do {
    totales.ciclos++;
    try { await ciclo(page, totales.ciclos, totales); }
    catch (e) { log(`Ciclo ${totales.ciclos} con error: ${e.message}`); }
    if (parar || Date.now() >= fin) { break; }
    await dormir(alea(RITMO_S * 0.7, RITMO_S * 1.3) * 1000);
} while (!parar && Date.now() < fin);

await page.waitForTimeout(2000);
await navegador.close();
if (servidor) { servidor.close(); }
log(`Terminado: ${totales.ciclos} ciclos, ${totales.solicitudes} solicitudes creadas, ${totales.entregas} entregas, ${totales.rechazos} solicitudes inválidas provocadas.`);

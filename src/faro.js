// === Observabilidad con Grafana Faro (Práctica 5 · GPS) ===
// Envía a Grafana Cloud (Frontend Observability) las visitas, errores, rendimiento web
// y los eventos de negocio de Centinela. La URL del colector NO es un secreto: va en el
// frontend y se protege con la lista de orígenes permitidos (CORS) de la aplicación en Grafana.
// Importante: servir la web por http://localhost (p. ej. `python -m http.server 8000` dentro de src/),
// no abrir los HTML con doble clic (file://), porque el colector rechazaría el origen.
(function () {
    "use strict";

    var FARO_URL = "https://faro-collector-prod-eu-west-8.aws-eu-west-3-0.grafana.net/collect/7d13c58cb6ea44957154b4092233dec8";
    var SDK_URL = "https://cdn.jsdelivr.net/npm/@grafana/faro-web-sdk@2.14.0/dist/bundle/faro-web-sdk.iife.js";
    var MAX_COLA = 50;

    var faroInst = null;
    var cola = [];

    function enviar(nombre, atributos) {
        try {
            // skipDedupe: Faro descarta por defecto un evento idéntico al anterior; aquí cada
            // ocurrencia cuenta (dos recargas o dos rechazos seguidos deben contarse dos veces).
            faroInst.api.pushEvent(nombre, atributos, undefined, { skipDedupe: true });
        } catch (e) {
            // La observabilidad nunca debe romper la aplicación.
        }
    }

    // Faro solo admite atributos de tipo texto.
    function registrarEvento(nombre, atributos) {
        var attrs = {};
        Object.keys(atributos || {}).forEach(function (k) {
            if (atributos[k] !== undefined && atributos[k] !== null) {
                attrs[k] = String(atributos[k]);
            }
        });
        if (faroInst) {
            enviar(nombre, attrs);
        } else if (cola.length < MAX_COLA) {
            cola.push([nombre, attrs]); // el SDK carga de forma asíncrona
        }
    }
    window.registrarEvento = registrarEvento;

    function iniciarFaro() {
        var sdk = window.GrafanaFaroWebSdk;
        if (!sdk || typeof sdk.initializeFaro !== "function") {
            return;
        }
        var cfg = {
            url: FARO_URL,
            app: { name: "centinela-frontend", version: "1.0.0", environment: "practica" }
        };
        if (typeof sdk.getWebInstrumentations === "function") {
            cfg.instrumentations = sdk.getWebInstrumentations();
        }
        try {
            faroInst = sdk.initializeFaro(cfg) || sdk.faro || null;
        } catch (e) {
            faroInst = null;
            return;
        }
        cola.forEach(function (item) { enviar(item[0], item[1]); });
        cola = [];
    }

    var script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = iniciarFaro;
    document.head.appendChild(script);

    // --- Eventos de negocio -------------------------------------------------------------
    // Se envuelven las funciones de app.js (sin modificarlas) cuando la página ya cargó.
    // Cada operación correcta genera su evento; las que devuelven { exito: false } generan
    // "operacion_rechazada" (validaciones fallidas, stock insuficiente, estado no permitido…).
    var OPERACIONES = {
        crearSolicitud: function (args, res) {
            var d = args[0] || {};
            return { evento: "solicitud_creada", attrs: { pieza: d.pieza, cantidad: d.cantidad, solicitud_id: res.solicitud && res.solicitud.id } };
        },
        aceptarSolicitud: function (args) {
            return { evento: "solicitud_aceptada", attrs: { solicitud_id: args[0] } };
        },
        rechazarSolicitud: function (args) {
            return { evento: "solicitud_rechazada", attrs: { solicitud_id: args[0] } };
        },
        entregarSolicitud: function (args) {
            return { evento: "solicitud_entregada", attrs: { solicitud_id: args[0] } };
        },
        cancelarSolicitud: function (args) {
            return { evento: "solicitud_cancelada", attrs: { solicitud_id: args[0] } };
        },
        crearPieza: function (args, res) {
            var d = args[0] || {};
            return { evento: "pieza_creada", attrs: { codigo: res.pieza && res.pieza.codigo, categoria: d.categoria } };
        },
        ajustarStock: function (args) {
            return { evento: "stock_ajustado", attrs: { codigo: args[0] } };
        }
    };

    function instrumentarOperaciones() {
        Object.keys(OPERACIONES).forEach(function (nombre) {
            var original = window[nombre];
            if (typeof original !== "function") {
                return;
            }
            window[nombre] = function () {
                var res = original.apply(this, arguments);
                try {
                    if (res && res.exito === false) {
                        registrarEvento("operacion_rechazada", { operacion: nombre });
                    } else if (res && res.exito === true) {
                        var info = OPERACIONES[nombre](arguments, res);
                        registrarEvento(info.evento, info.attrs);
                    }
                } catch (e) {
                    // Ignorar: no afectar a la aplicación.
                }
                return res;
            };
        });
    }

    document.addEventListener("DOMContentLoaded", function () {
        var pagina = (location.pathname.split("/").pop() || "index.html");
        registrarEvento("pagina_vista", { pagina: pagina });
        instrumentarOperaciones();
    });
})();

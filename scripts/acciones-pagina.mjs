// Funciones que se EJECUTAN DENTRO DE LA PÁGINA (las serializa Playwright con page.evaluate),
// por eso deben ser autocontenidas: solo usan funciones globales de app.js (obtenerPiezas,
// crearSolicitud, aceptarSolicitud…) y no variables de este módulo. Como faro.js envuelve esas
// funciones, cada operación genera su evento de negocio en Grafana igual que si la hiciera una persona.

export function crearSolicitudAleatoria(invalida) {
    const piezas = obtenerPiezas().filter(function (p) { return p.stock > 0; });
    const pieza = piezas.length ? piezas[Math.floor(Math.random() * piezas.length)] : { codigo: "P-001" };
    const tareas = [
        "OT-2026-101 Revisión preventiva compresor",
        "OT-2026-117 Cambio de rodamiento línea 2",
        "OT-2026-124 Sustitución de filtro hidráulico",
        "OT-2026-131 Calibración de sensores",
        "OT-2026-140 Mantenimiento de bomba auxiliar"
    ];
    const datos = invalida
        ? { pieza: pieza.codigo, cantidad: 1, tarea: "" }                       // provoca operacion_rechazada
        : { pieza: pieza.codigo, cantidad: 1 + Math.floor(Math.random() * 3), tarea: tareas[Math.floor(Math.random() * tareas.length)] };
    const res = crearSolicitud(datos);
    return { exito: res.exito, id: res.solicitud ? res.solicitud.id : null };
}

export function cancelarUnaPropia() {
    const yo = (typeof USUARIO_ACTUAL !== "undefined") ? USUARIO_ACTUAL : "Adolfo Lozano";
    const propia = obtenerSolicitudes().find(function (s) { return s.solicitante === yo && s.estado === "Pendiente"; });
    if (!propia) { return { exito: false, id: null }; }
    const res = cancelarSolicitud(propia.id, yo);
    return { exito: res.exito, id: propia.id };
}

export function gestionarAlmacen() {
    const r = { aceptadas: 0, rechazadas: 0, entregadas: 0, fallidas: 0 };
    obtenerSolicitudes().filter(function (s) { return s.estado === "Pendiente"; }).slice(0, 5).forEach(function (s) {
        if (Math.random() < 0.25) {
            const x = rechazarSolicitud(s.id, "No hay disponibilidad comprometida esta semana");
            if (x.exito) { r.rechazadas++; } else { r.fallidas++; }
        } else {
            const x = aceptarSolicitud(s.id);
            if (x.exito) { r.aceptadas++; } else { r.fallidas++; }
        }
    });
    obtenerSolicitudes().filter(function (s) { return s.estado === "Aceptada"; }).slice(0, 5).forEach(function (s) {
        if (Math.random() < 0.8) {
            const x = entregarSolicitud(s.id);               // puede fallar por stock insuficiente: es un caso real
            if (x.exito) { r.entregadas++; } else { r.fallidas++; }
        }
    });
    return r;
}

export function operacionesPiezas() {
    const codigo = "P-" + (900 + Math.floor(Math.random() * 99));
    const categorias = ["Mecánica", "Hidráulica", "Eléctrica", "Consumibles"];
    const alta = crearPieza({
        codigo: codigo,
        nombre: "Pieza de prueba " + codigo,
        categoria: categorias[Math.floor(Math.random() * categorias.length)],
        stock: String(1 + Math.floor(Math.random() * 20))
    });
    const ajuste = alta.exito ? ajustarStock(codigo, String(5 + Math.floor(Math.random() * 30))) : { exito: false };
    const ajusteInvalido = ajustarStock(codigo, "-1");        // provoca operacion_rechazada
    return { alta: alta.exito, ajuste: ajuste.exito, ajusteInvalidoRechazado: ajusteInvalido.exito === false };
}

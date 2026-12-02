/* =====================================================
   Bitácora SAMIC - app.js
   1) Pegá tu URL y tu anon key de Supabase acá abajo.
   ===================================================== */
const SUPABASE_URL = "https://supabase.com/dashboard/project/rwjpymkviffhrgrpncko";
const SUPABASE_ANON_KEY = "sb_publishable_lJFdrIR3pnWK33EU40ImVw_JGEcDrXZ";

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/* ---------- Utilidades ---------- */
const $ = (id) => document.getElementById(id);

const esc = (t) =>
    String(t ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]));

const aSeg = (t) => {
    const m = /^(\d{1,2}):([0-5]\d)$/.exec((t || "").trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const aMMSS = (s) =>
    s == null
        ? "-"
        : String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");

const fechaFmt = (f) => (f ? f.split("-").reverse().join("/") : "-");
const esLapa = (ejercicio) => ejercicio.startsWith("PSQ");
const pct = (s) => (s.puntaje != null && s.maximo ? Math.round((s.puntaje / s.maximo) * 100) : null);
const prom = (arr) => {
    const v = arr.filter((x) => x != null);
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : "-";
};

function aviso(msg, error = false) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast show" + (error ? " error" : "");
    clearTimeout(aviso.timer);
    aviso.timer = setTimeout(() => (t.className = "toast"), 3500);
}

/* ---------- Estado global ---------- */
const estado = { perfil: null, sesiones: [], residentes: [], charts: {} };
const SECCIONES = ["inicio", "progreso", "registrar", "laparoscopica", "abierta", "instructor", "dashboard"];
const esInstructor = () => estado.perfil?.rol === "instructor";

const GOALS_IDS = ["goal1", "goal2", "goal3", "goal4", "goal5"];
const OSATS_IDS = ["osats1", "osats2", "osats3", "osats4", "osats5", "osats6", "osats7"];
const REP_IDS = ["rep1", "rep2", "rep3", "rep4", "rep5", "rep6", "rep7", "rep8"];

/* =====================================================
   AUTENTICACIÓN
   ===================================================== */
function mostrarPestana(cual) {
    const login = cual === "login";
    $("formLogin").classList.toggle("oculto", !login);
    $("formRegistro").classList.toggle("oculto", login);
    $("tabLogin").classList.toggle("active", login);
    $("tabRegistro").classList.toggle("active", !login);
    authMensaje("");
}

function authMensaje(texto, ok = false) {
    const m = $("authMsg");
    m.textContent = texto;
    m.className = "auth-msg" + (ok ? " ok" : "");
}

function traducirError(error) {
    const m = (error.message || "").toLowerCase();
    if (m.includes("invalid login")) return "Email o contraseña incorrectos.";
    if (m.includes("not confirmed")) return "Tenés que confirmar tu email antes de ingresar (revisá tu casilla).";
    if (m.includes("already registered")) return "Ese email ya tiene una cuenta. Probá ingresar.";
    if (m.includes("at least")) return "La contraseña debe tener al menos 6 caracteres.";
    if (m.includes("rate limit")) return "Demasiados intentos. Esperá unos minutos.";
    return error.message;
}

$("tabLogin").addEventListener("click", () => mostrarPestana("login"));
$("tabRegistro").addEventListener("click", () => mostrarPestana("registro"));

$("formLogin").addEventListener("submit", async (e) => {
    e.preventDefault();
    authMensaje("");
    const { error } = await sb.auth.signInWithPassword({
        email: $("loginEmail").value.trim(),
        password: $("loginPass").value
    });
    if (error) return authMensaje(traducirError(error));
    await entrar();
});

$("formRegistro").addEventListener("submit", async (e) => {
    e.preventDefault();
    authMensaje("");
    const { data, error } = await sb.auth.signUp({
        email: $("regEmail").value.trim(),
        password: $("regPass").value,
        options: {
            data: {
                nombre: $("regNombre").value.trim(),
                anio: $("regAnio").value
            }
        }
    });
    if (error) return authMensaje(traducirError(error));

    if (data.session) {
        await entrar();
    } else {
        mostrarPestana("login");
        authMensaje("Cuenta creada. Te enviamos un email para confirmarla; después ya podés ingresar.", true);
    }
});

$("salirBtn").addEventListener("click", async () => {
    await sb.auth.signOut();
    salir();
});

function salir() {
    estado.perfil = null;
    estado.sesiones = [];
    estado.residentes = [];
    Object.values(estado.charts).forEach((c) => c.destroy());
    estado.charts = {};
    document.body.classList.remove("es-instructor");
    $("appShell").classList.add("oculto");
    $("authScreen").classList.remove("oculto");
    $("loginPass").value = "";
    location.hash = "";
}

async function entrar() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return salir();

    const { data: perfil, error } = await sb
        .from("profiles").select("*").eq("id", user.id).maybeSingle();

    if (error || !perfil) {
        await sb.auth.signOut();
        salir();
        return authMensaje("No se encontró tu perfil. Revisá que el SQL de configuración esté ejecutado.");
    }

    estado.perfil = perfil;
    document.body.classList.toggle("es-instructor", esInstructor());

    $("usuarioNombre").textContent = perfil.nombre;
    $("usuarioRol").textContent = esInstructor() ? "Instructor" : "Residente " + (perfil.anio || "");

    $("authScreen").classList.add("oculto");
    $("appShell").classList.remove("oculto");

    await cargarDatos();
    prepararFormulario();
    navegar();
}

/* =====================================================
   NAVEGACIÓN (una sola página, secciones por hash)
   ===================================================== */
function navegar() {
    if (!estado.perfil) return;

    let id = location.hash.replace("#", "") || "inicio";
    if (!SECCIONES.includes(id) || (id === "instructor" && !esInstructor())) id = "inicio";

    document.querySelectorAll(".view").forEach((v) =>
        v.classList.toggle("active", v.id === "view-" + id));
    document.querySelectorAll(".menu-item[data-section]").forEach((m) =>
        m.classList.toggle("active", m.dataset.section === id));

    // Los gráficos se dibujan cuando la sección ya es visible
    if (id === "progreso") renderProgreso();
    if (id === "dashboard") renderDashboard();

    window.scrollTo(0, 0);
}

window.addEventListener("hashchange", navegar);

/* =====================================================
   DATOS
   ===================================================== */
async function cargarDatos() {
    const { data, error } = await sb
        .from("sesiones")
        .select("*")
        .order("fecha", { ascending: true })
        .order("id", { ascending: true });

    if (error) return aviso("No se pudieron cargar las sesiones: " + error.message, true);
    estado.sesiones = data;

    if (esInstructor()) {
        const { data: res } = await sb
            .from("profiles").select("id,nombre,anio,rol")
            .eq("rol", "residente").order("nombre");
        estado.residentes = res || [];
        llenarSelectResidentes();
    }

    renderTodo();
}

function llenarSelectResidentes() {
    const opciones = estado.residentes
        .map((r) => `<option value="${r.id}">${esc(r.nombre)}</option>`).join("");

    const progreso = $("progresoResidente");
    const previo = progreso.value;
    progreso.innerHTML = opciones;
    if (previo && estado.residentes.some((r) => r.id === previo)) progreso.value = previo;

    const form = $("residenteSel");
    const previoForm = form.value;
    form.innerHTML = opciones;
    if (previoForm && estado.residentes.some((r) => r.id === previoForm)) form.value = previoForm;
}

function sesionesFiltradas() {
    const filtro = ($("filtroResidente").value || "").toLowerCase();
    if (!filtro) return estado.sesiones;
    return estado.sesiones.filter((s) => s.residente.toLowerCase().includes(filtro));
}

/* =====================================================
   RENDER: INICIO, TABLAS, PANEL INSTRUCTOR
   ===================================================== */
function renderTodo() {
    renderInicio();
    renderListas();
    renderInstructor();
    if (document.getElementById("view-progreso").classList.contains("active")) renderProgreso();
    if (document.getElementById("view-dashboard").classList.contains("active")) renderDashboard();
}

function pintarTabla(tbodyId, lista) {
    const tb = $(tbodyId);
    if (lista.length === 0) {
        tb.innerHTML = `<tr><td colspan="11">Sin datos</td></tr>`;
        return;
    }
    tb.innerHTML = [...lista].reverse().map((s) => `
        <tr>
            <td>${fechaFmt(s.fecha)}</td>
            <td>${esc(s.residente)}</td>
            <td>${esc(s.anio) || "-"}</td>
            <td>${esc(s.instructor) || "-"}</td>
            <td>${esc(s.ejercicio)}</td>
            <td>${s.intentos || "-"}</td>
            <td>${aMMSS(s.mejor_seg)}</td>
            <td>${aMMSS(s.promedio_seg)}</td>
            <td>${s.tipo_eval ? esc(s.tipo_eval) + " " + s.puntaje + "/" + s.maximo : "-"}</td>
            <td>${esc(s.estado) || "-"}</td>
            <td>${esc(s.debriefing) || "-"}</td>
        </tr>`).join("");
}

function renderInicio() {
    const lista = sesionesFiltradas();

    $("totalSesiones").textContent = lista.length;
    $("goalsPromedio").textContent = prom(lista.filter((s) => s.tipo_eval === "GOALS").map((s) => s.puntaje));
    $("osatsPromedio").textContent = prom(lista.filter((s) => s.tipo_eval === "OSATS").map((s) => s.puntaje));
    $("objetivosAlcanzados").textContent = lista.filter((s) => s.estado && s.estado.includes("Competente")).length;

    const tiempos = lista.map((s) => s.mejor_seg).filter((t) => t != null);
    $("mejorTiempoGlobal").textContent = tiempos.length ? aMMSS(Math.min(...tiempos)) : "-";

    pintarTabla("tablaInicio", lista);
}

function renderListas() {
    const lista = sesionesFiltradas();
    pintarTabla("tablaLapa", lista.filter((s) => esLapa(s.ejercicio)));
    pintarTabla("tablaAbierta", lista.filter((s) => !esLapa(s.ejercicio)));
}

function renderInstructor() {
    if (!esInstructor()) return;
    const tb = $("tablaInstructor");

    if (estado.residentes.length === 0) {
        tb.innerHTML = `<tr><td colspan="8">Todavía no hay residentes registrados</td></tr>`;
        return;
    }

    tb.innerHTML = estado.residentes.map((r) => {
        const ss = estado.sesiones.filter((s) => s.residente_id === r.id);
        const goals = prom(ss.filter((s) => s.tipo_eval === "GOALS").map((s) => s.puntaje));
        const osats = prom(ss.filter((s) => s.tipo_eval === "OSATS").map((s) => s.puntaje));
        const comp = ss.filter((s) => s.estado && s.estado.includes("Competente")).length;
        const ultima = ss.length ? fechaFmt(ss[ss.length - 1].fecha) : "-";
        return `
            <tr>
                <td>${esc(r.nombre)}</td>
                <td>${esc(r.anio) || "-"}</td>
                <td>${ss.length}</td>
                <td>${ultima}</td>
                <td>${goals}</td>
                <td>${osats}</td>
                <td>${comp}</td>
                <td><button class="btn-sec" data-ver="${r.id}">Ver progreso</button></td>
            </tr>`;
    }).join("");
}

$("tablaInstructor").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-ver]");
    if (!btn) return;
    $("progresoResidente").value = btn.dataset.ver;
    if (location.hash === "#progreso") navegar();
    else location.hash = "progreso";
});

$("filtroResidente").addEventListener("input", () => {
    renderInicio();
    renderListas();
    if (document.getElementById("view-dashboard").classList.contains("active")) renderDashboard();
});

/* =====================================================
   CURVAS DE PROGRESO
   ===================================================== */
function dibujar(canvasId, config) {
    if (estado.charts[canvasId]) estado.charts[canvasId].destroy();
    estado.charts[canvasId] = new Chart($(canvasId), config);
}

function renderProgreso() {
    const residenteId = esInstructor() ? $("progresoResidente").value : estado.perfil.id;
    const propias = estado.sesiones.filter((s) => s.residente_id === residenteId);

    const vacio = propias.length === 0;
    $("progresoVacio").classList.toggle("oculto", !vacio);
    $("progresoContenido").classList.toggle("oculto", vacio);
    if (vacio) {
        $("progresoEjercicio").innerHTML = "";
        return;
    }

    // Selector de ejercicio: solo los que la persona ya practicó
    const ejercicios = [...new Set(propias.map((s) => s.ejercicio))];
    const sel = $("progresoEjercicio");
    const previo = sel.value;
    sel.innerHTML = ejercicios.map((e) => `<option>${esc(e)}</option>`).join("");
    sel.value = ejercicios.includes(previo) ? previo : propias[propias.length - 1].ejercicio;

    const datos = propias.filter((s) => s.ejercicio === sel.value);
    const etiquetas = datos.map((s) => fechaFmt(s.fecha));

    // Resumen
    const mejores = datos.map((s) => s.mejor_seg).filter((t) => t != null);
    const ultima = datos[datos.length - 1];
    let resumen = `${datos.length} sesión(es) en este ejercicio.`;
    if (mejores.length) resumen += ` Mejor tiempo histórico: ${aMMSS(Math.min(...mejores))}.`;
    if (ultima.tipo_eval) resumen += ` Última evaluación: ${ultima.tipo_eval} ${ultima.puntaje}/${ultima.maximo}.`;
    $("progresoResumen").textContent = resumen;

    // Gráfico 1: puntaje (% del máximo) + línea de competencia (80%)
    dibujar("chartPuntaje", {
        type: "line",
        data: {
            labels: etiquetas,
            datasets: [
                {
                    label: "Puntaje (%)",
                    data: datos.map(pct),
                    borderColor: "#0c2646",
                    backgroundColor: "#0c2646",
                    tension: 0.3,
                    spanGaps: true
                },
                {
                    label: "Umbral de competencia (80%)",
                    data: datos.map(() => 80),
                    borderColor: "#1b7a3d",
                    borderDash: [6, 6],
                    pointRadius: 0
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { min: 0, max: 100, title: { display: true, text: "% del máximo" } } },
            plugins: {
                tooltip: {
                    callbacks: {
                        label: (ctx) => {
                            const s = datos[ctx.dataIndex];
                            if (ctx.datasetIndex === 0 && s.tipo_eval) {
                                return `${s.tipo_eval} ${s.puntaje}/${s.maximo} (${ctx.parsed.y}%)`;
                            }
                            return ctx.dataset.label;
                        }
                    }
                }
            }
        }
    });

    // Gráfico 2: tiempos (mejor y promedio)
    dibujar("chartTiempos", {
        type: "line",
        data: {
            labels: etiquetas,
            datasets: [
                {
                    label: "Mejor tiempo",
                    data: datos.map((s) => s.mejor_seg),
                    borderColor: "#2a5fa8",
                    backgroundColor: "#2a5fa8",
                    tension: 0.3,
                    spanGaps: true
                },
                {
                    label: "Promedio",
                    data: datos.map((s) => s.promedio_seg),
                    borderColor: "#e08a00",
                    backgroundColor: "#e08a00",
                    tension: 0.3,
                    spanGaps: true
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    title: { display: true, text: "Tiempo (MM:SS) — menor es mejor" },
                    ticks: { callback: (v) => aMMSS(v) }
                }
            },
            plugins: {
                tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${aMMSS(ctx.parsed.y)}` } }
            }
        }
    });
}

$("progresoResidente").addEventListener("change", () => {
    $("progresoEjercicio").value = "";
    renderProgreso();
});
$("progresoEjercicio").addEventListener("change", renderProgreso);

/* =====================================================
   DASHBOARD
   ===================================================== */
function renderDashboard() {
    const lista = sesionesFiltradas();

    // Promedio de % por ejercicio
    const porEjercicio = {};
    lista.forEach((s) => {
        const p = pct(s);
        if (p == null) return;
        (porEjercicio[s.ejercicio] ||= []).push(p);
    });
    const nombres = Object.keys(porEjercicio);

    dibujar("chartPorEjercicio", {
        type: "bar",
        data: {
            labels: nombres,
            datasets: [{
                label: "Promedio (%)",
                data: nombres.map((n) => Math.round(porEjercicio[n].reduce((a, b) => a + b, 0) / porEjercicio[n].length)),
                backgroundColor: "#2a5fa8"
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { min: 0, max: 100 } },
            plugins: { legend: { display: false } }
        }
    });

    // Sesiones por mes
    const porMes = {};
    lista.forEach((s) => {
        const mes = s.fecha.slice(0, 7);
        porMes[mes] = (porMes[mes] || 0) + 1;
    });
    const meses = Object.keys(porMes).sort();

    dibujar("chartPorMes", {
        type: "bar",
        data: {
            labels: meses,
            datasets: [{ label: "Sesiones", data: meses.map((m) => porMes[m]), backgroundColor: "#0c2646" }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
            plugins: { legend: { display: false } }
        }
    });
}

/* =====================================================
   FORMULARIO: REGISTRAR SESIÓN
   ===================================================== */
function actualizarTipoEvaluacion() {
    const lapa = esLapa($("ejercicio").value);
    $("seccionGoals").style.display = lapa ? "block" : "none";
    $("seccionOSATS").style.display = lapa ? "none" : "block";
}

function actualizarTotales() {
    const suma = (ids) => ids.reduce((acc, id) => acc + (Number($(id).value) || 0), 0);
    $("goalsTotal").textContent = "GOALS TOTAL: " + suma(GOALS_IDS) + "/25";
    $("osatsTotal").textContent = "OSATS TOTAL: " + suma(OSATS_IDS) + "/35";
}

function prepararFormulario() {
    const p = estado.perfil;
    $("fecha").value = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD en hora local

    if (esInstructor()) {
        $("residenteSel").disabled = false;
        $("instructor").value = p.nombre;
        const r = estado.residentes.find((x) => x.id === $("residenteSel").value);
        if (r?.anio) $("anio").value = r.anio;
    } else {
        $("residenteSel").innerHTML = `<option value="${p.id}">${esc(p.nombre)}</option>`;
        $("residenteSel").disabled = true;
        if (p.anio) $("anio").value = p.anio;
    }

    actualizarTipoEvaluacion();
    actualizarTotales();
}

$("residenteSel").addEventListener("change", () => {
    const r = estado.residentes.find((x) => x.id === $("residenteSel").value);
    if (r?.anio) $("anio").value = r.anio;
});

$("ejercicio").addEventListener("change", actualizarTipoEvaluacion);
[...GOALS_IDS, ...OSATS_IDS].forEach((id) => $(id).addEventListener("input", actualizarTotales));

function limpiarFormulario() {
    [...REP_IDS, ...GOALS_IDS, ...OSATS_IDS].forEach((id) => ($(id).value = ""));
    $("debriefing").value = "";
    actualizarTotales();
}

$("guardarBtn").addEventListener("click", async () => {
    const p = estado.perfil;
    const residenteId = esInstructor() ? $("residenteSel").value : p.id;
    if (!residenteId) return aviso("Elegí un residente.", true);

    const fecha = $("fecha").value;
    if (!fecha) return aviso("Completá la fecha.", true);

    const ejercicio = $("ejercicio").value;
    const lapa = esLapa(ejercicio);

    // Tiempos
    const crudos = REP_IDS.map((id) => $(id).value.trim()).filter(Boolean);
    const convertidos = crudos.map(aSeg);
    if (convertidos.includes(null)) return aviso("Hay tiempos con formato incorrecto. Usá MM:SS (ej. 03:45).", true);
    const tiempos = convertidos.filter((t) => t > 0);

    // Evaluación
    const ids = lapa ? GOALS_IDS : OSATS_IDS;
    const valores = ids.map((id) => Number($(id).value));
    if (valores.some((v) => !(v >= 1 && v <= 5))) {
        return aviso("Completá todos los puntajes de la evaluación (de 1 a 5).", true);
    }
    const puntaje = valores.reduce((a, b) => a + b, 0);
    const maximo = ids.length * 5;
    const competente = puntaje >= (lapa ? 20 : 28);

    const residenteNombre = esInstructor()
        ? estado.residentes.find((r) => r.id === residenteId)?.nombre
        : p.nombre;

    const nueva = {
        residente_id: residenteId,
        registrado_por: p.id,
        residente: residenteNombre,
        anio: $("anio").value,
        instructor: $("instructor").value.trim() || null,
        fecha,
        ejercicio,
        tiempos,
        intentos: tiempos.length,
        mejor_seg: tiempos.length ? Math.min(...tiempos) : null,
        promedio_seg: tiempos.length ? Math.round(tiempos.reduce((a, b) => a + b, 0) / tiempos.length) : null,
        tipo_eval: lapa ? "GOALS" : "OSATS",
        puntaje,
        maximo,
        estado: competente ? "✅ Competente" : "🟡 En progreso",
        debriefing: $("debriefing").value.trim() || null
    };

    const btn = $("guardarBtn");
    btn.disabled = true;
    const { error } = await sb.from("sesiones").insert(nueva);
    btn.disabled = false;

    if (error) return aviso("No se pudo guardar: " + error.message, true);

    limpiarFormulario();
    await cargarDatos();
    aviso("Sesión guardada correctamente ✔");
});

/* =====================================================
   ARRANQUE
   ===================================================== */
(async function iniciar() {
    if (SUPABASE_URL.includes("TU-PROYECTO")) {
        authMensaje("Falta configurar SUPABASE_URL y SUPABASE_ANON_KEY en app.js");
        return;
    }
    const { data: { session } } = await sb.auth.getSession();
    if (session) await entrar();
})();

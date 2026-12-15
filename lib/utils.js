// ---------- Cálculo de descuento (desglose pedido) ----------
// Valor del día:    sueldo / 30
// Valor de la hora: valor día / 8          (ej. 1230 -> 41 -> 5.125 ≈ 5.13)
// Valor del minuto: valor hora / 60        (ej. 5.125 / 60 = 0.0854 ≈ 8.5 cts)
// Descuento registro = minutos de tardanza x valor del minuto
export function calcDescuento(sueldo) {
  const s = Number(sueldo) || 0;
  const valorDia = s / 30;
  const valorHora = valorDia / 8;
  const valorMinuto = valorHora / 60;
  return { sueldo: s, valorDia, valorHora, valorMinuto };
}

export const money = (n) =>
  "S/ " +
  (Number(n) || 0).toLocaleString("es-PE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// "08:00" -> minutos desde medianoche
export function timeToMin(t) {
  if (!t) return 0;
  const [h, m] = String(t).slice(0, 5).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}
export function minToTime(min) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = String(Math.floor(m / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `${h}:${mm}`;
}

// Minutos de descuento: solo cuenta lo que pasa la tolerancia.
// Ej.: entrada 08:00, tolerancia 10, llega 08:25 -> descuenta 15 min.
export function minutosTardanza(horaEntradaReal, horaProgramada, tolerancia = 10) {
  const diff = timeToMin(horaEntradaReal) - timeToMin(horaProgramada);
  if (diff <= 0) return 0;
  return Math.max(0, diff - (Number(tolerancia) || 0));
}

export function descuentoDeRegistro(sueldo, minutos) {
  return round2(minutos * calcDescuento(sueldo).valorMinuto);
}

// ---------- Fechas en hora de Lima (APP_TIMEZONE) ----------
export function limaNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || "00";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    fecha: `${get("year")}-${get("month")}-${get("day")}`,
    hora: `${hour}:${get("minute")}`,
    segundo: `${hour}:${get("minute")}:${get("second")}`,
  };
}

export const todayLima = () => limaNow().fecha;
export const nowTimeLima = () => limaNow().hora;

export function monthOf(dateStr) {
  return String(dateStr || "").slice(0, 7);
}
export function currentMonth() {
  return todayLima().slice(0, 7);
}
export function prettyDate(fecha) {
  if (!fecha) return "-";
  const d = new Date(fecha + "T12:00:00");
  return d.toLocaleDateString("es-PE", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
export const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

// ---------- Token QR rotativo (5 min) compartido admin <-> trabajador ----------
// No viaja por servidor: se deriva de fecha + ventana de 5 min + secreto del negocio.
async function sha256(text) {
  if (crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Respaldo para contextos sin crypto.subtle (http en red local): hash simple repetido.
  let out = "";
  let h = 2166136261;
  const s = text + "|asistapp";
  for (let r = 0; r < 8; r++) {
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i) + r * 31;
      h = Math.imul(h, 16777619);
    }
    out += (h >>> 0).toString(16).padStart(8, "0");
  }
  return out;
}

export function qrWindow(date = new Date()) {
  return Math.floor(date.getTime() / (5 * 60 * 1000));
}

export async function makeQrData(config) {
  const { fecha } = limaNow();
  const ventana = qrWindow();
  const secreto = config?.token_secreto || "minimarket-asist-2026";
  const negocio = config?.nombre_negocio || "Minimarket";
  const hash = await sha256(`${negocio}|${fecha}|${ventana}|${secreto}`);
  const token = hash.slice(0, 12);
  const codigo = String(
    (parseInt(hash.slice(12, 20), 16) % 900000) + 100000
  );
  const payload = `ASISTAPP|1|${negocio}|${fecha}|${ventana}|${token}|${codigo}`;
  return { payload, token, codigo, fecha, ventana };
}

export async function verifyQrPayload(text, config, manualCode = null) {
  const secreto = config?.token_secreto || "minimarket-asist-2026";
  const negocio = config?.nombre_negocio || "Minimarket";
  const { fecha } = limaNow();
  const ventanaActual = qrWindow();

  let ventana = null;
  if (text) {
    const partes = String(text).trim().split("|");
    if (partes[0] !== "ASISTAPP") return { ok: false, error: "Este QR no es de asistencia." };
    // ASISTAPP|1|negocio|fecha|ventana|token|codigo  (negocio puede tener espacios, no pipes)
    ventana = Number(partes[4]);
    if (partes[3] !== fecha)
      return { ok: false, error: "QR de otro día. Pide uno nuevo en el mostrador." };
  } else if (manualCode) {
    // código manual: se prueba ventana actual y anterior
    for (const v of [ventanaActual, ventanaActual - 1]) {
      const hash = await sha256(`${negocio}|${fecha}|${v}|${secreto}`);
      const cod = String((parseInt(hash.slice(12, 20), 16) % 900000) + 100000);
      if (cod === String(manualCode).trim()) return { ok: true, metodo: "codigo" };
    }
    return { ok: false, error: "Código incorrecto o vencido (dura 5 minutos)." };
  }

  if (ventana !== ventanaActual && ventana !== ventanaActual - 1)
    return { ok: false, error: "El QR venció. Escanea el QR nuevo del mostrador." };

  const hash = await sha256(`${negocio}|${fecha}|${ventana}|${secreto}`);
  const tokenOk = String(text).includes(hash.slice(0, 12));
  const codOk = manualCode
    ? String((parseInt(hash.slice(12, 20), 16) % 900000) + 100000) ===
      String(manualCode).trim()
    : true;
  if (!tokenOk || !codOk)
    return { ok: false, error: "QR no válido para este negocio." };
  return { ok: true, metodo: text ? "qr" : "codigo" };
}

// ---------- CSV ----------
export function downloadCSV(filename, rows) {
  const csv = rows
    .map((r) =>
      r
        .map((c) => `"${String(c ?? "").replaceAll('"', '""')}"`)
        .join(";")
    )
    .join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- Cuenta inicial local (respaldo si Supabase no responde) ----------
export const DEFAULT_CONFIG = {
  id: 1,
  nombre_negocio: "Minimarket",
  tolerancia_minutos: 10,
  hora_entrada_default: "08:00",
  token_secreto: "minimarket-asist-2026",
};

export function seedLocal() {
  // Sin perfiles de prueba: solo la cuenta administradora inicial.
  // Los trabajadores reales se crean desde el panel (Personal y sueldos).
  const workers = [
    { id: uid(), nombre: "Administrador", dni: "", usuario: "admin", clave: "admin123", telefono: "", sueldo: 1500, hora_entrada: "08:00", rol: "admin", activo: true },
  ];
  return { workers, asistencias: [], config: { ...DEFAULT_CONFIG } };
}

// ---------- Resumen mensual por trabajador ----------
export function resumenTrabajador(worker, asistencias, month) {
  const lista = asistencias.filter(
    (a) => a.trabajador_id === worker.id && monthOf(a.fecha) === month
  );
  const minutos = lista.reduce((s, a) => s + (Number(a.minutos_tardanza) || 0), 0);
  const descuento = round2(lista.reduce((s, a) => s + (Number(a.descuento) || 0), 0));
  const sueldo = Number(worker.sueldo) || 0;
  return {
    worker,
    dias: lista.length,
    tardanzas: lista.filter((a) => Number(a.minutos_tardanza) > 0).length,
    minutos,
    descuento,
    sueldo,
    neto: round2(sueldo - descuento),
    valorMinuto: calcDescuento(sueldo).valorMinuto,
    lista,
  };
}

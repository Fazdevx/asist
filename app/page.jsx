"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { supabase, isSupabaseConfigured } from "../lib/supabaseClient";
import {
  calcDescuento,
  money,
  round2,
  timeToMin,
  minToTime,
  minutosTardanza,
  descuentoDeRegistro,
  limaNow,
  todayLima,
  nowTimeLima,
  currentMonth,
  monthOf,
  prettyDate,
  uid,
  makeQrData,
  verifyQrPayload,
  downloadCSV,
  seedLocal,
  DEFAULT_CONFIG,
  resumenTrabajador,
} from "../lib/utils";
import {
  LayoutDashboard, CalendarCheck2, Users, BarChart3, QrCode, Settings,
  LogOut, Clock3, ShieldCheck, Camera, Plus, Pencil, Trash2,
  Download, Upload, Printer, X, RefreshCw, Maximize2, CheckCircle2,
  XCircle, AlertTriangle, Wallet, AlarmClock, Banknote, Timer,
  CalendarDays, FileText, Fingerprint, ScanLine, Menu, SwitchCamera, Flashlight,
} from "lucide-react";

const LS_DATA = "asistapp_v1";
const LS_SESSION = "asistapp_sesion";

const initials = (name = "") =>
  name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

// Componentes de nivel superior con su propio reloj: NO re-renderizan el resto de la app
// (si el reloj viviera en Home, cada segundo se recrearían las vistas internas y se perdería el video).
function LiveClock() {
  const [now, setNow] = useState(() => limaNow());
  useEffect(() => {
    const t = setInterval(() => setNow(limaNow()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="live-clock">
      <Clock3 size={20} />
      <span><b className="num">{now.hora} hrs</b><span>{prettyDate(now.fecha)} · Lima</span></span>
    </div>
  );
}

function QrRefreshCountdown() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seg = 300 - Math.floor((now % 300000) / 1000);
  const txt = `${String(Math.floor(seg / 60)).padStart(2, "0")}:${String(seg % 60).padStart(2, "0")}`;
  return (
    <p className="qr-count">
      Se renueva en {txt} (también al escanear, el sistema acepta el QR anterior por 5 min)
    </p>
  );
}

export default function Home() {
  const [loading, setLoading] = useState(true);
  const [workers, setWorkers] = useState([]);
  const [asistencias, setAsistencias] = useState([]);
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [dataSource, setDataSource] = useState("local");
  const [user, setUser] = useState(null);

  const [view, setView] = useState("dashboard");
  const [menuOpen, setMenuOpen] = useState(false); // sidebar hamburguesa (móvil)
  const [month, setMonth] = useState("");
  const [toast, setToast] = useState(null);

  // login
  const [loginForm, setLoginForm] = useState({ usuario: "", clave: "" });
  const [loginError, setLoginError] = useState("");

  // filtros asistencias (admin)
  const [fTrabajador, setFTrabajador] = useState("todos");
  const [fEstado, setFEstado] = useState("todos");

  // modales
  const [workerModal, setWorkerModal] = useState(false);
  const [wform, setWform] = useState(null);
  const [manualModal, setManualModal] = useState(false);
  const [mform, setMform] = useState(null);

  // QR admin
  const [qrData, setQrData] = useState(null);
  const [qrImg, setQrImg] = useState("");
  const qrPanelRef = useRef(null);

  // escáner trabajador (cámara propia + jsQR: la vista previa no depende de la librería)
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState("idle"); // idle | starting | scanning | error
  const [facing, setFacing] = useState("environment");
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [scanResult, setScanResult] = useState(null);
  const [manualCode, setManualCode] = useState("");
  const [videoDebug, setVideoDebug] = useState("");
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const scanTimerRef = useRef(null);
  const jsQRRef = useRef(null);
  const facingRef = useRef("environment");
  const scanLockRef = useRef(false);

  // config form
  const [cform, setCform] = useState(null);

  const toastTimer = useRef(null);
  const showToast = useCallback((msg, isErr = false) => {
    setToast({ msg, isErr });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);

  const persistLocal = useCallback((w, a, c) => {
    try {
      localStorage.setItem(LS_DATA, JSON.stringify({ workers: w, asistencias: a, config: c }));
    } catch {}
  }, []);

  // ---------- Carga de datos: Supabase primero, respaldo local ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let data = null;
      if (isSupabaseConfigured) {
        try {
          const [wRes, aRes, cRes] = await Promise.all([
            supabase.from("trabajadores").select("*").order("nombre"),
            supabase.from("asistencias").select("*").order("fecha", { ascending: false }),
            supabase.from("configuracion").select("*").eq("id", 1).maybeSingle(),
          ]);
          if (!wRes.error && wRes.data?.length) {
            data = {
              workers: wRes.data,
              asistencias: aRes.data || [],
              config: cRes.data || { ...DEFAULT_CONFIG },
            };
            if (!cancelled) setDataSource("supabase");
          }
        } catch {}
      }
      if (!data) {
        try {
          const raw = localStorage.getItem(LS_DATA);
          data = raw ? JSON.parse(raw) : seedLocal();
          if (!raw) localStorage.setItem(LS_DATA, JSON.stringify(data));
        } catch {
          data = seedLocal();
        }
        if (!cancelled) setDataSource("local");
      }
      if (cancelled) return;
      setWorkers(data.workers);
      setAsistencias(data.asistencias);
      setConfig(data.config);
      setCform(data.config);
      setMonth(currentMonth());
      const sid = localStorage.getItem(LS_SESSION);
      const found = sid ? data.workers.find((w) => w.id === sid) : null;
      if (found) setUser(found);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  // ---------- PWA: registrar Service Worker (instalable en celular) ----------
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  // ---------- Tiempo real (admin ve asistencias al instante) ----------
  useEffect(() => {
    if (dataSource !== "supabase" || !supabase) return;
    let cancelled = false;

    async function refreshAsistencias() {
      try {
        const { data, error } = await supabase
          .from("asistencias")
          .select("*")
          .order("fecha", { ascending: false });
        if (!cancelled && !error && Array.isArray(data)) {
          setAsistencias(data);
        }
      } catch {}
    }

    async function refreshWorkers() {
      try {
        const { data, error } = await supabase.from("trabajadores").select("*").order("nombre");
        if (!cancelled && !error && Array.isArray(data) && data.length) {
          setWorkers(data);
          setUser((u) => (u ? data.find((w) => w.id === u.id) || u : u));
        }
      } catch {}
    }

    // Suscripción realtime (requiere Realtime habilitado en la tabla en Supabase)
    const channel = supabase
      .channel("asistencias-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "asistencias" }, (payload) => {
        // Actualización optimista + refresco para consistencia
        setAsistencias((prev) => {
          const next = [...prev];
          if (payload.eventType === "INSERT" && payload.new) {
            const i = next.findIndex((a) => a.id === payload.new.id);
            if (i >= 0) next[i] = payload.new; else next.unshift(payload.new);
          } else if (payload.eventType === "UPDATE" && payload.new) {
            const i = next.findIndex((a) => a.id === payload.new.id);
            if (i >= 0) next[i] = payload.new; else next.unshift(payload.new);
          } else if (payload.eventType === "DELETE" && payload.old) {
            return next.filter((a) => a.id !== payload.old.id);
          }
          return next;
        });
        refreshAsistencias();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "trabajadores" }, () => {
        refreshWorkers();
      })
      .subscribe();

    // Respaldo por polling (por si Realtime no está habilitado en el proyecto)
    const poll = setInterval(() => {
      refreshAsistencias();
      refreshWorkers();
    }, 8000);

    // Refrescar al volver a la pestaña/app (útil en celular)
    const onFocus = () => { refreshAsistencias(); refreshWorkers(); };
    const onVisible = () => { if (document.visibilityState === "visible") onFocus(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      clearInterval(poll);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      try { supabase.removeChannel(channel); } catch {}
    };
  }, [dataSource]);

  // Menú hamburguesa: bloquear scroll del fondo, cerrar con Escape o al pasar a escritorio
  useEffect(() => {
    if (!menuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => { if (e.key === "Escape") setMenuOpen(false); };
    const onResize = () => { if (window.innerWidth > 768) setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (user) localStorage.setItem(LS_SESSION, user.id);
    else localStorage.removeItem(LS_SESSION);
  }, [user]);

  // Mantener `user` sincronizado si cambian sus datos (sueldo, etc.)
  useEffect(() => {
    if (user) {
      const fresh = workers.find((w) => w.id === user.id);
      if (fresh && fresh !== user && JSON.stringify(fresh) !== JSON.stringify(user)) setUser(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workers]);

  // ---------- Persistencia Supabase (con respaldo local si falla) ----------
  async function sbUpsertWorker(w) {
    if (dataSource !== "supabase" || !supabase) return;
    const payload = {
      id: w.id, nombre: w.nombre, dni: w.dni || null, usuario: w.usuario,
      clave: w.clave, telefono: w.telefono || "", sueldo: Number(w.sueldo) || 0,
      hora_entrada: String(w.hora_entrada).slice(0, 5), rol: w.rol, activo: !!w.activo,
    };
    const { error } = await supabase.from("trabajadores").upsert(payload);
    if (error) showToast("Guardado local. Error en Supabase: " + error.message, true);
  }
  async function sbUpsertAsistencia(a) {
    if (dataSource !== "supabase" || !supabase) return;
    const payload = {
      id: a.id, trabajador_id: a.trabajador_id, fecha: a.fecha,
      hora_entrada: a.hora_entrada || null, hora_salida: a.hora_salida || null,
      minutos_tardanza: Number(a.minutos_tardanza) || 0,
      descuento: Number(a.descuento) || 0, metodo: a.metodo || "qr",
    };
    const { error } = await supabase
      .from("asistencias")
      .upsert(payload, { onConflict: "trabajador_id,fecha" });
    if (error) showToast("Guardado local. Error en Supabase: " + error.message, true);
  }
  async function sbDeleteAsistencia(id) {
    if (dataSource !== "supabase" || !supabase) return;
    const { error } = await supabase.from("asistencias").delete().eq("id", id);
    if (error) showToast("Error en Supabase: " + error.message, true);
  }
  async function sbSaveConfig(c) {
    if (dataSource !== "supabase" || !supabase) return;
    const { error } = await supabase.from("configuracion").upsert({
      id: 1, nombre_negocio: c.nombre_negocio, tolerancia_minutos: Number(c.tolerancia_minutos),
      hora_entrada_default: c.hora_entrada_default, token_secreto: c.token_secreto,
    });
    if (error) showToast("Guardado local. Error en Supabase: " + error.message, true);
  }

  function commit(newWorkers, newAsistencias, newConfig) {
    if (newWorkers) { setWorkers(newWorkers); }
    if (newAsistencias) setAsistencias(newAsistencias);
    if (newConfig) { setConfig(newConfig); setCform(newConfig); }
    persistLocal(newWorkers || workers, newAsistencias || asistencias, newConfig || config);
  }

  // ---------- Auth ----------
  function doLogin(usuario, clave) {
    const u = workers.find(
      (w) => w.usuario.toLowerCase() === String(usuario).trim().toLowerCase() && String(w.clave) === String(clave)
    );
    if (!u) { setLoginError("Usuario o contraseña incorrectos."); return; }
    if (!u.activo && u.rol !== "admin") { setLoginError("Esta cuenta está desactivada. Pide ayuda al administrador."); return; }
    setLoginError("");
    setUser(u);
    setView("dashboard");
    showToast(`Bienvenido/a, ${u.nombre}`);
  }
  function logout() {
    stopScan();
    setMenuOpen(false);
    setUser(null);
    setScanResult(null);
    setView("dashboard");
  }

  // ---------- Registro de asistencia (QR / código) ----------
  async function registerAttendance(metodo) {
    if (!user || user.rol === "admin") return;
    const { fecha } = limaNow();
    const hora = nowTimeLima();
    const prev = asistencias.find((a) => a.trabajador_id === user.id && a.fecha === fecha);
    if (!prev) {
      const minutos = minutosTardanza(hora, user.hora_entrada, config.tolerancia_minutos);
      const descuento = descuentoDeRegistro(user.sueldo, minutos);
      const rec = {
        id: uid(), trabajador_id: user.id, fecha, hora_entrada: hora, hora_salida: null,
        minutos_tardanza: minutos, descuento, metodo,
      };
      const next = [rec, ...asistencias];
      setAsistencias(next);
      persistLocal(workers, next, config);
      await sbUpsertAsistencia(rec);
      setScanResult({
        type: minutos > 0 ? "late" : "ok",
        titulo: minutos > 0 ? "Entrada registrada CON TARDANZA" : "Entrada registrada a tiempo",
        detalle: minutos > 0
          ? `${prettyDate(fecha)} · ${hora} · ${minutos} min de tardanza · descuento ${money(descuento)} (a ${money(calcDescuento(user.sueldo).valorMinuto).replace("S/ ", "S/ ")} por minuto aprox: S/ ${calcDescuento(user.sueldo).valorMinuto.toFixed(4)})`
          : `${prettyDate(fecha)} · Entrada ${hora} (programada ${String(user.hora_entrada).slice(0, 5)}, tolerancia ${config.tolerancia_minutos} min). Sin descuento por tardanza.`,
      });
      showToast("Asistencia registrada");
    } else if (!prev.hora_salida) {
      const upd = { ...prev, hora_salida: hora };
      const next = asistencias.map((a) => (a.id === prev.id ? upd : a));
      setAsistencias(next);
      persistLocal(workers, next, config);
      await sbUpsertAsistencia(upd);
      setScanResult({
        type: "ok",
        titulo: "Salida registrada",
        detalle: `${prettyDate(fecha)} · Entrada ${prev.hora_entrada} — Salida ${hora}. Tu tardanza de hoy: ${prev.minutos_tardanza > 0 ? prev.minutos_tardanza + " min (" + money(prev.descuento) + ")" : "ninguna"}.`,
      });
      showToast("Salida registrada");
    } else {
      setScanResult({
        type: "err",
        titulo: "Ya registraste entrada y salida hoy",
        detalle: "Si crees que hay un error, pide al administrador que lo corrija en Asistencias.",
      });
    }
  }

  async function handleScanText(text, metodoForzado) {
    if (scanLockRef.current) return;
    scanLockRef.current = true;
    stopScan();
    const res = await verifyQrPayload(text, config);
    if (!res.ok) {
      setScanResult({ type: "err", titulo: "No se pudo registrar", detalle: res.error });
      scanLockRef.current = false;
      return;
    }
    await registerAttendance(metodoForzado || res.metodo || "qr");
    setTimeout(() => { scanLockRef.current = false; }, 2500);
  }

  async function handleManualCode() {
    if (scanLockRef.current) return;
    if (String(manualCode).trim().length < 4) {
      setScanResult({ type: "err", titulo: "Código incompleto", detalle: "Escribe el código de 6 dígitos que muestra el QR del mostrador." });
      return;
    }
    scanLockRef.current = true;
    const res = await verifyQrPayload(null, config, manualCode);
    if (!res.ok) {
      setScanResult({ type: "err", titulo: "Código no válido", detalle: res.error });
      scanLockRef.current = false;
      return;
    }
    await registerAttendance("codigo");
    setManualCode("");
    setTimeout(() => { scanLockRef.current = false; }, 2500);
  }

  // ---------- Cámara (getUserMedia + jsQR) ----------
  function cameraErrorMessage(e) {
    if (typeof window !== "undefined" && !window.isSecureContext)
      return "La cámara solo funciona en una conexión segura (HTTPS) o en localhost. Abra la app desde su dirección https://… (por ejemplo, la de Vercel). Si no, use el código manual de 6 dígitos.";
    switch (e?.name) {
      case "NotAllowedError":
      case "SecurityError":
        return "Permiso de cámara denegado. Permita el acceso a la cámara en los ajustes del navegador (candado/datos del sitio → Cámara → Permitir) y vuelva a intentarlo. Si no, use el código manual de 6 dígitos.";
      case "NotFoundError":
      case "OverconstrainedError":
        return "Este dispositivo no tiene una cámara disponible para la app. Use el código manual de 6 dígitos del QR del mostrador.";
      case "NotReadableError":
        return "La cámara está siendo usada por otra aplicación o no pudo iniciarse. Cierre las demás apps que usen la cámara y vuelva a intentarlo.";
      default:
        return `No se pudo abrir la cámara${e?.message ? `: ${e.message}` : ""}. Use el código manual de 6 dígitos del QR del mostrador.`;
    }
  }

  async function startScan() {
    setScanResult(null);
    setScanStatus("starting");
    setVideoDebug("");
    scanLockRef.current = false;
    stopCameraTracks();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw Object.assign(new Error("getUserMedia no disponible"), { name: "SecurityError" });
      }
      if (!jsQRRef.current) {
        jsQRRef.current = (await import("jsqr")).default;
      }
      const jsQR = jsQRRef.current;
      const constraints = {
        video: {
          facingMode: { ideal: facingRef.current },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      };
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (e) {
        // Si la cámara pedida no existe/falla, reintentar con cualquier cámara
        if (e?.name === "NotFoundError" || e?.name === "OverconstrainedError") {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw e;
        }
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Vista previa no lista");

      // iOS Safari: atributos inline deben estar presentes ANTES de play()
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.srcObject = stream;

      // Esperar metadata para que iOS tenga dimensiones antes de reproducir
      if (video.readyState < 1) {
        await new Promise((resolve, reject) => {
          const onMeta = () => { cleanup(); resolve(); };
          const onErr = () => { cleanup(); reject(new Error("No se pudo cargar el video de la cámara")); };
          const cleanup = () => {
            video.removeEventListener("loadedmetadata", onMeta);
            video.removeEventListener("error", onErr);
          };
          video.addEventListener("loadedmetadata", onMeta, { once: true });
          video.addEventListener("error", onErr, { once: true });
          // si ya llegó metadata entre líneas
          if (video.readyState >= 1) { cleanup(); resolve(); }
        });
      }
      try {
        await video.play();
      } catch (playErr) {
        // Algunos iOS requieren un segundo intento tras metadata
        await new Promise((r) => setTimeout(r, 120));
        await video.play();
      }

      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings?.() || {};
      setVideoDebug(`${settings.width || video.videoWidth || 0}x${settings.height || video.videoHeight || 0}`);
      try { setHasTorch(Boolean(track?.getCapabilities?.().torch)); } catch { setHasTorch(false); }
      setTorchOn(false);
      setScanning(true);
      setScanStatus("scanning");
      showToast("Escaneando… apunte la cámara al QR del mostrador");
      if (scanTimerRef.current) clearInterval(scanTimerRef.current);
      scanTimerRef.current = setInterval(() => {
        if (scanLockRef.current) return;
        const v = videoRef.current;
        const canvas = canvasRef.current;
        if (!v || !canvas) return;
        // actualizar diagnóstico en pantalla (útil en iPhone)
        const t = streamRef.current?.getVideoTracks?.()[0];
        const s = t?.getSettings?.() || {};
        const dbg = `video:${v.videoWidth}x${v.videoHeight} ready:${v.readyState} track:${t?.readyState || "-"} cam:${s.width || "?"}x${s.height || "?"}`;
        setVideoDebug((prev) => (prev === dbg ? prev : dbg));
        // si iOS pausó el video pero la pista sigue viva, reintentar play
        if (v.paused && t?.readyState === "live") {
          v.play().catch(() => {});
        }
        if (v.readyState < 2 || !v.videoWidth) return;
        const maxW = 720;
        const scale = Math.min(1, maxW / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        try {
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
          if (code?.data) handleScanText(code.data);
        } catch {}
      }, 280);
    } catch (e) {
      stopCameraTracks();
      setScanning(false);
      setScanStatus("error");
      setScanResult({ type: "err", titulo: "No se pudo abrir la cámara", detalle: cameraErrorMessage(e) });
    }
  }

  function stopCameraTracks() {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setTorchOn(false);
    setHasTorch(false);
  }

  function stopScan() {
    stopCameraTracks();
    setScanning(false);
    setVideoDebug("");
    setScanStatus((prev) => (prev === "error" ? prev : "idle"));
  }

  async function switchCamera() {
    const next = facingRef.current === "environment" ? "user" : "environment";
    facingRef.current = next;
    setFacing(next);
    await startScan();
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      showToast("Este dispositivo no permite activar la linterna desde la app.", true);
    }
  }
  useEffect(() => {
    if (view !== "escanear") stopScan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // ---------- QR del mostrador (admin) ----------
  useEffect(() => {
    if (view !== "qr") return;
    let alive = true;
    const gen = async () => {
      const d = await makeQrData(config);
      if (!alive) return;
      setQrData(d);
      try {
        const url = await QRCode.toDataURL(d.payload, { width: 640, margin: 2 });
        if (alive) setQrImg(url);
      } catch {}
    };
    gen();
    const t = setInterval(gen, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [view, config]);

  // ---------- Derivados ----------
  const isAdmin = user?.rol === "admin";
  const misAsistencias = useMemo(
    () => (user ? asistencias.filter((a) => a.trabajador_id === user.id) : []),
    [asistencias, user]
  );
  const miResumen = useMemo(
    () => (user ? resumenTrabajador(user, asistencias, month || currentMonth()) : null),
    [user, asistencias, month]
  );

  const adminStats = useMemo(() => {
    const hoy = todayLima();
    const m = month || currentMonth();
    const delMes = asistencias.filter((a) => monthOf(a.fecha) === m);
    const trabajadores = workers.filter((w) => w.rol === "trabajador");
    return {
      activos: trabajadores.filter((w) => w.activo).length,
      hoy: asistencias.filter((a) => a.fecha === hoy),
      tardanzasMes: delMes.filter((a) => Number(a.minutos_tardanza) > 0).length,
      minutosMes: delMes.reduce((s, a) => s + (Number(a.minutos_tardanza) || 0), 0),
      descuentoMes: round2(delMes.reduce((s, a) => s + (Number(a.descuento) || 0), 0)),
      presentesAhora: asistencias.filter((a) => a.fecha === hoy && a.hora_entrada && !a.hora_salida).length,
    };
  }, [workers, asistencias, month]);

  const ultimos7 = useMemo(() => {
    const out = [];
    const base = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(base);
      d.setDate(base.getDate() - i);
      const fecha = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const lista = asistencias.filter((a) => a.fecha === fecha);
      out.push({ fecha, total: lista.length, tardes: lista.filter((a) => Number(a.minutos_tardanza) > 0).length });
    }
    return out;
  }, [asistencias]);

  const ranking = useMemo(() => {
    const m = month || currentMonth();
    return workers
      .filter((w) => w.rol === "trabajador")
      .map((w) => resumenTrabajador(w, asistencias, m))
      .sort((a, b) => b.descuento - a.descuento);
  }, [workers, asistencias, month]);

  const asistFiltradas = useMemo(() => {
    return asistencias.filter((a) => {
      if (month && monthOf(a.fecha) !== month) return false;
      if (fTrabajador !== "todos" && a.trabajador_id !== fTrabajador) return false;
      if (fEstado === "tardanza" && !(Number(a.minutos_tardanza) > 0)) return false;
      if (fEstado === "a_tiempo" && Number(a.minutos_tardanza) > 0) return false;
      return true;
    }).sort((a, b) => (b.fecha + (b.hora_entrada || "")).localeCompare(a.fecha + (a.hora_entrada || "")));
  }, [asistencias, month, fTrabajador, fEstado]);

  const workerName = (id) => workers.find((w) => w.id === id)?.nombre || "(eliminado)";
  const workerById = (id) => workers.find((w) => w.id === id);

  // ---------- CRUD trabajadores ----------
  function openWorker(w) {
    setWform(
      w
        ? { ...w, clave: "" }
        : { nombre: "", dni: "", usuario: "", clave: "", telefono: "", sueldo: 1230, hora_entrada: config.hora_entrada_default || "08:00", rol: "trabajador", activo: true }
    );
    setWorkerModal(true);
  }
  async function saveWorker(e) {
    e.preventDefault();
    const f = wform;
    if (!f.nombre.trim() || !f.usuario.trim()) return showToast("Completa nombre y usuario.", true);
    const esNuevo = !workers.some((w) => w.id === f.id);
    if (esNuevo && !f.clave) return showToast("Asigna una contraseña inicial.", true);
    const duplicado = workers.some(
      (w) => w.usuario.toLowerCase() === f.usuario.trim().toLowerCase() && w.id !== f.id
    );
    if (duplicado) return showToast("Ese usuario ya existe. Elige otro.", true);
    const anterior = workers.find((w) => w.id === f.id);
    const guardado = {
      ...f,
      id: f.id || uid(),
      nombre: f.nombre.trim(),
      usuario: f.usuario.trim(),
      clave: f.clave || anterior?.clave || "",
      sueldo: Number(f.sueldo) || 0,
      hora_entrada: String(f.hora_entrada).slice(0, 5),
      dni: f.dni || "",
      telefono: f.telefono || "",
      activo: f.activo !== false,
    };
    const next = esNuevo ? [guardado, ...workers] : workers.map((w) => (w.id === guardado.id ? guardado : w));
    commit(next, asistencias, config);
    await sbUpsertWorker(guardado);
    setWorkerModal(false);
    showToast(esNuevo ? "Trabajador creado" : "Datos actualizados (sueldo incluido)");
  }
  async function toggleActivo(w) {
    if (w.id === user.id) return showToast("No puedes desactivarte a ti mismo.", true);
    const upd = { ...w, activo: !w.activo };
    commit(workers.map((x) => (x.id === w.id ? upd : x)), asistencias, config);
    await sbUpsertWorker(upd);
    showToast(upd.activo ? `${w.nombre} activado` : `${w.nombre} desactivado`);
  }
  async function saveSueldoInline(w, valor) {
    const sueldo = Number(valor);
    if (!sueldo || sueldo < 0) return;
    if (sueldo === Number(w.sueldo)) return;
    // Recalcular descuentos ya registrados con el nuevo valor por minuto
    const valorMinNuevo = calcDescuento(sueldo).valorMinuto;
    const nextA = asistencias.map((a) =>
      a.trabajador_id === w.id
        ? { ...a, descuento: round2((Number(a.minutos_tardanza) || 0) * valorMinNuevo) }
        : a
    );
    const upd = { ...w, sueldo };
    commit(workers.map((x) => (x.id === w.id ? upd : x)), nextA, config);
    await sbUpsertWorker(upd);
    for (const a of nextA.filter((x) => x.trabajador_id === w.id)) await sbUpsertAsistencia(a);
    showToast(`Sueldo de ${w.nombre}: ${money(sueldo)} · valor por minuto S/ ${valorMinNuevo.toFixed(4)}`);
  }

  // ---------- Registro manual / edición (admin) ----------
  function openManual(a) {
    setMform(
      a
        ? { id: a.id, trabajador_id: a.trabajador_id, fecha: a.fecha, hora_entrada: a.hora_entrada || "08:00", hora_salida: a.hora_salida || "" }
        : { trabajador_id: workers.find((w) => w.rol === "trabajador")?.id || "", fecha: todayLima(), hora_entrada: nowTimeLima(), hora_salida: "" }
    );
    setManualModal(true);
  }
  async function saveManual(e) {
    e.preventDefault();
    const f = mform;
    const w = workerById(f.trabajador_id);
    if (!w || !f.fecha || !f.hora_entrada) return showToast("Completa trabajador, fecha y hora de entrada.", true);
    const minutos = minutosTardanza(f.hora_entrada, w.hora_entrada, config.tolerancia_minutos);
    const rec = {
      id: f.id || uid(),
      trabajador_id: f.trabajador_id,
      fecha: f.fecha,
      hora_entrada: String(f.hora_entrada).slice(0, 5),
      hora_salida: f.hora_salida ? String(f.hora_salida).slice(0, 5) : null,
      minutos_tardanza: minutos,
      descuento: descuentoDeRegistro(w.sueldo, minutos),
      metodo: "manual",
    };
    const existe = asistencias.some((a) => a.id === rec.id);
    const next = existe
      ? asistencias.map((a) => (a.id === rec.id ? rec : a)).concat()
      : [rec, ...asistencias.filter((a) => !(a.trabajador_id === rec.trabajador_id && a.fecha === rec.fecha))];
    // Si había otro registro del mismo trabajador+fecha, queda reemplazado
    const limpio = next.filter((a, i, arr) => arr.findIndex((x) => x.trabajador_id === a.trabajador_id && x.fecha === a.fecha) === i);
    commit(workers, limpio, config);
    await sbUpsertAsistencia(rec);
    setManualModal(false);
    showToast(`Registro guardado: ${minutos} min de tardanza · descuento ${money(rec.descuento)}`);
  }
  async function deleteAsistencia(a) {
    if (!confirm(`¿Eliminar la asistencia de ${workerName(a.trabajador_id)} del ${prettyDate(a.fecha)}?`)) return;
    const next = asistencias.filter((x) => x.id !== a.id);
    commit(workers, next, config);
    await sbDeleteAsistencia(a.id);
    showToast("Asistencia eliminada");
  }

  // ---------- Exportaciones ----------
  function exportAsistenciasCSV() {
    const rows = [
      ["Trabajador", "DNI", "Fecha", "Entrada", "Salida", "Min tardanza", "Descuento (S/)", "Método"],
      ...asistFiltradas.map((a) => [
        workerName(a.trabajador_id), workerById(a.trabajador_id)?.dni || "", a.fecha,
        a.hora_entrada || "", a.hora_salida || "", a.minutos_tardanza, a.descuento, a.metodo,
      ]),
    ];
    downloadCSV(`asistencias-${month || "todas"}.csv`, rows);
  }
  function exportReporteCSV() {
    const rows = [
      ["Trabajador", "Sueldo (S/)", "Días asistidos", "Tardanzas", "Minutos tardanza", "Descuento (S/)", "Neto a pagar (S/)"],
      ...ranking.map((r) => [r.worker.nombre, r.sueldo, r.dias, r.tardanzas, r.minutos, r.descuento, r.neto]),
    ];
    downloadCSV(`reporte-${month}.csv`, rows);
  }

  // ---------- Configuración / respaldo ----------
  async function saveConfig(e) {
    e.preventDefault();
    const c = { ...config, ...cform, tolerancia_minutos: Number(cform.tolerancia_minutos) || 0 };
    commit(workers, asistencias, c);
    await sbSaveConfig(c);
    showToast("Configuración guardada");
  }
  function exportBackup() {
    const blob = new Blob([JSON.stringify({ workers, asistencias, config, exportado: new Date().toISOString() }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `respaldo-asistapp-${todayLima()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const data = JSON.parse(reader.result);
        if (!Array.isArray(data.workers) || !Array.isArray(data.asistencias)) throw new Error("formato");
        commit(data.workers, data.asistencias, data.config || config);
        for (const w of data.workers) await sbUpsertWorker(w);
        for (const a of data.asistencias) await sbUpsertAsistencia(a);
        if (data.config) await sbSaveConfig(data.config);
        showToast("Respaldo importado");
      } catch {
        showToast("Archivo no válido. Usa un respaldo exportado por AsistApp.", true);
      }
    };
    reader.readAsText(file);
  }

  // ---------- Render helpers ----------

  function estadoPill(a) {
    if (Number(a.minutos_tardanza) > 0) return <span className="pill warn">Tardanza · {a.minutos_tardanza} min</span>;
    return <span className="pill ok">A tiempo</span>;
  }

  function tablaAsistencias(lista, mostrarTrabajador = true) {
    if (!lista.length) return <div className="empty">Sin registros para este filtro.</div>;
    return (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {mostrarTrabajador && <th>Trabajador</th>}
              <th>Fecha</th><th>Entrada</th><th>Salida</th><th>Tardanza</th><th>Descuento</th><th>Método</th><th>Estado</th>
              {isAdmin && mostrarTrabajador && <th></th>}
            </tr>
          </thead>
          <tbody>
            {lista.map((a) => {
              const w = workerById(a.trabajador_id);
              return (
                <tr key={a.id}>
                  {mostrarTrabajador && (
                    <td>
                      <div className="person-cell">
                        <span className="worker-avatar">{initials(w?.nombre || "?")}</span>
                        <span><b>{w?.nombre || "(sin datos)"}</b><br /><span className="muted small">Entrada {w ? String(w.hora_entrada).slice(0, 5) : "-"}</span></span>
                      </div>
                    </td>
                  )}
                  <td style={{ whiteSpace: "nowrap" }}>{prettyDate(a.fecha)}</td>
                  <td className="bold">{a.hora_entrada || "-"}</td>
                  <td>{a.hora_salida || <span className="pill gray">en turno</span>}</td>
                  <td>{Number(a.minutos_tardanza) > 0 ? `${a.minutos_tardanza} min` : "-"}</td>
                  <td className="bold" style={{ color: Number(a.descuento) > 0 ? "var(--danger)" : "inherit" }}>
                    {Number(a.descuento) > 0 ? money(a.descuento) : "S/ 0.00"}
                  </td>
                  <td><span className="pill brand">{a.metodo === "qr" ? "QR" : a.metodo === "codigo" ? "Código" : "Manual"}</span></td>
                  <td>{estadoPill(a)}</td>
                  {isAdmin && mostrarTrabajador && (
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button className="btn ghost small" onClick={() => openManual(a)}><Pencil size={13} /> Editar</button>{" "}
                      <button className="btn danger small" onClick={() => deleteAsistencia(a)}><Trash2 size={13} /> Borrar</button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  function Desglose({ sueldo }) {
    const c = calcDescuento(sueldo);
    return (
      <div className="calc-steps">
        <div className="calc-step">
          <span className="cs-label"><b>Valor del día</b>{money(sueldo)} ÷ 30 días</span>
          <span className="cs-val">{money(c.valorDia)}</span>
        </div>
        <div className="calc-step">
          <span className="cs-label"><b>Valor de la hora</b>{money(c.valorDia)} ÷ 8 horas = {c.valorHora.toFixed(3)}</span>
          <span className="cs-val">≈ {money(c.valorHora)}</span>
        </div>
        <div className="calc-step highlight">
          <span className="cs-label"><b>Valor del minuto</b>{c.valorHora.toFixed(3)} ÷ 60 minutos ≈ {(c.valorMinuto * 100).toFixed(1)} céntimos</span>
          <span className="cs-val">S/ {c.valorMinuto.toFixed(4)}</span>
        </div>
        <p className="muted small" style={{ margin: "10px 2px 0" }}>
          Descuento de cada registro = <b>minutos de tardanza × S/ {c.valorMinuto.toFixed(4)}</b>.
          La tolerancia configurada ({config.tolerancia_minutos} min) no se descuenta.
        </p>
      </div>
    );
  }

  function Calendario({ worker }) {
    const m = month || currentMonth();
    const [y, mo] = m.split("-").map(Number);
    const dias = new Date(y, mo, 0).getDate();
    const offset = (new Date(y, mo - 1, 1).getDay() + 6) % 7; // lunes = 0
    const hoy = todayLima();
    const cells = [];
    for (let i = 0; i < offset; i++) cells.push(<span key={"e" + i} className="cal-empty" aria-hidden="true" />);
    for (let d = 1; d <= dias; d++) {
      const fecha = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const dow = new Date(fecha + "T12:00:00").getDay();
      const rec = asistencias.find((a) => a.trabajador_id === worker.id && a.fecha === fecha);
      let cls = "", label = "";
      if (dow === 0) cls = "off";
      else if (rec) {
        cls = Number(rec.minutos_tardanza) > 0 ? "late" : "ok";
        label = Number(rec.minutos_tardanza) > 0 ? <span className="mins">+{rec.minutos_tardanza}m</span> : null;
      } else if (fecha < hoy) { cls = "absent"; label = <span className="mins">falta</span>; }
      else if (fecha === hoy) label = <span className="mins">hoy</span>;
      cells.push(
        <div key={d} className={`cal-day ${cls} ${fecha === hoy ? "today" : ""}`} title={prettyDate(fecha)}>
          <span className="cal-num">{d}</span>
          {label}
          <span className="dot" style={{ visibility: rec || (cls === "absent") ? "visible" : "hidden" }} />
        </div>
      );
    }
    return (
      <div className="cal-wrap">
        <div className="cal" role="grid" aria-label={`Calendario ${m}`}>
          {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => <span key={d} className="dow">{d}</span>)}
          {cells}
        </div>
        <div className="legend">
          <span><i style={{ background: "var(--ok)" }} />A tiempo</span>
          <span><i style={{ background: "#dc6803" }} />Tardanza</span>
          <span><i style={{ background: "var(--danger)" }} />Falta (sin registro)</span>
          <span><i style={{ background: "#c9d4ce" }} />Domingo / futuro</span>
        </div>
      </div>
    );
  }

  // ---------- Vistas ----------
  function DashboardAdmin() {
    const maxBar = Math.max(1, ...ultimos7.map((d) => d.total));
    const maxDesc = Math.max(1, ...ranking.map((r) => r.descuento));
    return (
      <>
        <div className="kpis">
          <div className="kpi"><div className="kpi-top"><span className="label">Trabajadores activos</span><span className="icon-chip"><Users /></span></div><div className="value num">{adminStats.activos}</div><div className="hint">Registrados en Personal</div></div>
          <div className="kpi ok"><div className="kpi-top"><span className="label">Asistencias hoy</span><span className="icon-chip"><CalendarCheck2 /></span></div><div className="value num">{adminStats.hoy.length}</div><div className="hint">{adminStats.presentesAhora} aún en turno</div></div>
          <div className="kpi warn"><div className="kpi-top"><span className="label">Tardanzas del mes</span><span className="icon-chip"><AlarmClock /></span></div><div className="value num">{adminStats.tardanzasMes}</div><div className="hint">{adminStats.minutosMes} minutos en total</div></div>
          <div className="kpi danger"><div className="kpi-top"><span className="label">Descuento total del mes</span><span className="icon-chip"><Wallet /></span></div><div className="value num">{money(adminStats.descuentoMes)}</div><div className="hint">Suma de todo el personal</div></div>
        </div>

        <div className="grid2">
          <div className="panel">
            <div className="panel-head">
              <div><h3>Asistencia últimos 7 días</h3><p className="panel-sub" style={{ margin: 0 }}>Registros por día (amarillo = mayoría con tardanza)</p></div>
              <input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: "auto" }} />
            </div>
            <div className="bars">
              {ultimos7.map((d) => (
                <div className="bar-col" key={d.fecha}>
                  <span className="bv">{d.total || ""}</span>
                  <div className={`bar ${d.tardes > d.total / 2 && d.total > 0 ? "late" : ""}`} style={{ height: `${(d.total / maxBar) * 100}%` }} title={`${d.fecha}: ${d.total} asistencias, ${d.tardes} tardanzas`} />
                  <span className="bl">{new Date(d.fecha + "T12:00:00").toLocaleDateString("es-PE", { weekday: "short" })}</span>
                </div>
              ))}
            </div>
            <p className="muted small">Mes de cálculo de KPIs y ranking: <b>{month}</b> (cámbialo en el selector).</p>
          </div>

          <div className="panel">
            <h3>Descuento por trabajador</h3>
            <p className="panel-sub">Ranking del mes · {money(adminStats.descuentoMes)} en total</p>
            {ranking.filter((r) => r.worker.activo).map((r) => (
              <div key={r.worker.id} style={{ marginBottom: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
                  <span><b>{r.worker.nombre}</b> <span className="muted">· {r.tardanzas} tard. ({r.minutos} min)</span></span>
                  <b style={{ color: r.descuento > 0 ? "var(--danger)" : "inherit" }}>{money(r.descuento)}</b>
                </div>
                <div className="progress"><div style={{ width: `${(r.descuento / maxDesc) * 100}%` }} /></div>
              </div>
            ))}
            {!ranking.length && <p className="muted">Sin trabajadores aún.</p>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div><h3>Registros recientes</h3><p className="panel-sub" style={{ margin: 0 }}>Últimas marcaciones de todo el personal</p></div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn ghost small" onClick={() => setView("qr")}><QrCode size={14} /> Mostrar QR</button>
              <button className="btn primary small" onClick={() => openManual(null)}><Plus size={14} /> Registro manual</button>
            </div>
          </div>
          {tablaAsistencias([...asistencias].sort((a, b) => (b.fecha + (b.hora_entrada || "")).localeCompare(a.fecha + (a.hora_entrada || ""))).slice(0, 8))}
        </div>
      </>
    );
  }

  function DashboardTrabajador() {
    const r = miResumen;
    const c = calcDescuento(user.sueldo);
    const pctDesc = r.sueldo > 0 ? Math.min(100, (r.descuento / r.sueldo) * 100) : 0;
    return (
      <>
        <div className="kpis">
          <div className="kpi ok"><div className="kpi-top"><span className="label">Sueldo neto estimado</span><span className="icon-chip"><Banknote /></span></div><div className="value num">{money(r.neto)}</div><div className="hint">{money(r.sueldo)} − {money(r.descuento)} de descuento</div></div>
          <div className="kpi danger"><div className="kpi-top"><span className="label">Descuento del mes</span><span className="icon-chip"><Wallet /></span></div><div className="value num">{money(r.descuento)}</div><div className="hint">{r.minutos} minutos de tardanza</div></div>
          <div className="kpi warn"><div className="kpi-top"><span className="label">Tardanzas</span><span className="icon-chip"><AlarmClock /></span></div><div className="value num">{r.tardanzas}</div><div className="hint">Veces que llegó tarde</div></div>
          <div className="kpi"><div className="kpi-top"><span className="label">Días asistidos</span><span className="icon-chip"><CalendarDays /></span></div><div className="value num">{r.dias}</div><div className="hint">En {month}</div></div>
          <div className="kpi"><div className="kpi-top"><span className="label">Valor por minuto</span><span className="icon-chip"><Timer /></span></div><div className="value num">S/ {c.valorMinuto.toFixed(4)}</div><div className="hint">≈ {(c.valorMinuto * 100).toFixed(1)} céntimos / min</div></div>
        </div>

        <div className="grid2">
          <div>
            <div className="panel">
              <h3>Últimas marcaciones</h3>
              <p className="panel-sub">Entrada programada: {String(user.hora_entrada).slice(0, 5)} · tolerancia {config.tolerancia_minutos} min</p>
              {tablaAsistencias([...misAsistencias].sort((a, b) => (b.fecha + (b.hora_entrada || "")).localeCompare(a.fecha + (a.hora_entrada || ""))).slice(0, 6), false)}
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                <button className="btn ghost small" onClick={() => setView("mias")}>Ver todas mis asistencias</button>
                <button className="btn ghost small" onClick={() => setView("calendario")}><CalendarDays size={15} /> Ver mi calendario</button>
              </div>
            </div>
          </div>
          <div>
            <div className="panel">
              <h3>Así se calcula tu descuento</h3>
              <p className="panel-sub">Con tu sueldo actual de {money(user.sueldo)}</p>
              <Desglose sueldo={user.sueldo} />
              <div style={{ marginTop: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
                  <span>Descuento del mes sobre tu sueldo</span><b>{pctDesc.toFixed(1)}%</b>
                </div>
                <div className="progress"><div style={{ width: `${pctDesc}%` }} /></div>
                <p className="muted small" style={{ margin: "4px 0 0" }}>Neto estimado a pagar: <b style={{ color: "var(--ok)" }}>{money(r.neto)}</b></p>
              </div>
            </div>
            <div className="panel" style={{ background: "var(--navy)", color: "#c3d2de", borderColor: "var(--navy)" }}>
              <h3 style={{ color: "#fff" }}>Registro de asistencia con QR</h3>
              <p style={{ color: "#a9bfd1", fontSize: 14, lineHeight: 1.55 }}>En el minimarket encontrará un código QR en pantalla. Ábralo con su cámara para registrar su entrada y, al finalizar su turno, vuelva a escanear para registrar la salida.</p>
              <button className="btn accent" onClick={() => setView("escanear")}><ScanLine size={17} /> Escanear QR ahora</button>
            </div>
          </div>
        </div>
      </>
    );
  }

  // JSX directo (no componente interno): React conserva el mismo nodo <video> entre
  // re-renderizados, así la cámara nunca se pierde ni parpadea.
  const vistaEscanear = (
      <div className="panel" style={{ maxWidth: 640, margin: "0 auto" }}>
        <h3 style={{ textAlign: "center" }}>Registrar asistencia</h3>
        <p className="panel-sub" style={{ textAlign: "center" }}>
          Apunte su cámara al código QR que muestra la administración. Para registrar la salida, vuelva a escanear al finalizar su turno.
        </p>
        <div className="scanner-wrap">
          {/* Video: fuente de cámara (oculto visualmente). En iPhone el <video> a veces no pinta
              aunque la pista esté activa; por eso la vista previa se dibuja en el canvas. */}
          <video
            ref={(el) => {
              videoRef.current = el;
              if (el) {
                el.muted = true;
                el.defaultMuted = true;
                el.setAttribute("muted", "");
                el.setAttribute("playsinline", "");
                el.setAttribute("webkit-playsinline", "");
                el.autoplay = true;
                el.playsInline = true;
              }
            }}
            className="scanner-video-source"
            autoPlay
            playsInline
            muted
            aria-hidden="true"
          />
          <canvas ref={canvasRef} className="scanner-video" aria-label="Vista previa de la cámara" />
          {!scanning && (
            <div className="scanner-placeholder">
              <ScanLine size={44} strokeWidth={1.5} />
              <p style={{ margin: 0 }}>
                {scanStatus === "starting"
                  ? "Iniciando la cámara… conceda el permiso si el navegador lo solicita."
                  : scanStatus === "error"
                    ? "La cámara no pudo iniciar. Revise el mensaje inferior o use el código manual."
                    : "La cámara está apagada. Pulse “Abrir cámara y escanear”."}
              </p>
            </div>
          )}
          {scanning && (
            <>
              <div className="viewfinder" aria-hidden="true" />
              <div className="scan-status-badge" role="status">
                <span className="pulse-dot" aria-hidden="true" />
                Escaneando… apunte al QR
              </div>
            </>
          )}
        </div>
        {videoDebug && (
          <p className="muted small" style={{ textAlign: "center", margin: "8px 0 0" }}>
            Cámara: {videoDebug}
          </p>
        )}
        {scanStatus === "starting" && (
          <p style={{ textAlign: "center", fontWeight: 650, color: "var(--accent-dark)", margin: "12px 0 0" }}>
            Iniciando cámara…
          </p>
        )}
        <div className="scan-actions">
          {!scanning ? (
            <button className="btn primary" onClick={startScan} disabled={scanStatus === "starting"}>
              <Camera size={18} /> {scanStatus === "starting" ? "Iniciando cámara…" : "Abrir cámara y escanear"}
            </button>
          ) : (
            <>
              <button className="btn ghost" onClick={switchCamera}>
                <SwitchCamera size={17} /> Cambiar cámara ({facing === "environment" ? "Trasera" : "Frontal"})
              </button>
              {hasTorch && (
                <button
                  className={`btn ${torchOn ? "accent" : "ghost"}`}
                  onClick={toggleTorch}
                  aria-pressed={torchOn}
                >
                  <Flashlight size={17} /> Linterna {torchOn ? "encendida" : "apagada"}
                </button>
              )}
              <button className="btn danger" onClick={() => { stopScan(); }}><X size={17} /> Cerrar cámara</button>
            </>
          )}
        </div>

        {scanResult && (
          <div className={`result-card ${scanResult.type}`}>
            {scanResult.type === "err" ? <XCircle size={22} /> : scanResult.type === "late" ? <AlertTriangle size={22} /> : <CheckCircle2 size={22} />}
            <div>
              <h4>{scanResult.titulo}</h4>
              <p>{scanResult.detalle}</p>
            </div>
          </div>
        )}

        <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "24px 0" }} />
        <h3 style={{ textAlign: "center" }}>Alternativa sin cámara: código manual</h3>
        <p className="panel-sub" style={{ textAlign: "center" }}>El QR del mostrador muestra un código de 6 dígitos que se renueva cada 5 minutos. Ingréselo a continuación.</p>
        <div style={{ display: "flex", gap: 10, maxWidth: 380, margin: "0 auto" }}>
          <input
            className="input"
            style={{ textAlign: "center", fontSize: 20, letterSpacing: 4, fontWeight: 800 }}
            inputMode="numeric" maxLength={6} placeholder="000000"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value.replace(/\D/g, ""))}
            onKeyDown={(e) => e.key === "Enter" && handleManualCode()}
          />
          <button className="btn accent" onClick={handleManualCode}><Fingerprint size={17} /> Marcar</button>
        </div>
      </div>
  );

  const vistaQrAdmin = (
      <div className="panel qr-box" ref={qrPanelRef} style={{ maxWidth: 680, margin: "0 auto" }}>
        <h3 style={{ fontSize: 22 }}>QR del mostrador · {config.nombre_negocio}</h3>
        <p className="panel-sub">
          Deja esta pantalla visible en el celular del minimarket. Cada trabajador lo escanea desde su propia app para marcar entrada/salida.
        </p>
        {qrImg ? (
          <div className="qr-frame"><img src={qrImg} alt="QR de asistencia" /></div>
        ) : (
          <p className="muted">Generando QR…</p>
        )}
        <div>
          <div className="manual-code">{qrData?.codigo || "------"}</div>
          <p className="muted small" style={{ margin: 0 }}>Código manual para quien no pueda abrir la cámara</p>
        </div>
        <QrRefreshCountdown />
        <p className="muted small">Fecha válida: {qrData ? prettyDate(qrData.fecha) : prettyDate(todayLima())} · Solo sirve hoy, en este negocio.</p>
        <div className="scan-actions">
          <button className="btn primary" onClick={() => qrPanelRef.current?.requestFullscreen?.().catch(() => {})}><Maximize2 size={16} /> Pantalla completa</button>
          <button className="btn ghost" onClick={async () => { const d = await makeQrData(config); setQrData(d); setQrImg(await QRCode.toDataURL(d.payload, { width: 640, margin: 2 })); showToast("Código QR renovado"); }}><RefreshCw size={16} /> Renovar ahora</button>
        </div>
      </div>
  );

  function VistaPersonal() {
    const lista = workers.filter((w) => w.rol === "trabajador").concat(workers.filter((w) => w.rol === "admin"));
    return (
      <div className="panel">
        <div className="panel-head">
          <div><h3>Personal</h3><p className="panel-sub" style={{ margin: 0 }}>El sueldo se puede editar aquí mismo: se recalculan los descuentos ya registrados.</p></div>
          <button className="btn primary" onClick={() => openWorker(null)}><Plus size={16} /> Nuevo trabajador</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Trabajador</th><th>Usuario / DNI</th><th>Teléfono</th><th>Hora entrada</th><th>Sueldo mensual</th><th>Valor / minuto</th><th>Estado</th><th></th></tr></thead>
            <tbody>
              {lista.map((w) => (
                <tr key={w.id}>
                  <td>
                    <div className="person-cell">
                      <span className="worker-avatar">{initials(w.nombre)}</span>
                      <span><b>{w.nombre}</b> {w.rol === "admin" && <span className="pill brand">Admin</span>}<br /><span className="muted small">{w.dni || ""}</span></span>
                    </div>
                  </td>
                  <td><code>{w.usuario}</code></td>
                  <td>{w.telefono || "-"}</td>
                  <td className="bold">{String(w.hora_entrada).slice(0, 5)}</td>
                  <td>
                    {w.rol === "trabajador" ? (
                      <span className="sueldo-edit">
                        <span className="muted">S/</span>
                        <input
                          key={w.id + "-" + w.sueldo}
                          className="input" type="number" min="0" step="10" defaultValue={w.sueldo}
                          onBlur={(e) => saveSueldoInline(w, e.target.value)}
                          title="Escribe el nuevo sueldo y sal del campo para guardar"
                        />
                      </span>
                    ) : <span className="muted small">—</span>}
                  </td>
                  <td>{w.rol === "trabajador" ? `S/ ${calcDescuento(w.sueldo).valorMinuto.toFixed(4)}` : "-"}</td>
                  <td>{w.activo ? <span className="pill ok">Activo</span> : <span className="pill danger">Desactivado</span>}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button className="btn ghost small" onClick={() => openWorker(w)}><Pencil size={13} /> Editar</button>{" "}
                    <button className={`btn small ${w.activo ? "danger" : "ghost"}`} onClick={() => toggleActivo(w)}>{w.activo ? "Desactivar" : "Activar"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted small">Para cambiar la contraseña de un trabajador: Editar → deja la nueva contraseña en el campo “Contraseña” (vacío = no cambia).</p>
      </div>
    );
  }

  function VistaReportes() {
    const totalDesc = round2(ranking.reduce((s, r) => s + r.descuento, 0));
    const totalMin = ranking.reduce((s, r) => s + r.minutos, 0);
    const totalNeto = round2(ranking.reduce((s, r) => s + r.neto, 0));
    return (
      <div className="panel">
        <div className="panel-head">
          <div>
            <h3>Reporte mensual · {month}</h3>
            <p className="panel-sub" style={{ margin: 0 }}>Descuento total del personal: <b style={{ color: "var(--danger)" }}>{money(totalDesc)}</b> · {totalMin} minutos de tardanza · Neto total {money(totalNeto)}</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end" }}>
            <div className="field" style={{ margin: 0 }}>
              <label>Mes</label>
              <input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} />
            </div>
            <button className="btn ghost no-print" onClick={exportReporteCSV}><Download size={15} /> Exportar CSV</button>
            <button className="btn primary no-print" onClick={() => window.print()}><Printer size={15} /> Imprimir</button>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Trabajador</th><th>Sueldo</th><th>Días</th><th>Tardanzas</th><th>Minutos</th><th>Valor/min</th><th>Descuento</th><th>Neto a pagar</th></tr></thead>
            <tbody>
              {ranking.map((r) => (
                <tr key={r.worker.id}>
                  <td><b>{r.worker.nombre}</b> {!r.worker.activo && <span className="pill gray">inactivo</span>}</td>
                  <td>{money(r.sueldo)}</td>
                  <td>{r.dias}</td>
                  <td>{r.tardanzas ? <span className="pill warn">{r.tardanzas} veces</span> : <span className="pill ok">ninguna</span>}</td>
                  <td className="bold">{r.minutos} min</td>
                  <td>S/ {r.valorMinuto.toFixed(4)}</td>
                  <td className="bold" style={{ color: r.descuento > 0 ? "var(--danger)" : "inherit" }}>{money(r.descuento)}</td>
                  <td className="bold" style={{ color: "var(--ok)" }}>{money(r.neto)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td><b>TOTALES</b></td><td></td><td></td><td></td>
                <td><b>{totalMin} min</b></td><td></td>
                <td><b style={{ color: "var(--danger)" }}>{money(totalDesc)}</b></td>
                <td><b style={{ color: "var(--ok)" }}>{money(totalNeto)}</b></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="muted small">El neto = sueldo mensual − descuento por tardanzas del mes. Cada trabajador ve solo su propio descuento en su panel.</p>
      </div>
    );
  }

  function VistaConfig() {
    if (!cform) return null;
    return (
      <div className="grid2e">
        <form className="panel" onSubmit={saveConfig}>
          <h3>Configuración del negocio</h3>
          <p className="panel-sub">Estos datos se usan para generar y validar los QR.</p>
          <div className="field"><label>Nombre del negocio</label><input className="input" value={cform.nombre_negocio} onChange={(e) => setCform({ ...cform, nombre_negocio: e.target.value })} /></div>
          <div className="grid-form">
            <div className="field"><label>Tolerancia (minutos sin descuento)</label><input type="number" min="0" max="120" className="input" value={cform.tolerancia_minutos} onChange={(e) => setCform({ ...cform, tolerancia_minutos: e.target.value })} /></div>
            <div className="field"><label>Hora de entrada por defecto</label><input type="time" className="input" value={String(cform.hora_entrada_default).slice(0, 5)} onChange={(e) => setCform({ ...cform, hora_entrada_default: e.target.value })} /></div>
          </div>
          <div className="field"><label>Secreto del QR (debe coincidir en admin y trabajadores: ya viene compartido)</label><input className="input" value={cform.token_secreto} onChange={(e) => setCform({ ...cform, token_secreto: e.target.value })} /></div>
          <button className="btn primary" type="submit"><Settings size={15} /> Guardar configuración</button>
          <p className="muted small" style={{ marginTop: 12 }}>Si cambias el secreto, los QR anteriores dejan de servir al instante (los nuevos se generan con el nuevo secreto en todos los dispositivos).</p>
        </form>

        <div>
          <div className="panel">
            <h3>Respaldo de datos</h3>
            <p className="panel-sub">Descarga todo (personal, asistencias y configuración) y guárdalo. Puedes reimportarlo cuando quieras.</p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="btn primary" onClick={exportBackup}><Download size={15} /> Exportar respaldo (JSON)</button>
              <label className="btn ghost" style={{ cursor: "pointer" }}>
                <Upload size={15} /> Importar respaldo
                <input type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importBackup(e.target.files[0])} />
              </label>
            </div>
            <p className="muted small" style={{ marginTop: 12 }}>
              Fuente de datos actual: <b>{dataSource === "supabase" ? "Supabase (en la nube)" : "Local (este navegador)"}</b>.
              {dataSource === "local" && " Si Supabase no responde, la app sigue trabajando con los datos de este equipo."}
            </p>
          </div>
          <div className="panel">
            <h3>Ejemplo del cálculo</h3>
            <p className="panel-sub">Con un sueldo de S/ 1,230:</p>
            <Desglose sueldo={1230} />
          </div>
        </div>
      </div>
    );
  }

  function VistaAsistenciasAdmin() {
    return (
      <div className="panel">
        <div className="panel-head">
          <div><h3>Asistencias del personal</h3><p className="panel-sub" style={{ margin: 0 }}>{asistFiltradas.length} registros</p></div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn ghost small" onClick={exportAsistenciasCSV}><Download size={14} /> Exportar CSV</button>
            <button className="btn primary small" onClick={() => openManual(null)}><Plus size={14} /> Registro manual</button>
          </div>
        </div>
        <div className="toolbar no-print">
          <div className="field"><label>Mes</label><input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
          <div className="field"><label>Trabajador</label>
            <select className="input" value={fTrabajador} onChange={(e) => setFTrabajador(e.target.value)}>
              <option value="todos">Todos</option>
              {workers.filter((w) => w.rol === "trabajador").map((w) => <option key={w.id} value={w.id}>{w.nombre}</option>)}
            </select>
          </div>
          <div className="field"><label>Estado</label>
            <select className="input" value={fEstado} onChange={(e) => setFEstado(e.target.value)}>
              <option value="todos">Todos</option>
              <option value="tardanza">Solo tardanzas</option>
              <option value="a_tiempo">A tiempo</option>
            </select>
          </div>
        </div>
        {tablaAsistencias(asistFiltradas)}
      </div>
    );
  }

  function VistaMisAsistencias() {
    const lista = misAsistencias
      .filter((a) => !month || monthOf(a.fecha) === month)
      .sort((a, b) => (b.fecha + (b.hora_entrada || "")).localeCompare(a.fecha + (a.hora_entrada || "")));
    return (
      <div className="panel">
        <div className="panel-head">
          <div><h3>Mis asistencias</h3><p className="panel-sub" style={{ margin: 0 }}>Descuento de este mes: <b style={{ color: "var(--danger)" }}>{money(miResumen?.descuento || 0)}</b> · {miResumen?.minutos || 0} min de tardanza</p></div>
          <input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: "auto" }} />
        </div>
        {tablaAsistencias(lista, false)}
      </div>
    );
  }

  function VistaCalendario() {
    const r = miResumen;
    return (
      <div className="panel" style={{ maxWidth: 860, margin: "0 auto" }}>
        <div className="panel-head">
          <div>
            <h3>Mi calendario</h3>
            <p className="panel-sub" style={{ margin: 0 }}>
              Tus asistencias, tardanzas y faltas del mes · <b style={{ color: "var(--danger)" }}>{money(r?.descuento || 0)}</b> de descuento ({r?.minutos || 0} min)
            </p>
          </div>
          <input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: "auto" }} />
        </div>
        <div className="cal-compact">
          <Calendario worker={user} />
        </div>
      </div>
    );
  }

  // ---------- Pantallas ----------
  if (loading) {
    return (
      <div className="loading">
        <div style={{ textAlign: "center" }}><div className="spin" />Cargando AsistApp…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="login-wrap">
        <form
          className="login-card"
          onSubmit={(e) => { e.preventDefault(); doLogin(loginForm.usuario, loginForm.clave); }}
        >
          <div className="login-brand">
            <span className="brand-mark"><ShieldCheck size={24} /></span>
            <b>AsistApp</b>
            <span>{config.nombre_negocio}</span>
          </div>
          <h2>Iniciar sesión</h2>
          {loginError && <div className="error-box"><AlertTriangle size={17} /><span>{loginError}</span></div>}
          <div className="field">
            <label>Usuario</label>
            <input className="input" value={loginForm.usuario} onChange={(e) => setLoginForm({ ...loginForm, usuario: e.target.value })} autoComplete="username" placeholder="Usuario" autoFocus />
          </div>
          <div className="field">
            <label>Contraseña</label>
            <input className="input" type="password" value={loginForm.clave} onChange={(e) => setLoginForm({ ...loginForm, clave: e.target.value })} autoComplete="current-password" placeholder="Contraseña" />
          </div>
          <button className="btn primary block" type="submit">Ingresar</button>
        </form>
        {toast && <div className={`toast ${toast.isErr ? "err" : ""}`}>{toast.msg}</div>}
      </div>
    );
  }

  const navAdmin = [
    { id: "dashboard", label: "Panel general", icon: <LayoutDashboard /> },
    { id: "asistencias", label: "Asistencias", icon: <CalendarCheck2 /> },
    { id: "personal", label: "Personal y sueldos", icon: <Users /> },
    { id: "reportes", label: "Reportes", icon: <BarChart3 /> },
    { id: "qr", label: "QR del mostrador", icon: <QrCode /> },
    { id: "config", label: "Configuración", icon: <Settings /> },
  ];
  const navTrabajador = [
    { id: "dashboard", label: "Mi panel", icon: <LayoutDashboard /> },
    { id: "calendario", label: "Mi calendario", icon: <CalendarDays /> },
    { id: "escanear", label: "Escanear QR", icon: <ScanLine /> },
    { id: "mias", label: "Mis asistencias", icon: <CalendarCheck2 /> },
  ];
  const nav = isAdmin ? navAdmin : navTrabajador;
  const titulos = {
    dashboard: isAdmin ? "Panel de administración" : "Mi panel",
    asistencias: "Asistencias del personal",
    personal: "Personal y sueldos",
    reportes: "Reportes y descuentos",
    qr: "QR para registrar asistencia",
    config: "Configuración",
    calendario: "Mi calendario",
    escanear: "Escanear QR",
    mias: "Mis asistencias",
  };

  return (
    <div className="shell">
      {/* Barra superior solo móvil: botón hamburguesa */}
      <div className="mobile-bar">
        <button
          type="button"
          className="hamburger-btn"
          aria-label="Abrir menú"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          <Menu size={22} />
        </button>
        <span className="brand-mark" style={{ width: 32, height: 32 }}><ShieldCheck size={17} /></span>
        <span className="mobile-bar-text"><b>AsistApp</b><span>{config.nombre_negocio}</span></span>
      </div>

      {menuOpen && (
        <div className="drawer-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      )}

      <aside className={`sidebar ${menuOpen ? "open" : ""}`}>
        <div className="brand">
          <span className="brand-mark"><ShieldCheck size={19} /></span>
          <span className="brand-text"><b>AsistApp</b><span>{config.nombre_negocio}</span></span>
          <button
            type="button"
            className="icon-btn menu-close"
            aria-label="Cerrar menú"
            onClick={() => setMenuOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
        <nav className="main-nav" aria-label="Navegación principal">
          {nav.map((n) => (
            <button
              key={n.id}
              className={`nav-btn ${view === n.id ? "active" : ""}`}
              onClick={() => { setView(n.id); setMenuOpen(false); }}
              title={n.label}
            >
              {n.icon}<span className="nav-label">{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="side-user">
          <b>{user.nombre}</b>
          <span className="role">{isAdmin ? "Administración" : `Trabajador · entrada ${String(user.hora_entrada).slice(0, 5)}`}</span>
          <div style={{ marginTop: 10 }}>
            <button className="btn ghost small block" onClick={logout} title="Cerrar sesión"><LogOut size={15} /><span className="nav-label">Cerrar sesión</span></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <h1>{titulos[view] || "AsistApp"}</h1>
            <p className="muted">
              {isAdmin
                ? "Asistencia y descuentos de todo el personal."
                : "Su asistencia, sus tardanzas y su descuento."}
            </p>
          </div>
          <LiveClock />
        </div>

        {view === "dashboard" && (isAdmin ? <DashboardAdmin /> : <DashboardTrabajador />)}
        {view === "asistencias" && isAdmin && <VistaAsistenciasAdmin />}
        {view === "personal" && isAdmin && <VistaPersonal />}
        {view === "reportes" && isAdmin && <VistaReportes />}
        {view === "qr" && isAdmin && vistaQrAdmin}
        {view === "config" && isAdmin && <VistaConfig />}
        {view === "calendario" && !isAdmin && <VistaCalendario />}
        {view === "escanear" && !isAdmin && vistaEscanear}
        {view === "mias" && !isAdmin && <VistaMisAsistencias />}
      </main>

      {/* Modal trabajador */}
      {workerModal && wform && (
        <div className="modal-bg" onClick={() => setWorkerModal(false)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={saveWorker}>
            <div className="close-row">
              <div><h3>{workers.some((w) => w.id === wform.id) ? "Editar trabajador" : "Nuevo trabajador"}</h3>
              <p className="muted small" style={{ margin: "2px 0 0" }}>El sueldo define su valor por minuto de descuento.</p></div>
              <button type="button" className="icon-btn" aria-label="Cerrar" onClick={() => setWorkerModal(false)}><X size={17} /></button>
            </div>
            <div className="grid-form" style={{ marginTop: 16 }}>
              <div className="field full"><label>Nombre completo *</label><input className="input" value={wform.nombre} onChange={(e) => setWform({ ...wform, nombre: e.target.value })} required /></div>
              <div className="field"><label>DNI</label><input className="input" value={wform.dni || ""} onChange={(e) => setWform({ ...wform, dni: e.target.value })} /></div>
              <div className="field"><label>Teléfono</label><input className="input" value={wform.telefono || ""} onChange={(e) => setWform({ ...wform, telefono: e.target.value })} /></div>
              <div className="field"><label>Usuario (para ingresar) *</label><input className="input" value={wform.usuario} onChange={(e) => setWform({ ...wform, usuario: e.target.value })} required /></div>
              <div className="field"><label>Contraseña {workers.some((w) => w.id === wform.id) ? "(vacío = no cambia)" : "*"}</label><input className="input" value={wform.clave} onChange={(e) => setWform({ ...wform, clave: e.target.value })} autoComplete="new-password" /></div>
              <div className="field"><label>Sueldo mensual (S/) *</label><input className="input" type="number" min="0" step="0.01" value={wform.sueldo} onChange={(e) => setWform({ ...wform, sueldo: e.target.value })} required /></div>
              <div className="field"><label>Hora de entrada</label><input className="input" type="time" value={String(wform.hora_entrada).slice(0, 5)} onChange={(e) => setWform({ ...wform, hora_entrada: e.target.value })} /></div>
              <div className="field"><label>Rol</label>
                <select className="input" value={wform.rol} onChange={(e) => setWform({ ...wform, rol: e.target.value })}>
                  <option value="trabajador">Trabajador</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>
              <div className="field"><label>Estado</label>
                <select className="input" value={String(wform.activo !== false)} onChange={(e) => setWform({ ...wform, activo: e.target.value === "true" })}>
                  <option value="true">Activo</option>
                  <option value="false">Desactivado</option>
                </select>
              </div>
            </div>
            {Number(wform.sueldo) > 0 && (
              <p className="muted small" style={{ marginTop: 4 }}>
                Con S/ {Number(wform.sueldo).toLocaleString("es-PE", { minimumFractionDigits: 2 })} el minuto vale <b>S/ {calcDescuento(wform.sueldo).valorMinuto.toFixed(4)}</b> de descuento.
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setWorkerModal(false)}>Cancelar</button>
              <button type="submit" className="btn primary">Guardar</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal registro manual */}
      {manualModal && mform && (
        <div className="modal-bg" onClick={() => setManualModal(false)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={saveManual}>
            <div className="close-row">
              <div><h3>{mform.id ? "Editar asistencia" : "Registro manual de asistencia"}</h3>
              <p className="muted small" style={{ margin: "2px 0 0" }}>Úsalo si alguien no pudo escanear el QR.</p></div>
              <button type="button" className="icon-btn" aria-label="Cerrar" onClick={() => setManualModal(false)}><X size={17} /></button>
            </div>
            <div className="grid-form" style={{ marginTop: 16 }}>
              <div className="field full"><label>Trabajador *</label>
                <select className="input" value={mform.trabajador_id} onChange={(e) => setMform({ ...mform, trabajador_id: e.target.value })} required>
                  <option value="">Selecciona…</option>
                  {workers.filter((w) => w.rol === "trabajador").map((w) => <option key={w.id} value={w.id}>{w.nombre} (entrada {String(w.hora_entrada).slice(0, 5)})</option>)}
                </select>
              </div>
              <div className="field"><label>Fecha *</label><input type="date" className="input" value={mform.fecha} onChange={(e) => setMform({ ...mform, fecha: e.target.value })} required /></div>
              <div className="field"><label>Hora de entrada *</label><input type="time" className="input" value={mform.hora_entrada} onChange={(e) => setMform({ ...mform, hora_entrada: e.target.value })} required /></div>
              <div className="field full"><label>Hora de salida (opcional)</label><input type="time" className="input" value={mform.hora_salida || ""} onChange={(e) => setMform({ ...mform, hora_salida: e.target.value })} /></div>
            </div>
            {mform.trabajador_id && mform.hora_entrada && (() => {
              const w = workerById(mform.trabajador_id);
              const mins = minutosTardanza(mform.hora_entrada, w?.hora_entrada || "08:00", config.tolerancia_minutos);
              return (
                <p className="muted small" style={{ marginTop: 6 }}>
                  Tardanza: <b style={{ color: mins > 0 ? "var(--warn)" : "var(--ok)" }}>{mins} min</b> · Descuento: <b>{money(descuentoDeRegistro(w?.sueldo || 0, mins))}</b>
                  {w && <> (minuto a S/ {calcDescuento(w.sueldo).valorMinuto.toFixed(4)})</>}
                </p>
              );
            })()}
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setManualModal(false)}>Cancelar</button>
              <button type="submit" className="btn primary">Guardar registro</button>
            </div>
          </form>
        </div>
      )}

      {toast && <div className={`toast ${toast.isErr ? "err" : ""}`}>{toast.msg}</div>}
    </div>
  );
}

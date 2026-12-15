// Crea las tablas en Supabase y deja solo la cuenta administradora inicial.
// Uso:  npm run setup-db
// Lee DATABASE_URL desde .env.local (o .env.example si no existe).
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const f of [".env.local", ".env.example"]) {
  const p = join(root, f);
  if (existsSync(p)) {
    try { process.loadEnvFile(p); } catch {}
    if (process.env.DATABASE_URL) break;
  }
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL en .env.local");
  process.exit(1);
}

const timeToMin = (t) => {
  const [h, m] = String(t).slice(0, 5).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const minToTime = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
const round2 = (n) => Math.round(n * 100) / 100;
function limaFechaHoy() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const g = (t) => parts.find((p) => p.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

// La conexión directa db.<ref>.supabase.co es solo IPv6; desde redes IPv4
// se usa el pooler compartido (host aws-2-us-east-1 para este proyecto).
const parsed = new URL(url);
const ref = (parsed.hostname.match(/^db\.(.+)\.supabase\.co$/) || [])[1] ||
  (process.env.NEXT_PUBLIC_SUPABASE_URL || "").match(/^https:\/\/([^.]+)\./)?.[1];
const dbPass = decodeURIComponent(parsed.password || "");
const candidates = [
  { label: "directa (IPv6)", opts: { connectionString: url, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 } },
];
if (ref) {
  candidates.push(
    { label: "pooler sesión aws-2-us-east-1", opts: { host: "aws-2-us-east-1.pooler.supabase.com", port: 5432, user: `postgres.${ref}`, password: dbPass, database: "postgres", ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 } },
    { label: "pooler transacción aws-2-us-east-1", opts: { host: "aws-2-us-east-1.pooler.supabase.com", port: 6543, user: `postgres.${ref}`, password: dbPass, database: "postgres", ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 } },
  );
}
let client = null;
for (const c of candidates) {
  const attempt = new pg.Client(c.opts);
  attempt.on("error", () => {});
  try {
    await attempt.connect();
    client = attempt;
    console.log(`Conectado a Supabase Postgres vía ${c.label}`);
    break;
  } catch (e) {
    console.log(`Sin conexión por ${c.label}: ${(e.message || "").slice(0, 110)}`);
    try { await attempt.end(); } catch {}
  }
}
if (!client) {
  console.error("No se pudo conectar. Revisa DATABASE_URL en .env.local");
  process.exit(1);
}

const schema = readFileSync(join(root, "supabase", "schema.sql"), "utf8");
await client.query(schema);
console.log("Tablas creadas/verificadas: trabajadores, asistencias, configuracion");

// Sin perfiles de prueba: el esquema deja solo la cuenta administradora.
// Los trabajadores reales se crean desde la app (Personal y sueldos).
const { rows: workers } = await client.query(
  `select usuario, sueldo, hora_entrada, rol from public.trabajadores order by created_at`
);
console.log("Cuentas en la BD:", workers.map((w) => `${w.usuario} (${w.rol}, S/ ${w.sueldo}, ${w.hora_entrada})`).join(" · ") || "(ninguna)");

const { rows: total } = await client.query(`select count(*)::int c from public.asistencias`);
console.log(`Asistencias registradas: ${total[0].c}`);
await client.end();
console.log("\nListo. Ingresa como administrador: admin / admin123 (cámbiala en Personal y sueldos) y crea ahí a tus trabajadores reales.");

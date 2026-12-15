# AsistApp · Minimarket

App web de asistencia con dos perfiles:

- **Administrador** (el celular del minimarket): login, dashboard de todo el personal,
  asistencias, reportes con descuentos, edición de sueldos y **pantalla con QR** para mostrar.
- **Trabajador**: ve solo sus asistencias, tardanzas y su descuento; escanea el QR **con su cámara**
  (o escribe el código de 6 dígitos) para marcar entrada y salida.

## Cálculo del descuento (el que pediste)

| Concepto | Fórmula | Con S/ 1,230 |
|---|---|---|
| Valor del día | sueldo ÷ 30 | **S/ 41.00** |
| Valor de la hora | valor día ÷ 8 | S/ 5.125 ≈ **S/ 5.13** |
| Valor del minuto | valor hora ÷ 60 | **S/ 0.0854** (≈ 8.5 céntimos) |
| Descuento del registro | minutos de tardanza × valor minuto | 20 min = S/ 1.71 |

- Los minutos de descuento son los que pasan la **tolerancia** (por defecto 10 min, editable en Configuración).
  Si quieres que descuente cada minuto desde el primer minuto, pon la tolerancia en `0`.
- Cada trabajador puede tener un sueldo distinto: el admin lo edita en **Personal y sueldos**
  (también inline en la tabla) y los descuentos ya registrados se recalculan con el nuevo valor por minuto.
- El trabajador ve en su dashboard el desglose completo con **su** sueldo, su descuento del mes y el neto estimado.
  El admin ve el mismo cálculo agregado de todo el personal en Dashboard y Reportes.

## Base de datos (Supabase)

Tablas creadas con `scripts/setup-db.mjs` (también tienes el SQL listo para pegar en Supabase → SQL Editor en `supabase/schema.sql`):

- `trabajadores` — id, nombre, dni, usuario, clave, teléfono, sueldo, hora_entrada, rol (`admin`/`trabajador`), activo
- `asistencias` — trabajador_id, fecha, hora_entrada, hora_salida, minutos_tardanza, descuento, metodo (`qr`/`codigo`/`manual`); único por trabajador+día
- `configuracion` — nombre del negocio, tolerancia, hora por defecto, secreto del QR

La app lee/escribe con la **anon key** (`NEXT_PUBLIC_SUPABASE_*`) y tiene un **respaldo local automático**:
si Supabase no responde, sigue funcionando con los datos del navegador (y exportando respaldo JSON).

> Seguridad: el login es propio de la app contra la tabla `trabajadores` y las políticas RLS son permisivas
> para la anon key. Antes de producción: rota la contraseña de Postgres (esta estuvo en el `.env.example`),
> cambia la contraseña inicial del administrador y migra el login a Supabase Auth.

## Cuenta inicial (sin perfiles de prueba)

La base de datos queda **vacía de personal de prueba**: solo existe la cuenta administradora inicial.

| Usuario | Clave inicial | Rol |
|---|---|---|
| `admin` | `admin123` | Administrador |

Ingresa con esa cuenta, cambia su contraseña en **Personal y sueldos → Editar**, y crea ahí a tus
trabajadores reales (nombre, DNI, usuario, contraseña, sueldo y hora de entrada). No hay accesos
rápidos ni datos de demostración en la app.

## Cómo correrla

```bash
# 1) Variables (ya viene un .env.local creado desde tu .env.example original)
#    Revisa que DATABASE_URL y NEXT_PUBLIC_SUPABASE_* sean los tuyos.

# 2) (Una sola vez) crear tablas en Supabase y dejar solo la cuenta administradora
npm install
npm run setup-db

# 3) Desarrollo
npm run dev        # http://localhost:3000
```

### Despliegue en Vercel (ya preparado)

El proyecto incluye `vercel.json` (Next.js, región `iad1`, cabeceras de seguridad con cámara permitida
para el propio dominio), `.vercelignore` (excluye `.env.local` y artefactos) y `.nvmrc` (Node 20).

1. **Variables en Vercel** — en el proyecto → *Settings → Environment Variables* crea, para
   *Production* (y *Preview* si quieres):
   - `NEXT_PUBLIC_SUPABASE_URL` = la URL de tu proyecto Supabase
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = tu anon/publishable key
   (`DATABASE_URL` **no** va en Vercel: solo se usa localmente con `npm run setup-db`.)
2. **Desplegar** — cualquiera de estas dos vías:
   - *GitHub:* sube esta carpeta a un repo y en [vercel.com](https://vercel.com) elige
     *Add New → Project → Import*; Vercel detecta Next.js (`npm install` + `npm run build`) y despliega.
   - *CLI:* `npm i -g vercel`, luego en esta carpeta `vercel --prod` e inicia sesión cuando lo pida.
3. Al terminar, Vercel te dará la URL `https://…vercel.app`. Ábrela en el celular del minimarket y en
   el de los trabajadores: la **cámara solo funciona en HTTPS** (o en `localhost`), y el dominio de
   Vercel ya es HTTPS, así que el escaneo QR funcionará sin pasos extra. No hay que cambiar nada en
   Supabase al cambiar de dominio (la app usa la Data API con la anon key, sin redirecciones de Auth).

Para publicar en otro hosting: sube el proyecto, define las mismas variables públicas
`NEXT_PUBLIC_SUPABASE_*` en su panel y despliega con `npm run build`.

## Flujo diario

1. **Admin** abre AsistApp en el celular del minimarket → `QR del mostrador` → deja el QR en pantalla
   (botón Pantalla completa). El QR rota cada 5 minutos y también hay un código manual de 6 dígitos.
2. **Trabajador** entra con su usuario → `Escanear QR` → abre la cámara y apunta al QR del minimarket.
   Se registra la entrada (con tardanza y descuento calculados al instante). Al salir, vuelve a escanear.
3. **Admin** revisa Dashboard/Reportes: tardanzas, minutos y descuento de cada uno; exporta CSV o imprime.

Sin cámara, el trabajador escribe el código de 6 dígitos del QR.

Si alguien no pudo escanear, el admin puede crear/editar el registro a mano en **Asistencias → Registro manual**.

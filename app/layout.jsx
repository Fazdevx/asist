import "./globals.css";

export const metadata = {
  title: "AsistApp · Asistencia Minimarket",
  description:
    "Control de asistencia con QR, tardanzas y cálculo de descuento por minuto para el minimarket.",
  manifest: "/manifest.webmanifest",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f2e25",
};

export default function RootLayout({ children }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}

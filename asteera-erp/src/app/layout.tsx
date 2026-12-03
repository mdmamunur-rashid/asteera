import "./globals.css";
import type { ReactNode } from "react";
import type { Viewport } from "next";

export const metadata = { title: "Asteera ERP" };

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

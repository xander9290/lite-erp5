import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = { title: "Lite ERP" };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Lo guarda ThemeToggle; sin valor, decide el modo del sistema.
  const theme = (await cookies()).get("theme")?.value;
  return (
    <html
      lang="es"
      className={inter.variable}
      data-theme={theme === "zephyr" || theme === "zephyr-dark" ? theme : undefined}
    >
      <body>{children}</body>
    </html>
  );
}

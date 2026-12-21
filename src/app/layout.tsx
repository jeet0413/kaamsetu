import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { icons: { icon: "/icon.svg" }, title: "KaamSetu", description: "Service jobs, warranties and payments for Indian service businesses" };
export const viewport: Viewport = { themeColor: "#0f766e", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}

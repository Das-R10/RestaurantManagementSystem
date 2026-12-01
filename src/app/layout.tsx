import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TableOps AI — Restaurant & Cafe Operating System",
  description:
    "Multi-tenant AI operations OS for independent cafes, bistros, and full-service restaurants.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "TableOps POS",
    statusBarStyle: "default",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-[#FAFAF9] text-[#1C1917] dark:bg-[#111110] dark:text-stone-100">
        {children}
      </body>
    </html>
  );
}

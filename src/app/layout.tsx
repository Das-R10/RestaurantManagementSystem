import type { Metadata, Viewport } from "next";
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

const appOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim()
  ? process.env.NEXT_PUBLIC_APP_URL.trim()
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : undefined;

export const metadata: Metadata = {
  ...(appOrigin ? { metadataBase: new URL(appOrigin) } : {}),
  title: {
    default: "RMS — Restaurant Management System",
    template: "%s · RMS",
  },
  description:
    "An intelligent restaurant management and operations platform for cafes, bistros, and multi-branch hospitality.",
  applicationName: "RMS",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/favicon.ico",
    apple: "/branding/rms-icon-192.png",
  },
  openGraph: {
    title: "RMS — Restaurant Management System",
    description:
      "An intelligent, AI-powered operating system for restaurants, cafes, and hospitality businesses.",
    siteName: "RMS",
    type: "website",
    images: [
      {
        url: "/branding/rms-logo.png",
        width: 882,
        height: 733,
        alt: "RMS — Restaurant Management System",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "RMS",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#C2410C",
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

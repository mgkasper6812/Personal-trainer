import type { Metadata, Viewport } from "next";
import "./globals.css";
import SwRegister from "@/components/SwRegister";
import { NavTracker } from "@/components/BackButton";
import ExerciseRegistry from "@/components/ExerciseRegistry";
import { loadCustomExercises } from "@/lib/custom-exercises";
import { currentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Family Trainer",
  description: "AI coaching for Dad's weight loss and Maicie's softball off-season",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Trainer", statusBarStyle: "black-translucent" },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B0D10",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Maicie's side of the app gets its own light, bright look.
  let side: string | undefined;
  try { side = (await currentUser())?.role === "athlete" ? "athlete" : undefined; } catch { side = undefined; }
  return (
    <html lang="en" data-side={side}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" />
      </head>
      <body><ExerciseRegistry list={await loadCustomExercises()}>{children}</ExerciseRegistry><SwRegister /><NavTracker /></body>
    </html>
  );
}

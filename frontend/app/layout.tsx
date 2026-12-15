import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "GeoStorm | Weather Criteria Checker",
  description: "Offshore weather intelligence and StormGeo forecast analysis.",
  applicationName: "GeoStorm",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "GeoStorm" },
  formatDetection: { telephone: false },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#07111f",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}

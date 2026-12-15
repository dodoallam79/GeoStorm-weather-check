import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "GeoStorm criteria analysis | Weather Criteria Analysis",
  description: "Offshore weather intelligence and StormGeo forecast analysis.",
  applicationName: "GeoStorm criteria analysis",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "GeoStorm criteria analysis" },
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

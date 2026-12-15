import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "GeoStrom analysis | Weather Criteria Analysis",
  description: "Offshore weather intelligence and StormGeo forecast analysis.",
  applicationName: "GeoStrom analysis",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "GeoStrom analysis" },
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

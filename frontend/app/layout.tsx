import "./globals.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "GeoStorm",
  description: "StormGeo forecast criteria analyzer",
  applicationName: "GeoStorm",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "GeoStorm" },
  formatDetection: { telephone: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="theme-color" content="#0a1633" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </head>
      <body>{children}</body>
    </html>
  );
}

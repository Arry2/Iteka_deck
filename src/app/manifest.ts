import type { MetadataRoute } from "next";

/** Makes Itekadeck installable as an app on phones and computers. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/dashboard",
    name: "Itekadeck",
    short_name: "Itekadeck",
    description: "Sales, stock, vehicle hire and your own website, in one app that keeps working offline.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f8fafc",
    theme_color: "#0f766e",
    categories: ["business", "productivity", "finance"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "New sale", url: "/dashboard/sales?new=1", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Products", url: "/dashboard/products", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}

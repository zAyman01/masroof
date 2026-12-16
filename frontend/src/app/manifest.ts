import type { MetadataRoute } from "next";

/** The manifest is a static file in a static export. */
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Masroof — مصروف",
    short_name: "مصروف",
    description: "سجّل مصاريفك بصوتك واعرف تقدر تصرف كام النهارده.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    lang: "ar",
    dir: "rtl",
    background_color: "#f4e9c8",
    theme_color: "#0f4f44",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

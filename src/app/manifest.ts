import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KaamSetu", short_name: "KaamSetu", start_url: "/dashboard", display: "standalone",
    background_color: "#f8fafc", theme_color: "#0f766e",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "sharp"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page reads the database or the role cookie, so pages render per request.
  serverExternalPackages: ["exceljs"],
};

export default nextConfig;

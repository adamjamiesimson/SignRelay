import type { NextConfig } from "next";
import { experimentFlags } from "./scripts/experiments.mjs";

const flags = experimentFlags();

const nextConfig: NextConfig = {
  output: "export",
  productionBrowserSourceMaps: false,
  poweredByHeader: false,
  compress: true,
  devIndicators: false,
  allowedDevOrigins: ["terminal.local"],
  // Always inline the build profile (default "full") so profile-only code,
  // such as the automated rehearsal hook, is removed from other builds rather
  // than shipped inert. scripts/prepare-export.mjs rejects unknown values.
  // The same applies to the experiment flags (scripts/experiments.mjs).
  env: { NEXT_PUBLIC_SIGNRELAY_PROFILE: process.env.NEXT_PUBLIC_SIGNRELAY_PROFILE || "full",
    NEXT_PUBLIC_SIGNRELAY_EXPERIMENTS: flags.experiments ? "1" : "",
    NEXT_PUBLIC_SIGNRELAY_ADAPT: flags.adapt ? "1" : "" },
};

export default nextConfig;

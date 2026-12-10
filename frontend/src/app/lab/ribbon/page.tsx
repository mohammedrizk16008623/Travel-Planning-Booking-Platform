import type { Metadata } from "next";
import RibbonTest from "./RibbonTest";

// Dev-only test of the WebGPU + MeshLine setup. Remove before submission.
export const metadata: Metadata = { title: "Ribbon test", robots: { index: false } };

export default function RibbonLabPage() {
  return <RibbonTest />;
}

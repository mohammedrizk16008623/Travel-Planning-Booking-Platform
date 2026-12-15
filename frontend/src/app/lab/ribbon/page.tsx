import type { Metadata } from "next";
import { notFound } from "next/navigation";
import RibbonTest from "./RibbonTest";

// Dev-only test of the WebGPU + MeshLine setup. The built site has no such page.
export const metadata: Metadata = { title: "Ribbon test", robots: { index: false } };

export default function RibbonLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <RibbonTest />;
}

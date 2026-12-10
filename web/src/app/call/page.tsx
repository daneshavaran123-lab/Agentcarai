import type { Metadata } from "next";
import { CallClient } from "@/components/call-client";

export const metadata: Metadata = { title: "تماس با دستیار فروش" };

export default function CallPage() {
  return <CallClient />;
}

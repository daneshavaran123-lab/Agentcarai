import { adminOr401 } from "@/lib/auth";
import { engineConfigured, engineProbe } from "@/lib/live-avatar/engine";

export const dynamic = "force-dynamic";

/** آزمایش اتصال به موتور آواتار زنده از پنل */
export async function GET() {
  const denied = await adminOr401();
  if (denied) return denied;
  if (!engineConfigured()) return Response.json({ ok: false, error: "AVATAR_ENGINE_URL تنظیم نشده" });
  return Response.json(await engineProbe());
}

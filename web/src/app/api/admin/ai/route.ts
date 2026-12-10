import { adminOr401 } from "@/lib/auth";
import { canStoreKeys, getAiSettings, saveAiSettings, toPublic, type PublicAiSettings } from "@/lib/ai-services";

export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await adminOr401();
  if (denied) return denied;
  return Response.json({ settings: toPublic(await getAiSettings()), canStoreKeys: canStoreKeys() });
}

/** بدنه: { settings, keys: { <شناسه‌ی موتور>: "کلید تازه" | null } } */
export async function PUT(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { settings?: PublicAiSettings; keys?: Record<string, string | null> } | null;
  if (!body?.settings) return Response.json({ error: "بدنه نامعتبر" }, { status: 400 });
  try {
    const saved = await saveAiSettings(body.settings, body.keys ?? {});
    return Response.json({ settings: toPublic(saved), canStoreKeys: canStoreKeys() });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "ذخیره نشد" }, { status: 400 });
  }
}

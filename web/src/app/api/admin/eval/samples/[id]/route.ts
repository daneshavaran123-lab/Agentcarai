import { adminOr401 } from "@/lib/auth";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

/** ویرایش متن/خودرو/برچسب یک نمونه */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه نامعتبر" }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as { reference?: string; car?: string; tags?: string };
  await q(
    `UPDATE eval_samples SET reference = COALESCE($2, reference), expected_car = CASE WHEN $3::text IS NULL THEN expected_car ELSE NULLIF($3, '') END,
            tags = CASE WHEN $4::text IS NULL THEN tags ELSE NULLIF($4, '') END WHERE id = $1`,
    [id, b.reference?.trim().slice(0, 1000) ?? null, b.car?.trim().slice(0, 80) ?? null, b.tags?.trim().slice(0, 200) ?? null],
  );
  return Response.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه نامعتبر" }, { status: 400 });
  await q("DELETE FROM eval_samples WHERE id = $1", [id]);
  return Response.json({ ok: true });
}

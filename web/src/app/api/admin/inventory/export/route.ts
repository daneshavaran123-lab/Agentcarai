import { adminOr401 } from "@/lib/auth";
import { exportInventory } from "@/lib/inventory";

export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await adminOr401();
  if (denied) return denied;
  const buf = await exportInventory();
  const date = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="inventory-${date}.xlsx"`,
    },
  });
}

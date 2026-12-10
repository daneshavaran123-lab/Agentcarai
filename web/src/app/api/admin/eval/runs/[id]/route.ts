import { after } from "next/server";
import { adminOr401 } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { processRun } from "@/lib/eval/bench";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  const run = /^\d+$/.test(id)
    ? await q1("SELECT id, status, total, done, error FROM eval_runs WHERE id = $1", [id])
    : null;
  return run ? Response.json(run) : Response.json({ error: "پیدا نشد" }, { status: 404 });
}

/** { action: "stop" | "resume" | "delete" } */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه نامعتبر" }, { status: 400 });
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  if (action === "stop") await q("UPDATE eval_runs SET status = 'stopped' WHERE id = $1 AND status = 'running'", [id]);
  else if (action === "resume") {
    await q("UPDATE eval_runs SET status = 'running', error = NULL, updated_at = now() WHERE id = $1 AND status <> 'running'", [id]);
    after(() => processRun(Number(id)));
  } else if (action === "delete") await q("DELETE FROM eval_runs WHERE id = $1", [id]);
  else return Response.json({ error: "action نامعتبر" }, { status: 400 });
  return Response.json({ ok: true });
}

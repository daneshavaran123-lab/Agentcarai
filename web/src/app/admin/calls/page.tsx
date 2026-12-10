import Link from "next/link";
import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { CHANNEL, INTEREST, OUTCOME, channelLabel, cleanSource, sourceLabel } from "@/lib/labels";
import { formatPhone, normalizeFa, toFaDigits } from "@/lib/persian";

const PAGE_SIZE = 50;

function fmtDuration(sec: number | null) {
  if (sec == null) return "—";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return toFaDigits(`${m}:${String(s).padStart(2, "0")}`);
}

export default async function CallsPage({ searchParams }: PageProps<"/admin/calls">) {
  await requireAdmin();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const search = one("q");
  const outcome = one("outcome");
  const channel = one("channel");
  const interest = one("interest");
  const source = cleanSource(one("source")) ?? "";
  const page = Math.max(1, Number(one("page")) || 1);

  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (search) {
    const s = normalizeFa(search);
    const digits = s.replace(/\D/g, "");
    const conds = [`normalize_fa(cu.name) LIKE ${p(`%${s}%`)}`, `normalize_fa(c.summary) LIKE ${p(`%${s}%`)}`];
    if (digits.length >= 3) conds.push(`c.caller_number LIKE ${p(`%${digits}%`)}`, `cu.phone LIKE ${p(`%${digits}%`)}`);
    where.push(`(${conds.join(" OR ")})`);
  }
  if (outcome && outcome in OUTCOME) where.push(`c.outcome = ${p(outcome)}`);
  if (channel && channel in CHANNEL) where.push(`c.channel = ${p(channel)}`);
  if (interest && interest in INTEREST) where.push(`c.interest_level = ${p(interest)}`);
  if (source) where.push(`c.source = ${p(source)}`);
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const rows = await q<{
    id: string;
    started_at: string;
    duration_sec: number | null;
    channel: string;
    source: string | null;
    caller_number: string | null;
    customer_id: number | null;
    name: string | null;
    phone: string | null;
    outcome: string | null;
    interest_level: string | null;
    summary: string | null;
    status: string;
    turns: number;
    total: number;
  }>(
    `SELECT c.id, c.started_at, c.duration_sec, c.channel, c.source, c.caller_number, c.customer_id, cu.name, cu.phone,
            c.outcome, c.interest_level, c.summary, c.status, c.turns, count(*) OVER()::int AS total
       FROM calls c LEFT JOIN customers cu ON cu.id = c.customer_id
       ${whereSql}
      ORDER BY c.started_at DESC LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
    params,
  );
  const sources = await q<{ source: string }>(
    "SELECT DISTINCT source FROM calls WHERE source IS NOT NULL ORDER BY source LIMIT 50",
  );
  const total = rows[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (extra: Record<string, string | number>) =>
    "?" + new URLSearchParams({ q: search, outcome, channel, interest, source, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) }).toString();

  return (
    <div className="space-y-6">
      <PageHeader title="تماس‌ها" description="سابقه‌ی همه‌ی تماس‌ها: چه کسی، با چه شماره‌ای و چه گفت" />
      <Section title={`${toFaDigits(total)} تماس`}>
        <form className="mb-4 grid gap-2 sm:grid-cols-6">
          <input name="q" defaultValue={search} placeholder="جستجو: شماره، نام یا متن خلاصه" className="input sm:col-span-2" />
          <select name="outcome" defaultValue={outcome} className="input">
            <option value="">همه‌ی نتیجه‌ها</option>
            {Object.entries(OUTCOME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select name="interest" defaultValue={interest} className="input">
            <option value="">همه‌ی سطح‌های علاقه</option>
            {Object.entries(INTEREST).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select name="source" defaultValue={source} className="input">
            <option value="">همه‌ی مبدأها</option>
            {sources.map((s) => <option key={s.source} value={s.source}>{sourceLabel(s.source)}</option>)}
          </select>
          <div className="flex gap-2">
            <select name="channel" defaultValue={channel} className="input">
              <option value="">همه‌ی کانال‌ها</option>
              {Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn-primary">فیلتر</button>
          </div>
        </form>

        {rows.length === 0 ? (
          <Empty>تماسی با این مشخصات پیدا نشد.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>زمان</th>
                  <th>تماس‌گیرنده</th>
                  <th>کانال</th>
                  <th>مدت</th>
                  <th>نتیجه</th>
                  <th>علاقه</th>
                  <th>خلاصه</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td className="whitespace-nowrap">
                      <Link className="text-brand-600" href={`/admin/calls/${c.id}`}>{jalaliDateTimeShort(c.started_at)}</Link>
                    </td>
                    <td className="whitespace-nowrap">
                      {c.customer_id ? (
                        <Link href={`/admin/customers/${c.customer_id}`} className="hover:text-brand-600">{c.name ?? "بدون نام"}</Link>
                      ) : (
                        <span className="text-gray-400">ناشناس</span>
                      )}
                      <div className="ltr text-xs text-gray-500">{formatPhone(c.phone ?? c.caller_number)}</div>
                    </td>
                    <td><Badge value={channelLabel(c.channel, c.source)} tone="gray" /></td>
                    <td className="whitespace-nowrap">{fmtDuration(c.duration_sec)}</td>
                    <td>{c.status === "active" ? <Badge value="در حال مکالمه" tone="green" /> : <Badge value={c.outcome} labels={OUTCOME} />}</td>
                    <td><Badge value={c.interest_level} labels={INTEREST} /></td>
                    <td className="max-w-md text-gray-600">{c.summary ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}

        {pages > 1 && (
          <div className="mt-4 flex items-center justify-center gap-3 text-sm">
            {page > 1 && <Link className="btn-ghost" href={qs({ page: page - 1 })}>قبلی</Link>}
            <span>صفحه‌ی {toFaDigits(page)} از {toFaDigits(pages)}</span>
            {page < pages && <Link className="btn-ghost" href={qs({ page: page + 1 })}>بعدی</Link>}
          </div>
        )}
      </Section>
    </div>
  );
}

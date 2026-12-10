import { setStatus } from "@/app/admin/actions";

/** فرم کوچک تغییر وضعیت؛ با انتخاب گزینه و زدن دکمه ذخیره می‌شود */
export function StatusSelect({
  kind,
  id,
  value,
  labels,
}: {
  kind: "appointment" | "lead" | "sell" | "callback" | "car" | "stage";
  id: number;
  value: string;
  labels: Record<string, string>;
}) {
  return (
    <form action={setStatus} className="flex items-center gap-1">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <select name="status" defaultValue={value} className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs">
        {Object.entries(labels).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
      <button className="rounded-lg bg-gray-100 px-2 py-1 text-xs hover:bg-gray-200">ثبت</button>
    </form>
  );
}

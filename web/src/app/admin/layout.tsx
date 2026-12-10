import { AdminNav } from "@/components/admin-nav";
import { requireAdmin } from "@/lib/auth";
import { logout } from "../login/actions";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return (
    <div className="min-h-screen lg:flex">
      <aside className="border-b border-gray-200 bg-white p-4 lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0 lg:border-b-0 lg:border-l">
        <div className="mb-4 flex items-center justify-between lg:block">
          <div className="text-lg font-bold">منشی هوشمند</div>
          <form action={logout} className="lg:mt-2">
            <button className="text-xs text-gray-500 hover:text-red-600">خروج</button>
          </form>
        </div>
        <AdminNav />
      </aside>
      <main className="min-w-0 flex-1 p-4 lg:p-8">{children}</main>
    </div>
  );
}

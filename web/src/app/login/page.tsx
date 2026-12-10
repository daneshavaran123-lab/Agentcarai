import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/admin";
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm">
        <h1 className="mb-1 text-xl font-bold">پنل مدیریت</h1>
        <p className="mb-6 text-sm text-gray-500">منشی هوشمند نمایشگاه خودرو</p>
        <LoginForm next={next} />
      </div>
    </main>
  );
}

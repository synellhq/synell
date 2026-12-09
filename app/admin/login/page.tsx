import AdminLoginForm from "@/components/AdminLoginForm";
import Section from "@/components/Section";
import { isAdminConfigured } from "@/src/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const configured = await isAdminConfigured();
  return (
    <Section id="admin-login">
      <h1 className="text-4xl font-semibold tracking-tight text-ink">Admin sign in</h1>
      <div className="mt-8 max-w-md">
        <AdminLoginForm configured={configured} />
      </div>
    </Section>
  );
}

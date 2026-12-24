import Section from "@/components/Section";
import Pager from "@/src/components/admin/Pager";
import { parsePage } from "@/src/lib/admin";

export const dynamic = "force-dynamic";

export default async function WaitlistPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { page, limit, offset } = parsePage((await searchParams).page);
  const { getStore } = await import("@/src/lib/store");
  const store = await getStore();
  const { items, nextCursor } = await store.listSignups({
    limit,
    cursor: offset > 0 ? String(offset) : null,
  });
  return (
    <Section id="admin-waitlist">
      <h1 className="text-4xl font-semibold tracking-tight text-ink">Waitlist</h1>
      <p className="mt-4 text-sm">
        <a href="/api/admin/export/waitlist.csv">Download CSV</a>
      </p>
      <div className="mt-6 overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Waitlist signups</caption>
          <thead>
            <tr>
              <th scope="col" className="p-3">Email</th>
              <th scope="col" className="p-3">Signed up</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={2} className="p-3 text-muted">No signups yet.</td>
              </tr>
            ) : (
              items.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="p-3">{r.email}</td>
                  <td className="p-3 tabular-nums">{r.createdAt}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pager basePath="/admin/waitlist" page={page} hasNext={nextCursor !== null} />
    </Section>
  );
}

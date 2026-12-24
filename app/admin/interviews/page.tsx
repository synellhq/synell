import Section from "@/components/Section";
import Pager from "@/src/components/admin/Pager";
import StatusSelect from "@/src/components/admin/StatusSelect";
import { parsePage } from "@/src/lib/admin";

export const dynamic = "force-dynamic";

export default async function InterviewsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { page, limit, offset } = parsePage((await searchParams).page);
  const { getStore } = await import("@/src/lib/store");
  const store = await getStore();
  const { items, nextCursor } = await store.listInterviews({
    limit,
    cursor: offset > 0 ? String(offset) : null,
  });
  return (
    <Section id="admin-interviews">
      <h1 className="text-4xl font-semibold tracking-tight text-ink">Interviews</h1>
      <p className="mt-4 text-sm">
        <a href="/api/admin/export/interviews.csv">Download CSV</a>
      </p>
      <div className="mt-6 overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Interview requests</caption>
          <thead>
            <tr>
              <th scope="col" className="p-3">Name</th>
              <th scope="col" className="p-3">Email</th>
              <th scope="col" className="p-3">Role</th>
              <th scope="col" className="p-3">Age range</th>
              <th scope="col" className="p-3">Requested</th>
              <th scope="col" className="p-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-3 text-muted">No interview requests yet.</td>
              </tr>
            ) : (
              items.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="p-3">{r.name}</td>
                  <td className="p-3">{r.email}</td>
                  <td className="p-3">{r.role}</td>
                  <td className="p-3">{r.ageRange}</td>
                  <td className="p-3 tabular-nums">{r.createdAt}</td>
                  <td className="p-3">
                    <StatusSelect id={r.id} status={r.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Pager basePath="/admin/interviews" page={page} hasNext={nextCursor !== null} />
    </Section>
  );
}

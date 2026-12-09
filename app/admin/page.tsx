import Section from "@/components/Section";
import PageviewBars from "@/src/components/admin/PageviewBars";
import { dashboardFigures, pageviewSeries } from "@/src/lib/admin";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const { getStore, storageStatus } = await import("@/src/lib/store");
  const store = await getStore();
  const [figures, series] = await Promise.all([dashboardFigures(store), pageviewSeries(store)]);
  const persistent = storageStatus().persistent;
  const cards: [string, number][] = [
    ["Waitlist total", figures.waitlistTotal],
    ["Waitlist, last 7 days", figures.waitlistLast7Days],
    ["Interview requests", figures.interviewRequests],
    ["Visitors, 30 days", figures.visitors30d],
  ];
  return (
    <Section id="admin">
      <h1 className="text-4xl font-semibold tracking-tight text-ink">Admin</h1>
      {!persistent ? (
        <div role="alert" className="mt-6 rounded-sm border border-red-600 bg-red-50 p-4 text-red-800">
          Data is stored in memory only and will be lost on restart. Set STORAGE_DRIVER to keep it.
        </div>
      ) : null}
      <nav aria-label="Admin" className="mt-6 flex gap-4">
        <a href="/admin/waitlist">Waitlist</a>
        <a href="/admin/interviews">Interviews</a>
      </nav>
      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {cards.map(([label, n]) => (
          <div key={label} className="rounded-sm border border-border bg-card p-4">
            <p className="text-sm text-muted">{label}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums text-ink">{n}</p>
          </div>
        ))}
      </div>
      <div className="mt-8">
        <PageviewBars series={series} />
      </div>
      <p className="mt-6 flex gap-4 text-sm">
        <a href="/api/admin/export/waitlist.csv">Waitlist CSV</a>
        <a href="/api/admin/export/interviews.csv">Interviews CSV</a>
        <a href="/api/admin/export/events.csv">Events CSV</a>
      </p>
    </Section>
  );
}

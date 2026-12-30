import Link from "next/link";

export default function Pager({
  basePath,
  page,
  hasNext,
}: {
  basePath: string;
  page: number;
  hasNext: boolean;
}) {
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center gap-4 text-sm">
      {page > 1 ? <Link href={`${basePath}?page=${page - 1}`}>Prev</Link> : null}
      <span className="text-muted">Page {page}</span>
      {hasNext ? <Link href={`${basePath}?page=${page + 1}`}>Next</Link> : null}
    </nav>
  );
}

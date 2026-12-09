import { renderMarkIcon } from "@/src/lib/icons";

const SIZES = [192, 512];

export const dynamicParams = false;

export function generateStaticParams() {
  return SIZES.map((s) => ({ size: String(s) }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const { size } = await params;
  if (size === "192" || size === "512") {
    return renderMarkIcon(Number(size), { maskable: true });
  }
  return new Response("Not found", { status: 404 });
}

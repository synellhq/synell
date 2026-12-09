import { renderMarkIcon } from "@/src/lib/icons";

export const dynamic = "force-static";

export function GET() {
  return renderMarkIcon(180);
}

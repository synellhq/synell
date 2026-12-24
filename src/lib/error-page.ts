export const ERROR_COPY = {
  title: "Something went wrong",
  body: "Please try again. If it keeps happening, come back in a few minutes.",
  retry: "Retry",
} as const;

export const NOT_FOUND_COPY = {
  title: "Page not found",
  body: "The page you are looking for does not exist or has moved.",
} as const;

export function formatDigest(digest: unknown): string | null {
  if (typeof digest !== "string") return null;
  const trimmed = digest.trim();
  return trimmed ? `Error reference: ${trimmed}` : null;
}

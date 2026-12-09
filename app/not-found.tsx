import Section from "@/components/Section";
import Button from "@/components/Button";
import { Lockup } from "@/src/components/brand/Logo";
import { NOT_FOUND_COPY } from "@/src/lib/error-page";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <Section className="py-24">
      <Lockup className="h-6 w-auto" />
      <h1 className="mt-8 text-3xl font-semibold">{NOT_FOUND_COPY.title}</h1>
      <p className="mt-4">{NOT_FOUND_COPY.body}</p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Button href="/">Home</Button>
        <Button href="/sources" variant="secondary">
          Sources
        </Button>
      </div>
    </Section>
  );
}

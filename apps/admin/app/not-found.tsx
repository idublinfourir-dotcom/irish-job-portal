import type { Metadata } from "next";
import { Button, EmptyState, SITE_NAME } from "@portal/ui";

// Any unknown admin address (Figma "admin bugs", frame 725-25) gets this page instead of Next's bare one: inside the staff frame for a signed-in member, on
// the plain page for a visitor. Next still sends status 404. Reads nothing.
export const metadata: Metadata = { title: `Page not found, ${SITE_NAME} admin`, robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-[32px] leading-tight md:text-[34px]">Page not found</h1>
      <EmptyState icon="search" title="We can't find that page" action={<Button href="/">Go to the overview</Button>}>
        The link may be old or mistyped.
      </EmptyState>
    </div>
  );
}

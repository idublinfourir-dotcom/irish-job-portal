import type { Metadata } from "next";
import { HomeView } from "./_home/home";
import { HOME_DESCRIPTION, HOME_TITLE } from "./_home/meta";
import { loadHome } from "./_home/load";
import { meta } from "./_content/meta";
import { staticPath } from "../lib/paths";

export const generateMetadata = (): Metadata => meta(HOME_TITLE, HOME_DESCRIPTION, staticPath("home")!);

// CP1: cached at the CDN for 5 minutes, the same for every reader (lib/cached.ts): no searchParams (the sector chips link to /jobs?sector=), and
// what differs for a signed-in candidate is under the hint switch.
export const revalidate = 300;

export default async function Page() {
  return <HomeView data={await loadHome()} />;
}

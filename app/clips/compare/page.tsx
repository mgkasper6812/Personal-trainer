import { Compare } from "@/components/Clips";
import TabBar from "@/components/TabBar";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ a?: string; b?: string; user?: string }> }) {
  const { a, b, user } = await searchParams;
  const me = await pageUser();
  return (<><Compare a={a ?? ""} b={b} athleteId={user && user !== me.id ? user : undefined} /><TabBar role={me.role} /></>);
}

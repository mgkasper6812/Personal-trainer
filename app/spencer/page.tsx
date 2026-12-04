import SpencerPage from "@/components/SpencerPage";
import TabBar from "@/components/TabBar";
import { listUsers } from "@/lib/auth";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  const { user } = await searchParams;
  const me = await pageUser();
  // a parent lands on the athlete's plan
  const athleteId = me.role === "parent" ? user ?? (await listUsers()).find((u) => u.role === "athlete")?.id : undefined;
  return (<><SpencerPage athleteId={athleteId} parent={me.role === "parent" || !!me.viewedBy} self={me.role === "athlete"} /><TabBar role={me.role} /></>);
}

import ClipsPage from "@/components/Clips";
import TabBar from "@/components/TabBar";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  const { user } = await searchParams;
  const me = await pageUser();
  return (<><ClipsPage athleteId={user && user !== me.id ? user : undefined} canEdit /><TabBar role={me.role} /></>);
}

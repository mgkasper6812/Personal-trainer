import ReelMaker from "@/components/ReelMaker";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ user?: string; ids?: string }> }) {
  const { user, ids } = await searchParams;
  const me = await pageUser();
  return <ReelMaker athleteId={user && user !== me.id ? user : undefined} preselect={ids ? ids.split(",").filter(Boolean).slice(0, 10) : []} />;
}

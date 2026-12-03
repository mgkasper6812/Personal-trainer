import ReelMaker from "@/components/ReelMaker";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  const { user } = await searchParams;
  const me = await pageUser();
  return <ReelMaker athleteId={user && user !== me.id ? user : undefined} />;
}

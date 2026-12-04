import TabBar from "@/components/TabBar";
import Today from "@/components/Today";
import AthleteToday from "@/components/AthleteToday";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ user?: string }> }) {
  const { user } = await searchParams;
  const me = await pageUser({ needsProgram: !user });
  // her side gets the one-glance Today; Dad's stays as it is
  if (me.role === "athlete") return (<><AthleteToday /><TabBar role={me.role} /></>);
  return (<><Today viewUser={user && user !== me.id ? user : null} /><TabBar role={me.role} /></>);
}

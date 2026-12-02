import TabBar from "@/components/TabBar";
import Week from "@/components/Week";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ athlete?: string }> }) {
  const { athlete } = await searchParams;
  const me = await pageUser();
  return (<><Week athleteParam={athlete ?? null} /><TabBar role={me.role} /></>);
}

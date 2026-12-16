import Practices from "@/components/Practices";
import TabBar from "@/components/TabBar";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ athlete?: string }> }) {
  const { athlete } = await searchParams;
  const me = await pageUser();
  return (<><Practices athleteParam={athlete ?? null} /><TabBar role={me.role} /></>);
}

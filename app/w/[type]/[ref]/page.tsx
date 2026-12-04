import TabBar from "@/components/TabBar";
import WorkoutPage from "@/components/WorkoutPage";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }: { params: Promise<{ type: string; ref: string }>; searchParams: Promise<{ user?: string }> }) {
  const me = await pageUser();
  const { type, ref } = await params;
  const { user } = await searchParams;
  return (<><WorkoutPage type={type} refId={decodeURIComponent(ref)} athleteId={user && user !== me.id ? user : undefined} /><TabBar role={me.role} /></>);
}

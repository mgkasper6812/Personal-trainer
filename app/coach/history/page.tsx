import ChatHistory from "@/components/ChatHistory";
import TabBar from "@/components/TabBar";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const me = await pageUser({ needsProgram: true });
  const sp = await searchParams;
  return (<><ChatHistory day={sp.day ?? null} /><TabBar role={me.role} /></>);
}

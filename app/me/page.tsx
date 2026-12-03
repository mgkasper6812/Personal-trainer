import Settings from "@/components/Settings";
import TabBar from "@/components/TabBar";
import { pageUser } from "@/lib/page";
import { listUsers } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Page() {
  const me = await pageUser();
  const others = me.role === "parent" && !me.viewedBy ? (await listUsers()).filter((u) => u.id !== me.id).map((u) => ({ id: u.id, name: u.name })) : [];
  return (<><Settings name={me.name} role={me.role} others={others} /><TabBar role={me.role} /></>);
}

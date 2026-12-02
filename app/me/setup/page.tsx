import { redirect } from "next/navigation";
import ApplySetup from "@/components/ApplySetup";
import TabBar from "@/components/TabBar";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page() {
  const me = await pageUser();
  if (me.role !== "parent") redirect("/me");
  return (<><ApplySetup /><TabBar role={me.role} /></>);
}

import CoachReviewPage from "@/components/CoachReview";
import TabBar from "@/components/TabBar";
import { pageUser } from "@/lib/page";

export const dynamic = "force-dynamic";

export default async function Page() {
  const me = await pageUser();
  return (<><CoachReviewPage /><TabBar role={me.role} /></>);
}

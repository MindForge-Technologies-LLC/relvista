import Button from "@/components/_ui/button";
import ActivityFeed from "@/components/activities/activity-feed";
import { requireContext } from "@/lib/auth/context";
import { listActivities } from "@/lib/db/activities";

export default async function ActivitiesPage() {
  const context = await requireContext();
  if (!context) return null;

  return (
    <>
      <div className="px-6 pt-4">
        <Button href="/activities/new" variant="secondary" size="sm">
          Log call, meeting or note
        </Button>
      </div>
      <ActivityFeed activities={await listActivities(context.org.id)} />
    </>
  );
}

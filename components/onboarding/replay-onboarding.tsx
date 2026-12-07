"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "@/components/onboarding/icons";
import Button from "@/components/_ui/button";
import { restartOnboardingAction } from "@/app/actions/onboarding";

/** Help → walk through the welcome flow and bring the checklist back. */
export default function ReplayOnboarding() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="border-border bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4">
      <div className="mr-auto">
        <p className="text-[14px] font-medium">New here, or want a refresher?</p>
        <p className="text-subtle mt-0.5 text-[13px]">
          Replay the welcome flow and bring back the getting-started checklist.
        </p>
        {error && (
          <p role="alert" className="text-destructive mt-1 text-[12px]">
            {error}
          </p>
        )}
      </div>
      <Button
        variant="secondary"
        size="md"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await restartOnboardingAction();
            if (result.ok) router.push("/welcome?again");
            else setError(result.error);
          })
        }
      >
        <RotateCcw className="size-4" aria-hidden />
        Replay welcome
      </Button>
    </div>
  );
}

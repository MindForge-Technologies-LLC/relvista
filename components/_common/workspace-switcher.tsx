"use client";

import { useEffect, useState, useTransition } from "react";
import { switchWorkspaceAction } from "@/app/actions/workspace";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/_ui/select";

export default function WorkspaceSwitcher({
  current,
  organisations,
}: {
  current: string;
  organisations: { slug: string; name: string }[];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // A cookie is shared across tabs. Reload other tabs too, so their forms
  // don't keep showing records from the workspace selected before switching.
  useEffect(() => {
    const channel = new BroadcastChannel("crm-workspace");
    channel.onmessage = () => {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- A workspace switch must discard tenant-scoped stores and router cache.
      window.location.assign("/companies");
    };
    return () => channel.close();
  }, []);

  return (
    <div className="max-w-56 min-w-0">
      <Select
        value={current}
        disabled={pending}
        onValueChange={(slug) => {
          setError(null);
          startTransition(async () => {
            try {
              const result = await switchWorkspaceAction(slug);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              const channel = new BroadcastChannel("crm-workspace");
              channel.postMessage(slug);
              channel.close();
              // Clear the router and all module-level entity stores together.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- A workspace switch must discard tenant-scoped stores and router cache.
              window.location.assign("/companies");
            } catch {
              setError("Could not switch workspace. Please try again.");
            }
          });
        }}
      >
        <SelectTrigger
          aria-label="Workspace"
          className="[&>span]:min-w-0 [&>span]:truncate"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {organisations.map((org) => (
            <SelectItem key={org.slug} value={org.slug}>
              {org.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error && (
        <p role="alert" className="text-danger text-[12px]">
          {error}
        </p>
      )}
    </div>
  );
}

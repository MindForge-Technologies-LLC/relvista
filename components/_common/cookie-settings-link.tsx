"use client";
import Button from "@/components/_ui/button";
import { openCookieSettings } from "@/components/_common/cookie-consent";
import { GA_MEASUREMENT_ID } from "@/lib/analytics";
/** Footer link that reopens the cookie banner, so consent can be withdrawn as
 * easily as it was given. Hidden when Google Analytics is not configured. */
export default function CookieSettingsLink({ className }: { className?: string }) {
  if (!GA_MEASUREMENT_ID) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="none"
      onClick={openCookieSettings}
      className={className}
    >
      Cookie settings
    </Button>
  );
}

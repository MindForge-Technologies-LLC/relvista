import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Shared form-control tokens. List filters use FilterMenu, as on Companies. */
export const controlClass =
  "h-9 w-full rounded-lg border border-line-strong bg-secondary px-3 text-[14px] leading-none text-foreground outline-none transition-[border-color] duration-150 ease-power3-out focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50";

/**
 * The same control with its height released, for a multi-line field. Keeping
 * it here rather than at the call site is the point: a textarea that borrowed
 * a `selectClass` was how the drift started.
 */
export const textareaClass = `${controlClass} h-auto py-2 leading-normal`;

function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(textareaClass, "placeholder:text-subtle", className)}
      {...props}
    />
  );
}
export { Textarea };

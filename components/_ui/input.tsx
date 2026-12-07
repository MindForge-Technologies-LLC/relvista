import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { controlClass } from "@/components/_ui/control";

function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        controlClass,
        "flex min-w-0 placeholder:text-subtle",
        className,
      )}
      {...props}
    />
  );
}

export { Input };

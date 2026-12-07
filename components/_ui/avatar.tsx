import Asset from "@/components/_ui/asset";
import { cn } from "@/lib/utils";

/**
 * Somebody's face, or their initial when there isn't one.
 *
 * `src` became nullable when avatars started coming from the `users` table:
 * Clerk supplies one for most people and nobody for some, and the fixture it
 * replaced always had a file to point at. Callers were guarding with
 * `{avatarUrl && <Avatar …/>}`, which silently removed the person from the
 * row rather than showing who they were — so the fallback lives here.
 */
type AvatarProps = {
  src?: string | null;
  alt: string;
  /** Used for the monogram when there is no image. */
  name?: string | null;
  className?: string;
};

const SHAPE =
  "size-5 shrink-0 rounded-full bg-muted outline-1 -outline-offset-1 outline-[var(--bevel-edge)]";

export default function Avatar({ src, alt, name, className }: AvatarProps) {
  if (!src) {
    return (
      <span
        aria-hidden
        className={cn(
          SHAPE,
          "text-background flex items-center justify-center text-[10px] leading-none font-medium uppercase",
          className,
        )}
      >
        {name?.trim().slice(0, 1)}
      </span>
    );
  }

  return (
    <Asset
      type="image"
      src={src}
      alt={alt}
      width={1}
      height={1}
      sizes="48px"
      className={cn(SHAPE, className)}
    />
  );
}

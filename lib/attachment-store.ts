import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import type { ObjectStore } from "@/lib/db/attachments";

/**
 * Where attachments live.
 *
 * - On Cloudflare: the R2 bucket bound as ATTACHMENTS in wrangler.jsonc. Under `next dev`,
 *   `initOpenNextCloudflareForDev` (next.config.ts) provides a local bucket from the same config.
 * - On a plain Node server (the Docker image): a directory, RELVISTA_ATTACHMENTS_DIR, used only when no bucket
 *   is bound. Mount it on a volume, or attachments go with the container.
 * - Neither: null, and the attachment controls say files are not available.
 */
export async function attachmentStore(): Promise<ObjectStore | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const bucket = (env as unknown as Record<string, unknown>).ATTACHMENTS;
    if (bucket) return bucket as ObjectStore;
  } catch {
    // Not on Workers: fall through to the directory store.
  }
  const dir = process.env.RELVISTA_ATTACHMENTS_DIR?.trim();
  return dir ? diskStore(dir) : null;
}

/** An ObjectStore on the local filesystem. Keys are generated server-side; any that escapes the root is refused. */
function diskStore(root: string): ObjectStore {
  const resolve = async (key: string) => {
    const path = await import("node:path");
    const base = path.resolve(root);
    const file = path.resolve(base, key);
    if (file !== base && !file.startsWith(base + path.sep)) throw new Error("Attachment key escapes the store");
    return { path, file };
  };
  return {
    async put(key, body) {
      const fs = await import("node:fs/promises");
      const { path, file } = await resolve(key);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, new Uint8Array(body));
    },
    async get(key) {
      const fs = await import("node:fs/promises");
      const { file } = await resolve(key);
      try {
        const bytes = await fs.readFile(file);
        return { body: new Blob([new Uint8Array(bytes)]).stream(), size: bytes.byteLength };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async delete(key) {
      const fs = await import("node:fs/promises");
      const { file } = await resolve(key);
      await fs.rm(file, { force: true });
    },
  };
}

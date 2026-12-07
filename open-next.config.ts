import { defineCloudflareConfig } from "@opennextjs/cloudflare";
// import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";

const config = {
	// For best results consider enabling R2 caching
	// See https://opennext.js.org/cloudflare/caching for more details
	// incrementalCache: r2IncrementalCache
	...defineCloudflareConfig(),

	/*
	 * Which command builds the Next.js app.
	 *
	 * OpenNext shells out to the package manager's `build` script by default
	 * — so with `build` pointing at `opennextjs-cloudflare build`, which is
	 * what makes a plain `npm run build` deployable, the default would make
	 * it call itself forever. Naming `build:next` breaks the loop.
	 *
	 * `next build` directly would also work, since node_modules/.bin is on
	 * PATH inside an npm script, but only inside one. The script name holds
	 * whether this is invoked from npm, npx or a CI build step.
	 */
	buildCommand: "npm run build:next",
};

export default config;

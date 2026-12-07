# README media

Screenshots, GIFs and videos in `oss/.github/assets/` (published as `.github/assets/`) are recorded from a real local
install, not mocked. To refresh them after a UI change:

1. Seed a demo database and start a production build in self-hosted mode on port 3999 (see `lib.mjs` for the base URL).
2. In the development Clerk instance, create the demo user (`jordan_ellis`, a `+clerk_test` address) and clear its
   `publicMetadata.onboarding`; link the seeded owner to the same email.
3. `npm install`, then `node signin.mjs`, `node onboarding.mjs`, `node tour.mjs`, `node banner.mjs out/banner.png`.
4. Encode with ffmpeg (MP4: libx264 crf 20; GIF: 12 fps, 960 px, palettegen) into `oss/.github/assets/`.

Everything runs against localhost and Clerk's test address (code 424242): no real email is sent.
`.demo-account.json`, `.auth/` and `out/` are git-ignored.

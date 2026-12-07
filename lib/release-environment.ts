export type ReleaseEnvironment = Record<string, string | undefined>;
/** Pure validation: report variable names and requirements, never their values.
 * This is a configuration check, not proof of provider consent or deliverability. */
export function environmentProblems(env: ReleaseEnvironment) {
  const problems: string[] = [];
  const mode = env.CRM_ENVIRONMENT;
  if (mode !== "staging" && mode !== "production")
    problems.push("CRM_ENVIRONMENT must be staging or production.");
  const required = [
    "DATABASE_URL",
    "NEXT_PUBLIC_SITE_URL",
    "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    "CLERK_SECRET_KEY",
    "STRIPE_SECRET_KEY",
    "STRIPE_STANDARD_PRICE_ID",
    "STRIPE_PREMIUM_PRICE_ID",
    "STRIPE_WEBHOOK_SECRET",
    "CRM_ENCRYPTION_KEY",
    "CRM_JOB_SECRET",
    "RESEND_API_KEY",
    "EMAIL_FROM",
    "RESEND_WEBHOOK_SECRET",
    "TURNSTILE_SITE_KEY",
    "TURNSTILE_SECRET",
    "TURNSTILE_HOSTNAMES",
  ];
  for (const key of required)
    if (!env[key]?.trim()) problems.push(`${key} is required for release.`);
  const modePrefix = mode === "production" ? "live" : "test";
  for (const [key, prefix] of [
    ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk"],
    ["CLERK_SECRET_KEY", "sk"],
    ["STRIPE_SECRET_KEY", "sk"],
  ])
    if (env[key] && !env[key]!.startsWith(`${prefix}_${modePrefix}_`))
      problems.push(`${key} must use ${modePrefix} mode.`);
  if (
    env.STRIPE_STANDARD_PRICE_ID === env.STRIPE_PREMIUM_PRICE_ID &&
    env.STRIPE_STANDARD_PRICE_ID
  )
    problems.push("Standard and Premium Stripe prices must differ.");
  if (env.CRM_ENCRYPTION_KEY && !/^[a-f0-9]{64}$/i.test(env.CRM_ENCRYPTION_KEY))
    problems.push("CRM_ENCRYPTION_KEY must be 64 hexadecimal characters.");
  if (env.CRM_JOB_SECRET && env.CRM_JOB_SECRET.length < 32)
    problems.push("CRM_JOB_SECRET must contain at least 32 characters.");
  const local = (host: string) =>
    ["localhost", "127.0.0.1", "[::1]"].includes(host) ||
    host.endsWith(".local");
  let origin: URL | undefined;
  try {
    origin = new URL(env.NEXT_PUBLIC_SITE_URL ?? "");
    if (
      origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash ||
      origin.pathname !== "/" ||
      local(origin.hostname) ||
      origin.hostname === "example.com"
    )
      throw Error();
  } catch {
    problems.push(
      "NEXT_PUBLIC_SITE_URL must be a real HTTPS origin without credentials, path or query.",
    );
  }
  try {
    const db = new URL(env.DATABASE_URL ?? "");
    if (
      !["postgres:", "postgresql:"].includes(db.protocol) ||
      decodeURIComponent(db.username) !== "crm_runtime" ||
      local(db.hostname) ||
      !db.pathname.slice(1) ||
      !["require", "verify-full", "verify-ca"].includes(
        db.searchParams.get("sslmode") ?? "",
      )
    )
      throw Error();
  } catch {
    problems.push(
      "DATABASE_URL must use remote crm_runtime with explicit TLS.",
    );
  }
  if (origin && env.TURNSTILE_HOSTNAMES) {
    const hosts = env.TURNSTILE_HOSTNAMES.split(",").map((v) =>
      v.trim().toLowerCase(),
    );
    if (
      !hosts.includes(origin.hostname) ||
      hosts.some((h) => local(h) || h.includes("*") || h.includes("/") || !h)
    )
      problems.push(
        "TURNSTILE_HOSTNAMES must include the site hostname and contain only exact public hosts.",
      );
  }
  for (const prefix of ["GOOGLE", "MICROSOFT"])
    if (
      Boolean(env[`${prefix}_CLIENT_ID`]) !==
      Boolean(env[`${prefix}_CLIENT_SECRET`])
    )
      problems.push(
        `${prefix} OAuth needs both client ID and secret, or neither.`,
      );
  if (mode === "staging") {
    if (!env.CRM_PRODUCTION_ORIGIN || !env.CRM_PRODUCTION_DATABASE_ID)
      problems.push(
        "Staging requires CRM_PRODUCTION_ORIGIN and CRM_PRODUCTION_DATABASE_ID to verify separation.",
      );
    try {
      if (origin?.origin === new URL(env.CRM_PRODUCTION_ORIGIN ?? "").origin)
        problems.push("Staging must not use the production origin.");
    } catch {
      problems.push(
        "CRM_PRODUCTION_ORIGIN must identify the production origin.",
      );
    }
    try {
      const db = new URL(env.DATABASE_URL ?? "");
      if (`${db.hostname}${db.pathname}` === env.CRM_PRODUCTION_DATABASE_ID)
        problems.push("Staging must not use the production database.");
    } catch {
      /* Reported above. */
    }
  }
  return [...new Set(problems)];
}

/**
 * What is running here, for an operator who has to answer that question during
 * an incident without a connection string to hand.
 *
 * It reports *modes*, never values. A key's prefix is the only part of it that
 * says anything useful about an environment and the only part that is safe to
 * repeat: `pk_test_` means the sign-in screen belongs to a Clerk development
 * instance whatever the deployment is called, and a missing Stripe key means
 * nobody can be charged however complete the billing code is. On 13 November
 * production turned out to be running a `pk_test_` Clerk key with no Stripe
 * configuration at all, and nothing in the product said so.
 *
 * `absent` and `unrecognized` are kept apart on purpose: the first is a
 * variable nobody set, the second is one set to something unexpected, and the
 * fix differs.
 */
export type KeyMode = "live" | "test" | "absent" | "unrecognized";

function keyMode(value: string | undefined, prefix: string): KeyMode {
  const key = value?.trim();
  if (!key) return "absent";
  if (key.startsWith(`${prefix}_live_`)) return "live";
  if (key.startsWith(`${prefix}_test_`)) return "test";
  return "unrecognized";
}

export function environmentIdentity(env: ReleaseEnvironment) {
  return {
    environment: env.CRM_ENVIRONMENT ?? null,
    release: env.CRM_BUILD_SHA ?? "development",
    sourceDigest: env.CRM_SOURCE_DIGEST ?? "development",
    // The digest the artifact expects, not the one the database reports; the
    // caller compares them. Truncated because its only use here is comparison
    // by eye against the build attestation.
    expectedSchemaDigest: env.CRM_SCHEMA_DIGEST?.slice(0, 16) ?? null,
    authMode: keyMode(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, "pk"),
    billingMode: keyMode(env.STRIPE_SECRET_KEY, "sk"),
    schedulerConfigured: Boolean(env.CRM_JOB_SECRET?.trim()),
    mailConfigured: Boolean(env.RESEND_API_KEY?.trim()),
    encryptionConfigured: Boolean(env.CRM_ENCRYPTION_KEY?.trim()),
    leadFormsConfigured: Boolean(env.TURNSTILE_SECRET?.trim()),
  };
}

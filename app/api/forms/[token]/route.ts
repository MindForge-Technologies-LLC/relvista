import { submitLeadForm } from "@/lib/db/lead-forms";
import { verifyLeadFormChallenge } from "@/lib/turnstile";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!/^[a-f0-9]{64}$/.test(token))
    return Response.json({ error: "Form unavailable." }, { status: 404 });
  const reader = request.body?.getReader();
  if (!reader)
    return Response.json({ error: "Missing submission." }, { status: 400 });
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16384) {
      await reader.cancel();
      return Response.json({ error: "Submission too large." }, { status: 413 });
    }
    chunks.push(value);
  }
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw Error();
  } catch {
    return Response.json({ error: "Invalid submission." }, { status: 400 });
  }
  if (!(await verifyLeadFormChallenge(input.challenge)))
    return Response.json(
      { error: "Verification failed. Please complete the check again." },
      { status: 403 },
    );
  const result = await submitLeadForm(
    token,
    typeof input.requestKey === "string" ? input.requestKey : "",
    input,
  );
  return Response.json(result, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
      ...(result.status === 429 ? { "Retry-After": "60" } : {}),
    },
  });
}

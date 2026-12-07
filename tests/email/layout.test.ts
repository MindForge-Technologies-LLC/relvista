import { describe, expect, it } from "vitest";
import { packEmail, renderEmail, unpackEmail } from "@/lib/email/layout";

describe("email layout", () => {
  const sample = {
    preheader: "Join Acme as a member.",
    heading: "Join <Acme> on Relvista",
    paragraphs: ['Mo "the boss" invited you.'],
    details: [["Due", "2026-11-22"]] as [string, string][],
    cta: { label: "Accept invitation", url: "https://relvista.example/join/abc?x=1&y=2" },
    footnote: "Ignore this if unexpected.",
  };

  it("escapes every piece of content that reaches the HTML", () => {
    const { html } = renderEmail(sample);
    expect(html).toContain("Join &lt;Acme&gt; on Relvista");
    expect(html).toContain("Mo &quot;the boss&quot; invited you.");
    expect(html).toContain("join/abc?x=1&amp;y=2");
    expect(html).not.toContain("<Acme>");
  });

  it("always produces a plain-text twin with the link written out", () => {
    const { text } = renderEmail(sample);
    expect(text).toContain("Join <Acme> on Relvista");
    expect(text).toContain("Accept invitation: https://relvista.example/join/abc?x=1&y=2");
    expect(text).toContain("Due: 2026-11-22");
  });

  it("keeps rows queued before HTML existed sendable as text", () => {
    expect(unpackEmail("Accept your invitation: https://x/join/1")).toEqual({
      text: "Accept your invitation: https://x/join/1",
    });
    const { html, text } = renderEmail(sample);
    expect(unpackEmail(packEmail(text, html))).toEqual({ text, html });
    // A sequence email is stored bare and must never be mistaken for one.
    expect(unpackEmail(packEmail("Hi there"))).toEqual({ text: "Hi there" });
  });
});

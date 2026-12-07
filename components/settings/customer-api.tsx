"use client";
import type { ApiProfile } from "@/lib/crm-api";
import { useId, useState, useTransition } from "react";
import {
  createApiKeyAction,
  createWebhookAction,
  revokeIntegrationAction,
} from "@/app/actions/customer-api";
import Button from "@/components/_ui/button";
import Field from "@/components/_ui/field";
import { Input } from "@/components/_ui/input";
import FormChoice from "@/components/_common/form-choice";
export default function CustomerApi({
  keys,
  hooks,
  canEdit,
}: {
  keys: { id: number; name: string; expires: string; scopes: string[] }[];
  hooks: { id: number; host: string; format: string }[];
  canEdit: boolean;
}) {
  const [profile, setProfile] = useState<ApiProfile>("intake");
  const [name, setName] = useState(""),
    [url, setUrl] = useState(""),
    [format, setFormat] = useState<"json" | "slack">("json"),
    [message, setMessage] = useState(""),
    [token, setToken] = useState("");
  const [pending, start] = useTransition(),
    prefix = useId();
  function run(
    fn: () => Promise<{ ok: boolean; error?: string; token?: string }>,
  ) {
    start(async () => {
      try {
        const r = await fn();
        setMessage(r.ok ? "Saved." : (r.error ?? "Could not save."));
        if (r.token) setToken(r.token);
      } catch {
        setMessage("Could not save integration.");
      }
    });
  }
  return (
    <div className="max-w-2xl space-y-6">
      <fieldset disabled={pending || !canEdit} className="space-y-3">
        <Field label="API key name" htmlFor={`${prefix}-name`}>
          <Input
            id={`${prefix}-name`}
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <FormChoice
          label="API permissions"
          value={profile}
          onChange={(v) => setProfile(v as ApiProfile)}
          disabled={pending || !canEdit}
          options={[
            { value: "intake", label: "Lead intake only" },
            { value: "read", label: "Read CRM records" },
            { value: "write", label: "Read and write CRM records" },
          ]}
        />
        <Button
          size="sm"
          variant="primary"
          onClick={() => run(() => createApiKeyAction(name, profile))}
        >
          Create API key
        </Button>
        <p className="text-subtle text-sm">
          Keys expire after 90 days, use the selected permissions, and stop
          working when their creator loses administrative access. Keep keys on
          your server, not in public form JavaScript.
        </p>
        {keys.map((k) => (
          <div key={k.id} className="flex justify-between gap-3 text-sm">
            <span>
              {k.name} · {k.scopes.join(", ")} · expires {k.expires}
            </span>
            <Button
              size="sm"
              variant="subtle"
              onClick={() => run(() => revokeIntegrationAction("key", k.id))}
            >
              Revoke
            </Button>
          </div>
        ))}
      </fieldset>
      <fieldset
        disabled={pending || !canEdit}
        className="border-border space-y-3 border-t pt-5"
      >
        <h3 className="eyebrow-style">Outbound webhooks</h3>
        <Field label="Destination URL" htmlFor={`${prefix}-url`}>
          <Input
            id={`${prefix}-url`}
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </Field>
        <FormChoice
          label="Payload"
          disabled={pending || !canEdit}
          value={format}
          onChange={(v) => setFormat(v as typeof format)}
          options={[
            { value: "json", label: "Signed CRM events" },
            { value: "slack", label: "Slack activity summaries" },
          ]}
        />
        <Button
          size="sm"
          variant="secondary"
          onClick={() => run(() => createWebhookAction(url, format))}
        >
          Add webhook
        </Button>
        <p className="text-subtle text-sm">
          New record-change events are delivered with retries. Receivers must
          deduplicate event IDs. Destinations must be approved in deployment
          configuration.
        </p>
        {hooks.map((h) => (
          <div key={h.id} className="flex justify-between gap-3 text-sm">
            <span>
              {h.host} · {h.format}
            </span>
            <Button
              size="sm"
              variant="subtle"
              onClick={() =>
                run(() => revokeIntegrationAction("webhook", h.id))
              }
            >
              Disable
            </Button>
          </div>
        ))}
      </fieldset>
      {token && (
        <div className="border-border space-y-2 rounded-lg border p-4">
          <p className="text-sm">
            Copy this new secret now. It will not be shown again.
          </p>
          <code className="block text-xs break-all">{token}</code>
          <Button size="sm" variant="subtle" onClick={() => setToken("")}>
            Dismiss secret
          </Button>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}

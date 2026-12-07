/**
 * Automation vocabulary, shared by the server (lib/db/automations.ts) and the
 * settings form. Kept apart from the database module because that one is
 * server-only and the form runs in the browser.
 */
export const TRIGGERS = {
  deal_stage_entered: "A deal enters a stage",
  deal_created: "A deal is created",
  company_created: "An account is created",
  lead_created: "A lead arrives",
  task_completed: "A task is completed",
} as const;
export const ACTIONS = {
  create_task: "Create a task",
  notify: "Send an in-app notification",
  email: "Send an email",
} as const;
export const RECIPIENTS = {
  record_owner: "The record's owner",
  actor: "Whoever made the change",
  specific_user: "A specific person",
} as const;

export type TriggerType = keyof typeof TRIGGERS;
export type ActionType = keyof typeof ACTIONS;
export type Recipient = keyof typeof RECIPIENTS;

export type Automation = {
  id: number;
  name: string;
  enabled: boolean;
  triggerType: TriggerType;
  triggerStageId: number | null;
  triggerStageName: string | null;
  actionType: ActionType;
  recipient: Recipient;
  recipientUserId: number | null;
  taskTitle: string | null;
  taskDueDays: number | null;
  message: string | null;
  revision: number;
  runs: number;
  lastRunAt: string | null;
};

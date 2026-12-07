import { day, text } from "./validation";
export type FieldEntity = "companies" | "contacts" | "deals";
export type FieldKind = "text" | "number" | "date" | "boolean" | "choice";
export type CustomField = {
  id: number;
  name: string;
  kind: FieldKind;
  options: string[];
  value: string | boolean | null;
  revision: number;
};
export function validCustomValue(
  field: Pick<CustomField, "kind" | "options">,
  value: unknown,
) {
  if (value === null) return true;
  switch (field.kind) {
    case "text":
      return text(value, 2000);
    case "number":
      return (
        typeof value === "string" && /^-?\d{1,12}(\.\d{1,6})?$/.test(value)
      );
    case "date":
      return day(value);
    case "boolean":
      return typeof value === "boolean";
    case "choice":
      return typeof value === "string" && field.options.includes(value);
  }
}

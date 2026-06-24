import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import type { FieldDef, SelectOption } from "../lib/hooks";

export function SelectChip({ option }: { option: SelectOption }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
      style={{ background: `${option.color}22`, color: shade(option.color) }}
    >
      {option.label}
    </span>
  );
}

function shade(hex: string): string {
  // darken for text contrast
  const c = hex.replace("#", "");
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  const f = 0.62;
  return `rgb(${Math.round(r * f)},${Math.round(g * f)},${Math.round(b * f)})`;
}

/** Inline editable cell used in the table view. */
export function EditableCell({
  field,
  value,
  onChange,
  canEdit,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editing) ref.current?.focus();
  }, [editing]);

  const commit = (v: unknown) => {
    onChange(v);
    setEditing(false);
  };

  if (field.type === "checkbox") {
    const checked = !!value;
    return (
      <button
        disabled={!canEdit}
        onClick={() => canEdit && onChange(!checked)}
        className={`grid size-5 place-items-center rounded-md border transition ${
          checked ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card"
        }`}
      >
        {checked && <Check className="size-3.5" />}
      </button>
    );
  }

  if (field.type === "select") {
    const options = field.config.options ?? [];
    const current = options.find((o) => o.label === value);
    if (editing && canEdit) {
      return (
        <select
          autoFocus
          defaultValue={(value as string) ?? ""}
          onBlur={() => setEditing(false)}
          onChange={(e) => commit(e.target.value || null)}
          className="w-full rounded-md border border-primary bg-card px-1.5 py-1 text-xs outline-none"
        >
          <option value="">—</option>
          {options.map((o) => (
            <option key={o.label} value={o.label}>{o.label}</option>
          ))}
        </select>
      );
    }
    return (
      <div onClick={() => canEdit && setEditing(true)} className="min-h-[24px] cursor-pointer">
        {current ? <SelectChip option={current} /> : <span className="text-muted-foreground">—</span>}
      </div>
    );
  }

  const display = value === undefined || value === null || value === "" ? "" : String(value);

  if (editing && canEdit) {
    const common = {
      ref: ref as never,
      defaultValue: display,
      onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        commit(field.type === "number" ? numOrNull(e.target.value) : e.target.value),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "Enter" && field.type !== "longtext") (e.target as HTMLElement).blur();
        if (e.key === "Escape") setEditing(false);
      },
      className: "w-full rounded-md border border-primary bg-card px-1.5 py-1 text-sm outline-none",
    };
    if (field.type === "longtext")
      return <textarea {...(common as object)} rows={2} />;
    return (
      <input
        {...(common as object)}
        type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "email" ? "email" : field.type === "url" ? "url" : "text"}
      />
    );
  }

  return (
    <div
      onClick={() => canEdit && setEditing(true)}
      className={`min-h-[24px] truncate text-sm ${canEdit ? "cursor-text" : ""} ${display ? "" : "text-muted-foreground"}`}
    >
      {field.type === "url" && display ? (
        <a href={display} target="_blank" rel="noreferrer" className="text-primary underline" onClick={(e) => e.stopPropagation()}>{display}</a>
      ) : (
        display || "—"
      )}
    </div>
  );
}

function numOrNull(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

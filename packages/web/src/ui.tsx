import { type ButtonHTMLAttributes, type FocusEvent, useId } from "react";

/** The standard button used across the app. */
export function Button({
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`rounded-md border border-control bg-surface px-3 py-1.5 text-sm font-medium hover:bg-hover disabled:cursor-default disabled:opacity-40 ${className}`}
      {...props}
    />
  );
}

/** The look of every text box and list. Size and margins are up to the user. */
export const inputClass =
  "rounded-md border border-control bg-surface px-3 py-1.5 text-sm";

const fieldClass = `mt-1 block w-full font-normal ${inputClass}`;

type FieldProps = {
  label: string;
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
};

/** A text field that saves when you leave it, so one edit is one undo step. */
export function Field({ label, value, onCommit, multiline }: FieldProps) {
  const id = useId();
  const shared = {
    id,
    className: fieldClass,
    defaultValue: value,
    onBlur: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.target.value !== value) onCommit(event.target.value);
    },
  };
  return (
    <div className="text-sm font-medium">
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea key={value} rows={4} {...shared} />
      ) : (
        <input
          key={value}
          {...shared}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      )}
    </div>
  );
}

type ChoiceProps = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
};

export function Choice({ label, value, options, onChange }: ChoiceProps) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <select
        className={fieldClass}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

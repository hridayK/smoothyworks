import { type ButtonHTMLAttributes, type FocusEvent, useId } from "react";

/** The standard button used across the app. */
export function Button({
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={`rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-100 disabled:cursor-default disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:hover:bg-stone-800 ${className}`}
      {...props}
    />
  );
}

const inputClass =
  "mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-normal dark:border-stone-700 dark:bg-stone-900";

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
    className: inputClass,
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
        className={inputClass}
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

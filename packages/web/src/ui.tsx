import type { ButtonHTMLAttributes } from "react";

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

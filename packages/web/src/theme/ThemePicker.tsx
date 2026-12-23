import { useState } from "react";
import { inputClass } from "../ui.tsx";
import {
  chooseTheme,
  THEMES,
  type ThemeChoice,
  themeChoice,
} from "./themes.ts";

export function ThemePicker() {
  const [choice, setChoice] = useState(themeChoice);
  return (
    <select
      aria-label="Theme"
      className={inputClass}
      value={choice}
      onChange={(event) => {
        const next = event.target.value as ThemeChoice;
        chooseTheme(next);
        setChoice(next);
      }}
    >
      <option value="system">System theme</option>
      {THEMES.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  );
}

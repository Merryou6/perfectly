import { useState } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import "./PasswordField.css";

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  placeholder?: string;
  hint?: string;
  error?: string;
}

export function PasswordField({ id, label, value, onChange, autoComplete, placeholder, hint, error }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const ToggleIcon = visible ? EyeOff : Eye;

  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="account-input-wrap">
        <LockKeyhole size={17} aria-hidden="true" />
        <input
          id={id}
          className="account-input"
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          value={value}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="icon-button password-toggle"
          aria-label={`${visible ? "隐藏" : "显示"}${label}`}
          onClick={() => setVisible(!visible)}
        >
          <ToggleIcon size={17} aria-hidden="true" />
        </button>
      </div>
      {error ? <p className="form-error" id={`${id}-error`} role="alert">{error}</p> : hint ? <p id={`${id}-hint`} className="account-field-hint">{hint}</p> : null}
    </div>
  );
}

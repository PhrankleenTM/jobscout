import { useState, type InputHTMLAttributes } from "react";

/** A curtain that opens to reveal the password and closes to hide it again. */
export function PeekButton({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`peek${shown ? " shown" : ""}`}
      aria-pressed={shown}
      aria-label={shown ? "Hide password" : "Show password"}
      title={shown ? "Hide password" : "Show password"}
      onClick={(event) => {
        // The button often sits inside a <label>, which would focus the input.
        event.preventDefault();
        onToggle();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path className="peek-rod" d="M2.5 4.5h19" />
        <circle className="peek-finial" cx="2.5" cy="4.5" r="0.9" />
        <circle className="peek-finial" cx="21.5" cy="4.5" r="0.9" />
        <path className="peek-curtain peek-left" d="M4 5C3.3 9 4.7 13 3.9 20H12C10.4 15 11.8 9 11.2 5Z" />
        <path className="peek-curtain peek-right" d="M20 5C20.7 9 19.3 13 20.1 20H12C13.6 15 12.2 9 12.8 5Z" />
        <path className="peek-fold" d="M6.4 6C5.9 10 6.9 14 6.2 19" />
        <path className="peek-fold" d="M8.7 6C8.3 10 9.1 14 8.6 19" />
        <path className="peek-fold" d="M17.6 6C18.1 10 17.1 14 17.8 19" />
        <path className="peek-fold" d="M15.3 6C15.7 10 14.9 14 15.4 19" />
        <path className="peek-spark" d="M12 7.6 12.9 11.6 17 12.5 12.9 13.4 12 17.4 11.1 13.4 7 12.5 11.1 11.6Z" />
        <circle className="peek-dot peek-dot-a" cx="8.6" cy="9.4" r="0.55" />
        <circle className="peek-dot peek-dot-b" cx="15.4" cy="9.4" r="0.55" />
      </svg>
    </button>
  );
}

/** A password input with a show/hide button at the end. */
export function PasswordInput({ value, onChange, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <span className="password-wrap">
      <input {...rest} type={shown ? "text" : "password"} value={value} onChange={onChange} />
      <PeekButton shown={shown} onToggle={() => setShown((open) => !open)} />
    </span>
  );
}

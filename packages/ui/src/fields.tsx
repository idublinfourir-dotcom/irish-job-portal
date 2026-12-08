import { useId, type ComponentProps, type ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icons";

// Input states from frame NS4: Default, Focus (css), Passed check, Blocked, Error, Disabled. 54 px high (48 on a phone), a pill; a textarea has the 24 px corner.
type Status = "passed" | "blocked";
/** `icon` is a small picture inside the left end of the field (frame NS3: an envelope in the email field, a padlock in the password field). */
type Common = { label: string; help?: string; note?: string; status?: Status; error?: string; icon?: IconName };

/** The look of every text field and select (a pill, 54 px high), one place so MonthField's selects match Input and Select. */
const controlClass = (border: string) => cx("w-full min-h-12 rounded-pill border-[1.5px] bg-white px-5 py-2 text-ink placeholder:text-faint disabled:border-disabled disabled:bg-disabled disabled:text-disabled-ink sm:min-h-[54px]", border);

type Wired = { id: string; "aria-describedby"?: string; "aria-invalid"?: true; className: string };

/** Label, control, then help, note and error text, each linked to the control by aria-describedby. */
function Field({ id, label, help, note, status, error, icon, render }: Common & { id?: string; render: (p: Wired) => ReactNode }) {
  const auto = useId();
  const fid = id ?? auto;
  const described = [help && `${fid}-help`, note && `${fid}-note`, error && `${fid}-error`].filter(Boolean).join(" ");
  const bad = !!error || status === "blocked";
  const border = bad ? "border-error" : status === "passed" ? "border-deep-green" : "border-line focus:border-ink";
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={fid} className="mb-0.5 text-small font-semibold">
        {label}
      </label>
      <span className="relative block">
        {icon && <Icon name={icon} size={18} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-muted" />}
        {render({
          id: fid,
          "aria-describedby": described || undefined,
          ...(error ? { "aria-invalid": true as const } : {}),
          className: cx(controlClass(border), icon && "pl-12"),
        })}
      </span>
      {help && (
        <p id={`${fid}-help`} className="text-small text-muted">
          {help}
        </p>
      )}
      {note && (
        <p id={`${fid}-note`} className={cx("flex items-center gap-1.5 text-[13px] font-medium", status === "blocked" ? "text-error" : "text-pressed-dark")}>
          {status && <Icon name={status === "passed" ? "check" : "warning"} size={14} />}
          {note}
        </p>
      )}
      {error && (
        <p id={`${fid}-error`} role="alert" className="flex items-center gap-1.5 text-[13px] font-medium text-error">
          <Icon name="warning" size={14} />
          {error}
        </p>
      )}
    </div>
  );
}

type Rest<T extends "input" | "select" | "textarea"> = Omit<ComponentProps<T>, keyof Common | "children">;

export function Input({ label, help, note, status, error, icon, ...rest }: Common & Rest<"input">) {
  return <Field id={rest.id} {...{ label, help, note, status, error, icon }} render={(p) => <input {...rest} {...p} className={cx(p.className, rest.className)} />} />;
}

export function Textarea({ label, help, note, status, error, ...rest }: Common & Rest<"textarea">) {
  return <Field id={rest.id} {...{ label, help, note, status, error }} render={(p) => <textarea rows={4} {...rest} {...p} className={cx(p.className.replace("rounded-pill", "rounded-control").replace("py-2", "py-4"), rest.className)} />} />;
}

export function Select({ label, help, note, status, error, icon, children, ...rest }: Common & Rest<"select"> & { children: ReactNode }) {
  return (
    <Field
      id={rest.id}
      {...{ label, help, note, status, error, icon }}
      render={(p) => (
        <span className="relative block">
          <select {...rest} {...p} className={cx(p.className, "appearance-none pr-12", rest.className)}>
            {children}
          </select>
          <Icon name="down" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted" />
        </span>
      )}
    />
  );
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * A month and a year as two selects (a native month input only changes the year by scrolling a narrow list). Plain markup, no client code, so a GET form works without
 * JavaScript: the two selects are named `${name}-month` ("01" to "12") and `${name}-year`; `readMonth` joins them to YYYY-MM. `min` and `max` (YYYY-MM) bound the year list only;
 * the months of the edge years are for the reader's own check. Without `min` the list reaches 60 years back from this year, without `max` it stops at this year.
 */
export function MonthField({ name, label, defaultValue, required, min, max, help, error }: { name: string; label: string; defaultValue?: string; required?: boolean; min?: string; max?: string; help?: string; error?: string }) {
  const id = useId();
  const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  const now = new Date().getUTCFullYear();
  const [, dy = "", dm = ""] = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(defaultValue ?? "") ?? [];
  const top = max ? Number(max.slice(0, 4)) : now, bottom = min ? Number(min.slice(0, 4)) : now - 60;
  let years = Array.from({ length: Math.max(top - bottom + 1, 0) }, (_, i) => String(top - i));
  if (dy && !years.includes(dy)) years = [...years, dy].sort((a, b) => Number(b) - Number(a)); // a year already chosen stays selectable
  const cls = controlClass(error ? "border-error" : "border-line focus:border-ink") + " appearance-none pr-12";
  const pick = (part: "month" | "year", value: string, options: [string, string][]) => (
    <span className="relative block">
      <label htmlFor={`${id}-${part}`} className="sr-only">{part === "month" ? "Month" : "Year"}</label>
      <select id={`${id}-${part}`} name={`${name}-${part}`} defaultValue={value} required={required} aria-invalid={error ? true : undefined} className={cls}>
        <option value="">{part === "month" ? "Month" : "Year"}</option>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <Icon name="down" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-muted" />
    </span>
  );
  return (
    <fieldset aria-describedby={described} className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-2 text-small font-semibold">{label}</legend>
      <div className="grid grid-cols-[3fr_2fr] gap-3">
        {pick("month", dm, MONTH_NAMES.map((t, i) => [String(i + 1).padStart(2, "0"), t]))}
        {pick("year", dy, years.map((y) => [y, y]))}
      </div>
      {help && <p id={`${id}-help`} className="text-small text-muted">{help}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="flex items-center gap-1.5 text-[13px] font-medium text-error">
          <Icon name="warning" size={14} />
          {error}
        </p>
      )}
    </fieldset>
  );
}

type ChoiceProps = { label: string; help?: string; error?: string } & Omit<ComponentProps<"input">, "type" | "children" | "role">;

/** Checkbox, Radio and Toggle share one markup: the label wraps the control, so every control has a label. */
function Choice({ type, role, label, help, error, className, ...rest }: ChoiceProps & { type: "checkbox" | "radio"; role?: "switch" }) {
  const auto = useId();
  const id = rest.id ?? auto;
  const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ");
  const toggle = role === "switch";
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3">
        <input
          {...rest}
          id={id}
          type={type}
          role={role}
          aria-describedby={described || undefined}
          aria-invalid={error ? true : undefined}
          className={cx(toggle ? "h-6 w-11 appearance-none rounded-pill bg-line checked:bg-deep-green relative before:absolute before:left-0.5 before:top-0.5 before:size-5 before:rounded-pill before:bg-white before:transition-transform checked:before:translate-x-5" : "size-5 accent-deep-green", "disabled:opacity-60", className)}
        />
        <span>{label}</span>
      </label>
      {help && (
        <p id={`${id}-help`} className="ml-8 text-small text-muted">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="ml-8 text-small font-semibold text-error">
          {error}
        </p>
      )}
    </div>
  );
}

export const Checkbox = (p: ChoiceProps) => <Choice type="checkbox" {...p} />;
export const Radio = (p: ChoiceProps) => <Choice type="radio" {...p} />;
export const Toggle = (p: ChoiceProps) => <Choice type="checkbox" role="switch" {...p} />;

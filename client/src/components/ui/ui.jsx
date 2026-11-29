import { forwardRef, useId, useRef } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Inbox,
  LoaderCircle,
  OctagonX,
  RefreshCw,
} from "lucide-react";
import { TH_MONTHS, fmtInt, parseYmd } from "../../lib/format";

const TH_WEEKDAYS = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
/** '2026-11-29' → 'ส. 29 พ.ย. 2026' — the browser renders the field in the PC's locale, this line is the same for everyone. */
function thaiDateCaption(iso) {
  const p = parseYmd(iso);
  if (!p) return null;
  const wd = TH_WEEKDAYS[new Date(p.y, p.m - 1, p.d).getDay()];
  return `${wd} ${p.d} ${TH_MONTHS[p.m - 1]} ${p.y}`;
}

export const cx = (...xs) => xs.filter(Boolean).join(" ");

/* ---------------------------------------------------------------- tones */
export const TONE = {
  good: "bg-good-soft text-good-ink border-good/30",
  warn: "bg-warn-soft text-warn-ink border-warn/40",
  crit: "bg-crit-soft text-crit-ink border-crit/30",
  accent: "bg-accent-soft text-accent-ink border-accent/30",
  info: "bg-info-soft text-info-ink border-info/30",
  pending: "bg-pending-soft text-pending-ink border-pending/35",
  neutral: "bg-surface-3 text-muted border-line",
};
export const TONE_TEXT = {
  good: "text-good-ink",
  warn: "text-warn-ink",
  crit: "text-crit-ink",
  accent: "text-accent-ink",
  info: "text-info-ink",
  pending: "text-pending-ink",
  neutral: "text-muted",
};
export const TONE_DOT = {
  good: "bg-good",
  warn: "bg-warn",
  crit: "bg-crit",
  accent: "bg-accent",
  info: "bg-info",
  pending: "bg-pending",
  neutral: "bg-subtle",
};

/* -------------------------------------------------------------- buttons */
const BTN_VARIANT = {
  primary:
    "bg-accent text-on-accent hover:brightness-110 shadow-[0_6px_18px_-10px_var(--accent)] border-transparent",
  secondary:
    "bg-surface-2 text-fg border-line hover:bg-surface-3 hover:border-line-strong",
  ghost:
    "bg-transparent text-muted border-transparent hover:bg-surface-3 hover:text-fg",
  danger: "bg-crit text-white border-transparent hover:brightness-110",
  "danger-soft": "bg-crit-soft text-crit-ink border-crit/30 hover:bg-crit/20",
};
const BTN_SIZE = {
  xs: "h-7 px-2 text-xs gap-1 rounded-lg",
  sm: "h-8 px-3 text-[13px] gap-1.5 rounded-lg",
  md: "h-9 px-3.5 text-sm gap-2 rounded-xl",
  lg: "h-11 px-5 text-[15px] gap-2 rounded-xl",
};

export const Button = forwardRef(function Button(
  {
    variant = "secondary",
    size = "md",
    icon: Icon,
    iconRight: IconRight,
    loading,
    className,
    children,
    disabled,
    type = "button",
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        "inline-flex shrink-0 items-center justify-center border font-medium whitespace-nowrap transition select-none",
        "disabled:cursor-not-allowed disabled:opacity-50",
        BTN_VARIANT[variant],
        BTN_SIZE[size],
        className,
      )}
      {...rest}
    >
      {loading ? (
        <LoaderCircle className="size-4 animate-spin" aria-hidden />
      ) : Icon ? (
        <Icon className={size === "xs" ? "size-3.5" : "size-4"} aria-hidden />
      ) : null}
      {children}
      {IconRight && <IconRight className="size-4" aria-hidden />}
    </button>
  );
});

export function IconButton({
  icon: Icon,
  label,
  className,
  badge,
  size = "md",
  ...rest
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        "relative inline-flex shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 text-muted transition hover:border-line-strong hover:text-fg",
        size === "sm" ? "size-8" : "size-10",
        className,
      )}
      {...rest}
    >
      <Icon className={size === "sm" ? "size-4" : "size-[18px]"} aria-hidden />
      {badge ? (
        <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-crit px-1 text-[11px] leading-none font-semibold text-white ring-2 ring-page">
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </button>
  );
}

/* ---------------------------------------------------------------- cards */
export function Card({ className, children, ...rest }) {
  return (
    <section
      className={cx(
        "rounded-2xl border border-line bg-surface shadow-card",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
  className,
}) {
  return (
    <header
      className={cx(
        "flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-4 pb-3",
        className,
      )}
    >
      {Icon && (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
          <Icon className="size-4" aria-hidden />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[15px] font-semibold text-fg">{title}</h2>
        {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </header>
  );
}

/* --------------------------------------------------------------- badges */
export function Badge({
  tone = "neutral",
  icon: Icon,
  children,
  className,
  title,
  size = "sm",
}) {
  return (
    <span
      title={title}
      className={cx(
        "inline-flex max-w-full items-center gap-1 rounded-md border font-semibold whitespace-nowrap",
        size === "xs" ? "px-1.5 py-px text-[11px]" : "px-2 py-0.5 text-xs",
        TONE[tone],
        className,
      )}
    >
      {Icon && (
        <Icon
          className={size === "xs" ? "size-3" : "size-3.5"}
          aria-hidden
          strokeWidth={2.25}
        />
      )}
      <span className="truncate">{children}</span>
    </span>
  );
}

export function Pill({ children, className }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full bg-accent px-2 py-0.5 text-[11px] leading-none font-semibold text-white",
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------- loading/states */
export function Spinner({ className }) {
  return (
    <LoaderCircle
      className={cx("size-5 animate-spin text-muted", className)}
      aria-label="กำลังโหลด"
    />
  );
}

/** Keeps the previous render visible, dimmed, while data refetches. */
export function Stale({ active, className, children }) {
  return (
    <div
      className={cx(
        "transition-opacity duration-200",
        active && "pointer-events-none opacity-50",
        className,
      )}
      aria-busy={active || undefined}
    >
      {children}
    </div>
  );
}

export function LoadingBlock({ label = "กำลังโหลดข้อมูล…", className }) {
  return (
    <div
      className={cx(
        "flex items-center justify-center gap-2 py-16 text-sm text-muted",
        className,
      )}
    >
      <Spinner className="size-4" /> {label}
    </div>
  );
}

export function ErrorBanner({ error, onRetry, className }) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className={cx(
        "flex items-start gap-3 rounded-xl border border-crit/30 bg-crit-soft px-4 py-3 text-sm text-fg",
        className,
      )}
    >
      <OctagonX className="mt-0.5 size-4 shrink-0 text-crit-ink" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-crit-ink">โหลดข้อมูลไม่สำเร็จ</p>
        <p className="break-words text-muted">
          {error.message || String(error)}
        </p>
      </div>
      {onRetry && (
        <Button
          size="sm"
          variant="secondary"
          icon={RefreshCw}
          onClick={onRetry}
        >
          ลองใหม่
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
  compact,
}) {
  return (
    <div
      className={cx(
        "flex flex-col items-center justify-center text-center",
        compact ? "px-4 py-8" : "px-6 py-14",
        className,
      )}
    >
      <span className="mb-3 flex size-12 items-center justify-center rounded-2xl border border-line bg-surface-2 text-subtle">
        <Icon className="size-6" aria-hidden />
      </span>
      <p className="font-semibold text-fg">{title}</p>
      {description && (
        <p className="mt-1 max-w-md text-sm text-muted">{description}</p>
      )}
      {action && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {action}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- forms */
export const inputCls =
  "h-9 rounded-xl border border-line bg-surface-2 px-3 text-sm text-fg placeholder:text-subtle transition outline-none hover:border-line-strong focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-60";

/** w-full unless the caller sets its own width (avoids w-full vs w-auto conflicts). */
const hasWidth = (c) => /(^|\s)w-/.test(c || "");

export const Input = forwardRef(function Input({ className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={cx(inputCls, !hasWidth(className) && "w-full", className)}
      {...rest}
    />
  );
});

/**
 * <input type="date"> with an explicit calendar button. The native indicator is tiny and nearly invisible on the dark
 * theme, so the button opens the picker with showPicker() (Chrome/Edge/Safari 16+); browsers without it just focus the field.
 */
export const DateInput = forwardRef(function DateInput(
  { className, inputClassName, caption = true, ...rest },
  ref,
) {
  const inner = useRef(null);
  const setRef = (el) => {
    inner.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };
  const openPicker = () => {
    const el = inner.current;
    if (!el || el.disabled) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  };
  const captionText = caption ? thaiDateCaption(rest.value) : null;
  return (
    <span
      className={cx(
        "inline-block",
        !hasWidth(className) && "w-full",
        className,
      )}
    >
      <span className="relative flex w-full">
        <input
          ref={setRef}
          type="date"
          className={cx(
            inputCls,
            "w-full pr-9 tabular-nums [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-y-0 [&::-webkit-calendar-picker-indicator]:right-0 [&::-webkit-calendar-picker-indicator]:w-9 [&::-webkit-calendar-picker-indicator]:opacity-0",
            inputClassName,
          )}
          {...rest}
        />
        <button
          type="button"
          onClick={openPicker}
          tabIndex={-1}
          aria-label="เปิดปฏิทิน"
          title="เปิดปฏิทิน"
          disabled={rest.disabled}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-xl disabled:opacity-60"
        >
          <span className="flex size-6 items-center justify-center rounded-md bg-accent-soft text-accent-ink transition hover:bg-accent/25">
            <CalendarDays className="size-4" aria-hidden />
          </span>
        </button>
      </span>
      {captionText && (
        <span
          className="mt-1 block text-xs text-muted tabular-nums"
          aria-live="polite"
        >
          {captionText}
        </span>
      )}
    </span>
  );
});

export const Textarea = forwardRef(function Textarea(
  { className, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      className={cx(inputCls, "h-auto w-full py-2 leading-relaxed", className)}
      {...rest}
    />
  );
});

export function Select({ className, children, ...rest }) {
  return (
    <select
      className={cx(
        inputCls,
        !hasWidth(className) && "w-full",
        "cursor-pointer pr-8",
        className,
      )}
      {...rest}
    >
      {children}
    </select>
  );
}

export function Field({ label, hint, error, children, className, htmlFor }) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="text-[13px] font-medium text-fg">
          {label}
        </label>
      )}
      {children}
      {hint && !error && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="text-xs text-crit-ink">{error}</p>}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled, id }) {
  const autoId = useId();
  const sid = id || autoId;
  return (
    <label
      htmlFor={sid}
      className={cx(
        "inline-flex items-center gap-2 text-sm text-fg select-none",
        disabled ? "opacity-60" : "cursor-pointer",
      )}
    >
      <button
        id={sid}
        type="button"
        role="switch"
        aria-checked={!!checked}
        disabled={disabled}
        onClick={() => onChange?.(!checked)}
        className={cx(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition",
          checked
            ? "border-accent bg-accent"
            : "border-line-strong bg-surface-3",
        )}
      >
        <span
          className={cx(
            "inline-block size-3.5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-[18px]" : "translate-x-[2px]",
          )}
        />
      </button>
      {label}
    </label>
  );
}

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
  className,
  ...rest
}) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={!!checked}
      ref={(el) => {
        if (el) el.indeterminate = !!indeterminate;
      }}
      onChange={(e) => onChange?.(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className={cx(
        "size-4 cursor-pointer rounded border-line-strong accent-[var(--accent)]",
        className,
      )}
      {...rest}
    />
  );
}

/* ----------------------------------------------------- segmented / tabs */
export function SegmentedControl({
  options,
  value,
  onChange,
  size = "md",
  className,
  ariaLabel,
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cx(
        "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-line bg-surface-2 p-0.5",
        className,
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cx(
              "inline-flex items-center gap-1.5 rounded-[10px] font-medium whitespace-nowrap transition",
              size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]",
              active
                ? "bg-surface text-fg shadow-sm ring-1 ring-line-strong"
                : "text-muted hover:text-fg",
            )}
          >
            {Icon && (
              <Icon
                className={cx("size-3.5", o.tone ? TONE_TEXT[o.tone] : "")}
                aria-hidden
              />
            )}
            {o.label}
            {o.count !== undefined && (
              <span
                className={cx(
                  "rounded-md px-1.5 text-[11px] tabular-nums",
                  active
                    ? "bg-surface-3 text-fg"
                    : "bg-surface-3/60 text-muted",
                )}
              >
                {fmtInt(o.count)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div
      role="tablist"
      className={cx(
        "flex items-center gap-1 overflow-x-auto border-b border-line",
        className,
      )}
    >
      {tabs.map((t) => {
        const active = t.value === value;
        const Icon = t.icon;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cx(
              "-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition",
              active
                ? "border-accent text-fg"
                : "border-transparent text-muted hover:text-fg",
            )}
          >
            {Icon && (
              <Icon
                className={cx("size-4", active ? "text-accent-ink" : "")}
                aria-hidden
              />
            )}
            {t.label}
            {t.badge !== undefined && t.badge !== null && (
              <span className="rounded-md bg-surface-3 px-1.5 text-[11px] text-muted tabular-nums">
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------ pagination */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
  sizes = [50, 100, 200],
  className,
}) {
  const pages = Math.max(1, Math.ceil((total || 0) / pageSize));
  const start = total ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(total || 0, page * pageSize);
  return (
    <div
      className={cx(
        "flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px] text-muted",
        className,
      )}
    >
      <div className="flex items-center gap-2">
        <span className="tabular-nums">
          {fmtInt(start)}–{fmtInt(end)} จาก {fmtInt(total || 0)} รายการ
        </span>
        {onPageSize && (
          <label className="flex items-center gap-1.5">
            <span className="sr-only">จำนวนต่อหน้า</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSize(Number(e.target.value))}
              className="h-7 cursor-pointer rounded-lg border border-line bg-surface-2 px-2 text-xs text-fg outline-none focus:border-accent"
            >
              {sizes.map((s) => (
                <option key={s} value={s}>
                  {s} / หน้า
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-1">
        <Button
          size="xs"
          variant="ghost"
          icon={ChevronLeft}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="หน้าก่อนหน้า"
        >
          ก่อนหน้า
        </Button>
        <span className="px-2 tabular-nums">
          หน้า {fmtInt(page)} / {fmtInt(pages)}
        </span>
        <Button
          size="xs"
          variant="ghost"
          iconRight={ChevronRight}
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="หน้าถัดไป"
        >
          ถัดไป
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------- misc helpers */
/** Truncated single-line text with the full value in a native tooltip. */
export function Trunc({ children, className, title }) {
  const text = title ?? (typeof children === "string" ? children : undefined);
  return (
    <span className={cx("block truncate", className)} title={text}>
      {children}
    </span>
  );
}

export function Dash() {
  return <span className="text-subtle">–</span>;
}

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "./utils";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children"> & {
  options: SelectOption[];
  variant?: "default" | "inline";
};

function findNextEnabled(options: SelectOption[], start: number, step: 1 | -1): number {
  if (options.length === 0) {
    return -1;
  }
  for (let i = 0; i < options.length; i += 1) {
    const idx = (start + step * (i + 1) + options.length) % options.length;
    if (!options[idx].disabled) {
      return idx;
    }
  }
  return -1;
}

export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select(
  {
    options,
    variant = "default",
    className,
    value,
    defaultValue,
    disabled,
    onChange,
    id,
    name,
    title,
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledBy,
    "aria-describedby": ariaDescribedBy,
  },
  forwardedRef,
) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(() => {
    if (defaultValue !== undefined) {
      return String(defaultValue);
    }
    return options[0]?.value ?? "";
  });

  const currentValue = isControlled ? String(value) : internalValue;
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === currentValue),
  );
  const selectedOption = options.find((option) => option.value === currentValue) ?? options[0];

  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<number>(selectedIndex);
  const [coords, setCoords] = useState<{ top: number; left: number; minWidth: number } | null>(null);

  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const setRefs = useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof forwardedRef === "function") {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef],
  );

  const commitValue = useCallback(
    (nextValue: string) => {
      setOpen(false);
      if (!isControlled) {
        setInternalValue(nextValue);
      }
      if (nextValue !== currentValue && onChange) {
        const synthetic = {
          target: { value: nextValue, name: name ?? "" },
          currentTarget: { value: nextValue, name: name ?? "" },
        } as unknown as ChangeEvent<HTMLSelectElement>;
        onChange(synthetic);
      }
      triggerRef.current?.focus();
    },
    [currentValue, isControlled, name, onChange],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (!trigger) {
      return;
    }
    const rect = trigger.getBoundingClientRect();
    const minWidth = Math.max(rect.width, variant === "inline" ? 136 : 164);
    const popWidth = Math.max(popover?.offsetWidth || minWidth, minWidth);
    const estimatedHeight = Math.min(280, Math.max(44, options.length * 34 + 10));
    const popHeight = popover?.offsetHeight || estimatedHeight;
    const pad = 8;

    let left = rect.left;
    if (left + popWidth > window.innerWidth - pad) {
      left = Math.max(pad, rect.right - popWidth);
    }
    if (left < pad) {
      left = pad;
    }

    let top = rect.bottom + 4;
    if (top + popHeight > window.innerHeight - pad && rect.top - popHeight - 4 >= pad) {
      top = rect.top - popHeight - 4;
    } else if (top + popHeight > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - popHeight - pad);
    }

    setCoords({ top, left, minWidth });
  }, [options.length, variant]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    setHighlighted(selectedIndex);
    updatePosition();
  }, [open, selectedIndex, updatePosition]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !triggerRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleResize = () => setOpen(false);
    const handleScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open]);

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) {
      return;
    }
    if (!open) {
      if (
        event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Enter" ||
        event.key === " "
      ) {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }
    switch (event.key) {
      case "Escape":
        event.preventDefault();
        setOpen(false);
        return;
      case "Tab":
        setOpen(false);
        return;
      case "ArrowDown": {
        event.preventDefault();
        const next = findNextEnabled(options, highlighted, 1);
        if (next >= 0) {
          setHighlighted(next);
        }
        return;
      }
      case "ArrowUp": {
        event.preventDefault();
        const prev = findNextEnabled(options, highlighted, -1);
        if (prev >= 0) {
          setHighlighted(prev);
        }
        return;
      }
      case "Home": {
        event.preventDefault();
        const first = options.findIndex((o) => !o.disabled);
        if (first >= 0) {
          setHighlighted(first);
        }
        return;
      }
      case "End": {
        event.preventDefault();
        for (let i = options.length - 1; i >= 0; i -= 1) {
          if (!options[i].disabled) {
            setHighlighted(i);
            break;
          }
        }
        return;
      }
      case "Enter":
      case " ": {
        event.preventDefault();
        const target = options[highlighted];
        if (target && !target.disabled) {
          commitValue(target.value);
        }
        return;
      }
      default: {
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const ch = event.key.toLowerCase();
          const match = options.findIndex(
            (o, idx) => idx > highlighted && !o.disabled && o.label.toLowerCase().startsWith(ch),
          );
          const wrapMatch =
            match >= 0
              ? match
              : options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(ch));
          if (wrapMatch >= 0) {
            setHighlighted(wrapMatch);
          }
        }
      }
    }
  };

  const popover = open ? (
    <div
      ref={popoverRef}
      id={listboxId}
      role="listbox"
      aria-label={ariaLabel}
      className="k-select__popover"
      style={
        coords
          ? { top: `${coords.top}px`, left: `${coords.left}px`, minWidth: `${coords.minWidth}px` }
          : { top: "-9999px", left: "-9999px" }
      }
    >
      {options.map((option, index) => {
        const isSelected = option.value === currentValue;
        const isHighlighted = index === highlighted;
        return (
          <button
            key={option.value}
            type="button"
            role="option"
            aria-selected={isSelected}
            data-value={option.value}
            disabled={option.disabled}
            className={cx(
              "k-select__option",
              isSelected && "is-selected",
              isHighlighted && "is-highlighted",
            )}
            onMouseEnter={() => {
              if (!option.disabled) {
                setHighlighted(index);
              }
            }}
            onClick={() => {
              if (!option.disabled) {
                commitValue(option.value);
              }
            }}
          >
            <span className="k-select__option-label">{option.label}</span>
            {isSelected ? (
              <svg
                className="k-select__check"
                viewBox="0 0 16 16"
                width="13"
                height="13"
                aria-hidden="true"
              >
                <path
                  d="M3.2 8.4 6.4 11.6 12.8 4.8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : null}
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <>
      <button
        ref={setRefs}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        value={currentValue}
        data-value={currentValue}
        title={title}
        disabled={disabled}
        className={cx(
          "k-select",
          variant === "inline" && "k-select--inline",
          open && "is-open",
          className,
        )}
        onClick={() => {
          if (!disabled) {
            setOpen((previous) => !previous);
          }
        }}
        onKeyDown={handleKeyDown}
      >
        <span className="k-select__label">{selectedOption?.label ?? ""}</span>
        <svg
          className="k-select__chevron"
          viewBox="0 0 16 16"
          width="13"
          height="13"
          aria-hidden="true"
        >
          <path
            d="M4.2 6.2 8 10l3.8-3.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {popover ? createPortal(popover, document.body) : null}
    </>
  );
});

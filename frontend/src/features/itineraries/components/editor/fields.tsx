"use client";

import type { ReactNode } from "react";

import type { City } from "../../types";
import { ui } from "../../ui";

/** A labelled field */
export function Field({ id, label, children, className = "" }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={id} className={ui.label}>
        {label}
      </label>
      {children}
    </div>
  );
}

/** The seeded cities, those of the trip's countries first */
export function CitySelect({
  id,
  cities,
  tripCountries,
  value,
  onChange,
  placeholder = "Choose a city",
}: {
  id: string;
  cities: City[];
  tripCountries: string[];
  value: string;
  onChange: (cityId: string) => void;
  placeholder?: string;
}) {
  const inTrip = cities.filter((c) => tripCountries.includes(c.countryCode));
  const others = cities.filter((c) => !tripCountries.includes(c.countryCode));
  return (
    <select id={id} className={ui.input} value={value} required onChange={(e) => onChange(e.target.value)}>
      <option value="" disabled>
        {placeholder}
      </option>
      {inTrip.length > 0 && (
        <optgroup label="In this trip's countries">
          {inTrip.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      )}
      {others.length > 0 && (
        <optgroup label="Elsewhere">
          {others.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

/** An amount and its currency, side by side */
export function MoneyFields({
  id,
  amount,
  currency,
  currencies,
  onAmount,
  onCurrency,
  required = true,
}: {
  id: string;
  amount: string;
  currency: string;
  currencies: string[];
  onAmount: (value: string) => void;
  onCurrency: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div className="flex gap-2">
      <Field id={`${id}-amount`} label="Amount" className="flex-1">
        <input
          id={`${id}-amount`}
          className={ui.input}
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={amount}
          required={required}
          placeholder="0.00"
          onChange={(e) => onAmount(e.target.value)}
        />
      </Field>
      <Field id={`${id}-currency`} label="Currency" className="w-28">
        <select id={`${id}-currency`} className={ui.input} value={currency} onChange={(e) => onCurrency(e.target.value)}>
          {currencies.map((code) => (
            <option key={code}>{code}</option>
          ))}
        </select>
      </Field>
    </div>
  );
}

/** "12.5" → 12.5, or null when it is not a non-negative amount */
export function parseAmount(text: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(text.trim())) return null;
  return Number(text);
}

/** Opens a form in place of its button */
export function Toggle({ open, label, onOpen, children }: { open: boolean; label: string; onOpen: () => void; children: ReactNode }) {
  return open ? (
    <div className="mt-3 border-l-2 border-magenta pl-4">{children}</div>
  ) : (
    <button type="button" className={`${ui.link} mt-2`} onClick={onOpen}>
      + {label}
    </button>
  );
}

export function Alert({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className={ui.error}>
      {error}
    </p>
  ) : null;
}

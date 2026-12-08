"use client";

import { useId, useState, type FormEvent } from "react";

import { api } from "../../client";
import { money } from "../../format";
import { BUDGET_CATEGORIES, TRANSPORT_MODES, type BudgetCategory, type BudgetEntry, type City, type TransportCost, type TransportMode } from "../../types";
import { ui } from "../../ui";
import { useAction } from "../../useAction";
import { ConfirmDialog } from "../ConfirmDialog";
import { Alert, CitySelect, Field, MoneyFields, Toggle, parseAmount } from "./fields";

const categoryName = new Map(BUDGET_CATEGORIES);
const modeName = new Map(TRANSPORT_MODES);

type CostsProps = {
  itineraryId: string;
  dayId: string;
  cityId: string;
  currencies: string[];
  defaultCurrency: string;
};

/** ITN-14: a day's budget entries (food, accommodation, in-city transport, activities) */
export function BudgetEntries({ entries, ...props }: CostsProps & { entries: BudgetEntry[] }) {
  const [adding, setAdding] = useState(false);
  return (
    <section>
      <h4 className={ui.label}>Budget</h4>
      {entries.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {entries.map((entry) => (
            <BudgetRow key={entry.id} entry={entry} {...props} />
          ))}
        </ul>
      )}
      <Toggle open={adding} label="Add a cost" onOpen={() => setAdding(true)}>
        <BudgetForm {...props} onDone={() => setAdding(false)} />
      </Toggle>
    </section>
  );
}

function BudgetRow({ entry, ...props }: CostsProps & { entry: BudgetEntry }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="border-l-2 border-magenta pl-4">
        <BudgetForm {...props} entry={entry} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <CostRow
      label={categoryName.get(entry.category) ?? entry.category}
      note={entry.note}
      amount={money(entry.amount, entry.currency)}
      onEdit={() => setEditing(true)}
      deletePath={`/budgets/${entry.id}`}
      what="budget entry"
    />
  );
}

function BudgetForm({ itineraryId, dayId, currencies, defaultCurrency, entry, onDone }: CostsProps & { entry?: BudgetEntry; onDone: () => void }) {
  const id = useId();
  const { busy, error, setError, run } = useAction();
  const [category, setCategory] = useState<BudgetCategory>(entry?.category ?? "food");
  const [amount, setAmount] = useState(entry ? String(entry.amount) : "");
  const [currency, setCurrency] = useState(entry?.currency ?? defaultCurrency);
  const [note, setNote] = useState(entry?.note ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseAmount(amount);
    if (value === null) return setError("Enter a non-negative amount with at most 2 decimals.");
    const body = { category, amount: value, currency, note };
    const done = await run(() =>
      entry
        ? api(`/budgets/${entry.id}`, { method: "PATCH", body })
        : api(`/itineraries/${itineraryId}/days/${dayId}/budgets`, { method: "POST", body: note.trim() ? body : { category, amount: value, currency } }),
    );
    if (done.ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <div className="flex flex-wrap gap-3">
        <Field id={`${id}-category`} label="Category" className="w-48">
          <select id={`${id}-category`} className={ui.input} value={category} onChange={(e) => setCategory(e.target.value as BudgetCategory)}>
            {BUDGET_CATEGORIES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <div className="min-w-60 flex-1">
          <MoneyFields id={id} amount={amount} currency={currency} currencies={currencies} onAmount={setAmount} onCurrency={setCurrency} />
        </div>
      </div>
      <Field id={`${id}-note`} label="Note (optional)">
        <input id={`${id}-note`} className={ui.input} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Dinner on the Nile" />
      </Field>
      <Alert error={error} />
      <FormButtons busy={busy} onCancel={onDone} />
    </form>
  );
}

/** ITN-16: intercity transport, entered on the day of travel */
export function TransportCosts({
  costs,
  cities,
  tripCountries,
  ...props
}: CostsProps & { costs: TransportCost[]; cities: City[]; tripCountries: string[] }) {
  const [adding, setAdding] = useState(false);
  const cityName = (cityId: string) => cities.find((c) => c.id === cityId)?.name ?? cityId;
  return (
    <section>
      <h4 className={ui.label}>Getting between cities</h4>
      {costs.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {costs.map((cost) => (
            <TransportRow key={cost.id} cost={cost} cities={cities} tripCountries={tripCountries} cityName={cityName} {...props} />
          ))}
        </ul>
      )}
      <Toggle open={adding} label="Add transport" onOpen={() => setAdding(true)}>
        <TransportForm {...props} cities={cities} tripCountries={tripCountries} onDone={() => setAdding(false)} />
      </Toggle>
    </section>
  );
}

function TransportRow({
  cost,
  cityName,
  ...props
}: CostsProps & { cost: TransportCost; cities: City[]; tripCountries: string[]; cityName: (id: string) => string }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="border-l-2 border-magenta pl-4">
        <TransportForm {...props} cost={cost} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <CostRow
      label={`${modeName.get(cost.mode) ?? cost.mode}: ${cityName(cost.fromCityId)} → ${cityName(cost.toCityId)}`}
      note={cost.note}
      amount={money(cost.amount, cost.currency)}
      onEdit={() => setEditing(true)}
      deletePath={`/transport-costs/${cost.id}`}
      what="transport cost"
    />
  );
}

function TransportForm({
  itineraryId,
  dayId,
  cityId,
  currencies,
  defaultCurrency,
  cities,
  tripCountries,
  cost,
  onDone,
}: CostsProps & { cities: City[]; tripCountries: string[]; cost?: TransportCost; onDone: () => void }) {
  const id = useId();
  const { busy, error, setError, run } = useAction();
  const [mode, setMode] = useState<TransportMode>(cost?.mode ?? "flight");
  const [from, setFrom] = useState(cost?.fromCityId ?? "");
  const [to, setTo] = useState(cost?.toCityId ?? cityId);
  const [amount, setAmount] = useState(cost ? String(cost.amount) : "");
  const [currency, setCurrency] = useState(cost?.currency ?? defaultCurrency);
  const [note, setNote] = useState(cost?.note ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!from || !to) return setError("Choose where from and where to.");
    const value = parseAmount(amount);
    if (value === null) return setError("Enter a non-negative amount with at most 2 decimals.");
    const body = { mode, fromCityId: from, toCityId: to, amount: value, currency, dayId, ...(note.trim() || cost ? { note } : {}) };
    const done = await run(() =>
      cost ? api(`/transport-costs/${cost.id}`, { method: "PATCH", body }) : api(`/itineraries/${itineraryId}/transport-costs`, { method: "POST", body }),
    );
    if (done.ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <div className="flex flex-wrap gap-3">
        <Field id={`${id}-mode`} label="By" className="w-32">
          <select id={`${id}-mode`} className={ui.input} value={mode} onChange={(e) => setMode(e.target.value as TransportMode)}>
            {TRANSPORT_MODES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${id}-from`} label="From" className="min-w-36 flex-1">
          <CitySelect id={`${id}-from`} cities={cities} tripCountries={tripCountries} value={from} onChange={setFrom} />
        </Field>
        <Field id={`${id}-to`} label="To" className="min-w-36 flex-1">
          <CitySelect id={`${id}-to`} cities={cities} tripCountries={tripCountries} value={to} onChange={setTo} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-60 flex-1">
          <MoneyFields id={id} amount={amount} currency={currency} currencies={currencies} onAmount={setAmount} onCurrency={setCurrency} />
        </div>
        <Field id={`${id}-note`} label="Note (optional)" className="min-w-48 flex-1">
          <input id={`${id}-note`} className={ui.input} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Night train" />
        </Field>
      </div>
      <Alert error={error} />
      <FormButtons busy={busy} onCancel={onDone} />
    </form>
  );
}

function CostRow({
  label,
  note,
  amount,
  onEdit,
  deletePath,
  what,
}: {
  label: string;
  note: string;
  amount: string;
  onEdit: () => void;
  deletePath: string;
  what: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const remove = useAction();
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-dashed border-navy/20 pb-1.5 text-sm">
      <span className="font-semibold text-navy">{label}</span>
      {note && <span className="text-navy/60">{note}</span>}
      <span className="ml-auto font-semibold text-navy">{amount}</span>
      <span className="flex gap-3">
        <button type="button" className={ui.link} onClick={onEdit}>
          Edit
        </button>
        <button type="button" className={ui.link} onClick={() => setConfirming(true)}>
          Delete
        </button>
      </span>
      <ConfirmDialog
        open={confirming}
        title={`Delete this ${what}?`}
        message="The budget totals will be updated."
        confirmLabel="Delete"
        busy={remove.busy}
        error={remove.error}
        onConfirm={async () => {
          const done = await remove.run(() => api(deletePath, { method: "DELETE" }));
          if (done.ok) setConfirming(false);
        }}
        onCancel={() => {
          setConfirming(false);
          remove.setError(null);
        }}
      />
    </li>
  );
}

function FormButtons({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
  return (
    <div className="flex items-center gap-4">
      <button type="submit" className={ui.button} disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
      <button type="button" className={ui.ghost} onClick={onCancel} disabled={busy}>
        Cancel
      </button>
    </div>
  );
}

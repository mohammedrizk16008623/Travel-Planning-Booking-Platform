"use client";

import { useId, useState, type FormEvent } from "react";

import { api, uploadImage } from "../../client";
import { money } from "../../format";
import type { Activity } from "../../types";
import { ui } from "../../ui";
import { useAction } from "../../useAction";
import { ConfirmDialog } from "../ConfirmDialog";
import { Alert, Field, MoneyFields, Toggle, parseAmount } from "./fields";

const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** ITN-10 / ITN-12: a day's activities, with their times, costs and pictures */
export function Activities({
  itineraryId,
  dayId,
  activities,
  currencies,
  defaultCurrency,
}: {
  itineraryId: string;
  dayId: string;
  activities: Activity[];
  currencies: string[];
  defaultCurrency: string;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <section>
      <h4 className={ui.label}>Activities</h4>
      {activities.length === 0 && !adding && <p className="mt-1 text-sm text-navy/55">Nothing planned yet.</p>}
      <ul className="mt-2 flex flex-col gap-3">
        {activities.map((activity) => (
          <ActivityItem key={activity.id} activity={activity} currencies={currencies} defaultCurrency={defaultCurrency} />
        ))}
      </ul>
      <Toggle open={adding} label="Add an activity" onOpen={() => setAdding(true)}>
        <ActivityForm
          path={`/itineraries/${itineraryId}/days/${dayId}/activities`}
          method="POST"
          currencies={currencies}
          defaultCurrency={defaultCurrency}
          onDone={() => setAdding(false)}
        />
      </Toggle>
    </section>
  );
}

function ActivityItem({ activity, currencies, defaultCurrency }: { activity: Activity; currencies: string[]; defaultCurrency: string }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const remove = useAction();

  if (editing) {
    return (
      <li className="border-l-2 border-magenta pl-4">
        <ActivityForm
          path={`/activities/${activity.id}`}
          method="PATCH"
          activity={activity}
          currencies={currencies}
          defaultCurrency={defaultCurrency}
          onDone={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="border-[1.5px] border-navy/20 bg-cream-light/70 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-display font-bold text-navy">
          {activity.time && <span className="mr-2 font-mono text-sm text-magenta">{activity.time}</span>}
          {activity.name}
        </p>
        {activity.cost && <span className="text-sm font-semibold text-navy">{money(activity.cost.amount, activity.cost.currency)}</span>}
      </div>
      {activity.description && <p className="mt-1 whitespace-pre-line text-sm text-navy/75">{activity.description}</p>}
      <ActivityImages activity={activity} />
      <div className="mt-2 flex gap-4">
        <button type="button" className={ui.link} onClick={() => setEditing(true)}>
          Edit
        </button>
        <button type="button" className={ui.link} onClick={() => setConfirming(true)}>
          Delete
        </button>
      </div>
      <ConfirmDialog
        open={confirming}
        title="Delete this activity?"
        message={`"${activity.name}" and its pictures will be removed, and the budget totals updated.`}
        confirmLabel="Delete"
        busy={remove.busy}
        error={remove.error}
        onConfirm={async () => {
          const done = await remove.run(() => api(`/activities/${activity.id}`, { method: "DELETE" }));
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

/** Pictures of an activity: add (JPG or PNG, up to 5 MB, 5 at most) and remove */
function ActivityImages({ activity }: { activity: Activity }) {
  const id = useId();
  const { busy, error, setError, run } = useAction();
  // GEN-03: which picture is waiting for the user to confirm its removal
  const [removing, setRemoving] = useState<string | null>(null);
  const removal = useAction();

  async function add(file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type)) return setError("Pictures must be JPG or PNG.");
    if (file.size > MAX_IMAGE_BYTES) return setError("Pictures can be at most 5 MB.");
    await run(() => uploadImage(`/activities/${activity.id}/images`, file));
  }

  return (
    <div className="mt-2">
      {activity.images.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {activity.images.map((image) => (
            <li key={image.id} className="group relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- served by the API with the login cookie */}
              <img src={image.url} alt={`Picture of ${activity.name}`} className="h-20 w-28 border-[1.5px] border-navy object-cover" />
              <button
                type="button"
                className="absolute top-1 right-1 bg-navy px-1.5 text-xs font-bold text-cream-light opacity-80 hover:bg-magenta hover:opacity-100"
                aria-label="Remove this picture"
                disabled={busy}
                onClick={() => setRemoving(image.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this picture?"
        message={`The picture will be removed from "${activity.name}".`}
        confirmLabel="Remove"
        busy={removal.busy}
        error={removal.error}
        onConfirm={async () => {
          const imageId = removing;
          if (!imageId) return;
          const done = await removal.run(() => api(`/activities/${activity.id}/images/${imageId}`, { method: "DELETE" }));
          if (done.ok) setRemoving(null);
        }}
        onCancel={() => {
          setRemoving(null);
          removal.setError(null);
        }}
      />
      {activity.images.length < MAX_IMAGES && (
        <label htmlFor={id} className={`${ui.link} mt-2 inline-block cursor-pointer`}>
          {busy ? "Uploading…" : "+ Picture"}
          <input
            id={id}
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              void add(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      )}
      <Alert error={error} />
    </div>
  );
}

function ActivityForm({
  path,
  method,
  activity,
  currencies,
  defaultCurrency,
  onDone,
}: {
  path: string;
  method: "POST" | "PATCH";
  activity?: Activity;
  currencies: string[];
  defaultCurrency: string;
  onDone: () => void;
}) {
  const id = useId();
  const { busy, error, setError, run } = useAction();
  const [name, setName] = useState(activity?.name ?? "");
  const [description, setDescription] = useState(activity?.description ?? "");
  const [time, setTime] = useState(activity?.time ?? "");
  const [amount, setAmount] = useState(activity?.cost ? String(activity.cost.amount) : "");
  const [currency, setCurrency] = useState(activity?.cost?.currency ?? defaultCurrency);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError("Give the activity a name.");
    let cost: { amount: number; currency: string } | null = null;
    if (amount.trim()) {
      const value = parseAmount(amount);
      if (value === null) return setError("The cost must be a non-negative amount with at most 2 decimals.");
      cost = { amount: value, currency };
    }
    // On create, leave out what is empty; on edit, null clears it (ITN-10)
    const body =
      method === "POST"
        ? { name, ...(description.trim() && { description }), ...(time && { time }), ...(cost && { cost }) }
        : { name, description, time: time || null, cost };
    const done = await run(() => api(path, { method, body }));
    if (done.ok) onDone();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <div className="flex flex-wrap gap-3">
        <Field id={`${id}-name`} label="Activity" className="min-w-48 flex-1">
          <input id={`${id}-name`} className={ui.input} value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} placeholder="Giza pyramids" />
        </Field>
        <Field id={`${id}-time`} label="Time (optional)" className="w-36">
          <input id={`${id}-time`} type="time" className={ui.input} value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <Field id={`${id}-description`} label="Description (optional)">
        <textarea id={`${id}-description`} className={ui.input} rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <div className="max-w-sm">
        <p className={`${ui.muted} mb-1`}>Cost (optional): counted under Activities in the budget.</p>
        <MoneyFields id={id} amount={amount} currency={currency} currencies={currencies} onAmount={setAmount} onCurrency={setCurrency} required={false} />
      </div>
      <Alert error={error} />
      <div className="flex items-center gap-4">
        <button type="submit" className={ui.button} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className={ui.ghost} onClick={onDone} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

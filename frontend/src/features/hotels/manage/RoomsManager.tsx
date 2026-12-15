"use client";

import { useState } from "react";

import { ConfirmDialog } from "../components";
import { api } from "@/features/platform/client";
import { ui } from "../ui";

import { isoDay, money, shortDate } from "../format";
import { ROOM_TYPES, type ManagedRoom } from "../types";
import { Status } from "./Status";
import { useAction } from "./useAction";

type RoomNumbers = { beds: number; maxOccupancy: number; pricePerNight: number };

function readNumbers(data: FormData): RoomNumbers | string {
  const beds = Number(data.get("beds"));
  const maxOccupancy = Number(data.get("maxOccupancy"));
  const pricePerNight = Number(data.get("pricePerNight"));
  if (!Number.isInteger(beds) || beds < 1) return "Beds must be a whole number of at least 1.";
  if (!Number.isInteger(maxOccupancy) || maxOccupancy < 1) return "Maximum occupancy must be a whole number of at least 1.";
  if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) return "Price per night must be more than 0.";
  return { beds, maxOccupancy, pricePerNight };
}

function NumberInputs({ room }: { room?: ManagedRoom }) {
  return (
    <>
      <label className={ui.label}>Beds<input name="beds" type="number" min={1} step={1} required defaultValue={room?.beds ?? 1} className={ui.input} /></label>
      <label className={ui.label}>Max guests<input name="maxOccupancy" type="number" min={1} step={1} required defaultValue={room?.maxOccupancy ?? 2} className={ui.input} /></label>
      <label className={ui.label}>Price per night<input name="pricePerNight" type="number" min={0.01} step="0.01" required defaultValue={room?.pricePerNight} className={ui.input} /></label>
    </>
  );
}

/** HTL-03: add an individually bookable room. */
export function AddRoomForm({ hotelId, currency }: { hotelId: string; currency: string }) {
  const { busy, error, success, run, setError } = useAction();

  const roomError = error && /room number|roomNumber|already exists in this hotel/i.test(error) ? error : null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const roomNumber = String(data.get("roomNumber") ?? "").trim();
    const numbers = readNumbers(data);
    if (!roomNumber) return setError("Enter a room number or name.");
    if (typeof numbers === "string") return setError(numbers);
    const ok = await run(
      () => api(`/hotels/${hotelId}/rooms`, { method: "POST", body: { roomNumber, type: data.get("type"), ...numbers } }),
      `Room ${roomNumber} added. Open dates for it so guests can book it.`,
    );
    if (ok) form.reset();
  }

  return (
    <form onSubmit={submit} className={`${ui.card} flex flex-col gap-4`} aria-labelledby="add-room">
      <h2 id="add-room" className={ui.subtitle}>Add a room</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label className={ui.label} htmlFor="new-room-number">Room number or name</label>
          <input id="new-room-number" name="roomNumber" required maxLength={40} className={ui.input}
            aria-invalid={!!roomError} aria-describedby={roomError ? "new-room-number-error" : undefined}
            onChange={() => { if (roomError) setError(null); }} />
          {roomError && <p role="alert" id="new-room-number-error" className={ui.error}>{roomError}</p>}
        </div>
        <label className={ui.label}>
          Type
          <select name="type" required defaultValue="Double" className={ui.input}>
            {ROOM_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <NumberInputs />
      </div>
      <p className={ui.muted}>Prices are in {currency}. Room numbers must be unique within your hotel.</p>
      <Status error={roomError ? null : error} success={roomError ? null : success} />
      <div><button type="submit" disabled={busy} className={ui.primary}><span>{busy ? "Adding…" : "Add room"}</span></button></div>
    </form>
  );
}

type RangeAction = "open" | "replace" | "block";
const RANGE_ACTIONS: { value: RangeAction; label: string; help: string }[] = [
  { value: "open", label: "Open new dates", help: "Adds bookable dates. They can't overlap the room's other bookable dates." },
  { value: "replace", label: "Change bookable dates", help: "Replaces overlapping dates. Keep all nights covered for confirmed stays and active payment holds." },
  { value: "block", label: "Block dates", help: "Guests can't book these nights. Rejected if a confirmed or pending reservation overlaps them." },
];

function RangeForm({ hotelId, room }: { hotelId: string; room: ManagedRoom }) {
  const { busy, error, success, run, setError } = useAction();
  const [action, setAction] = useState<RangeAction>("open");
  const endId = `room-${room._id}-end`;
  const dateError = error && /end date|endDate|both dates/i.test(error) ? error : null;
  const clearDateError = () => { if (dateError) setError(null); };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const startDate = String(data.get("startDate") ?? "");
    const endDate = String(data.get("endDate") ?? "");
    const reason = String(data.get("reason") ?? "").trim();
    if (!startDate || !endDate) return setError("Choose both dates.");
    if (endDate <= startDate) return setError("The end date must be after the start date.");
    const base = `/hotels/${hotelId}/rooms/${room._id}/availability`;
    await run(
      () => action === "open"
        ? api(base, { method: "POST", body: { startDate, endDate } })
        : api(base, {
          method: "PATCH",
          body: { type: action === "block" ? "BLOCKED" : "BOOKABLE", startDate, endDate, ...(action === "block" && reason ? { reason } : {}) },
        }),
      action === "block" ? "Dates blocked." : "Bookable dates saved.",
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border-t-[1.5px] border-navy/20 pt-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr]">
        <label className={ui.label}>
          Action
          <select value={action} onChange={(e) => setAction(e.target.value as RangeAction)} className={ui.input}>
            {RANGE_ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </label>
        <label className={ui.label}>From<input type="date" name="startDate" required onChange={clearDateError} defaultValue={isoDay(1)} className={ui.input} /></label>
        <div>
          <label className={ui.label} htmlFor={endId}>To (last check-out)</label>
          <input id={endId} type="date" name="endDate" required defaultValue={isoDay(31)} className={ui.input}
            aria-invalid={!!dateError} aria-describedby={dateError ? `${endId}-error` : undefined} onChange={clearDateError} />
          {dateError && <p role="alert" id={`${endId}-error`} className={ui.error}>{dateError}</p>}
        </div>
      </div>
      {action === "block" && <label className={ui.label}>Reason <span className="normal-case tracking-normal text-navy/50">(optional)</span><input name="reason" maxLength={200} placeholder="Maintenance" className={ui.input} /></label>}
      <p className={ui.muted}>{RANGE_ACTIONS.find((a) => a.value === action)?.help}</p>
      <Status error={dateError ? null : error} success={dateError ? null : success} />
      <div><button type="submit" disabled={busy} className={action === "block" ? ui.danger : ui.button}>{busy ? "Saving…" : RANGE_ACTIONS.find((a) => a.value === action)?.label}</button></div>
    </form>
  );
}

function RoomCard({ hotelId, room, currency }: { hotelId: string; room: ManagedRoom; currency: string }) {
  const edit = useAction();
  const status = useAction();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "deactivate" | null>(null);
  const bookable = room.ranges.filter((r) => r.type === "BOOKABLE");
  const blocked = room.ranges.filter((r) => r.type === "BLOCKED");

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const numbers = readNumbers(new FormData(event.currentTarget));
    if (typeof numbers === "string") return edit.setError(numbers);
    const ok = await edit.run(() => api(`/hotels/${hotelId}/rooms/${room._id}`, { method: "PATCH", body: numbers }), "Room saved. Existing reservations keep their price.");
    if (ok) setEditing(false);
  }

  async function confirmed() {
    const ok = confirm === "delete"
      ? await status.run(() => api(`/hotels/${hotelId}/rooms/${room._id}`, { method: "DELETE" }), "Room deleted.")
      : await status.run(() => api(`/hotels/${hotelId}/rooms/${room._id}`, { method: "PATCH", body: { isActive: false } }), "Room deactivated.");
    if (ok) setConfirm(null);
  }

  const unblock = (rangeId: string) => status.run(() => api(`/hotels/${hotelId}/rooms/${room._id}/availability/${rangeId}`, { method: "DELETE" }), "Dates unblocked.");
  const activate = () => status.run(() => api(`/hotels/${hotelId}/rooms/${room._id}`, { method: "PATCH", body: { isActive: true } }), "Room is active again.");

  return (
    <article className={`${ui.card} flex flex-col gap-4 ${room.isActive ? "" : "border-dashed bg-cream"}`} aria-labelledby={`room-${room._id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={`room-${room._id}`} className={ui.subtitle}>
            Room {room.roomNumber} <span className="text-base font-semibold not-italic text-navy/60">· {room.type}</span>
          </h3>
          <p className={ui.muted}>{room.beds} {room.beds === 1 ? "bed" : "beds"} · up to {room.maxOccupancy} guests · {money(room.pricePerNight, currency)} per night</p>
          {!room.isActive && <p className={`${ui.badge} mt-2 border-navy bg-navy text-cream-light`}>Deactivated · hidden from search</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing((v) => !v)} className={ui.secondary} aria-expanded={editing}>{editing ? "Cancel edit" : "Edit"}</button>
          {room.isActive
            ? <button type="button" onClick={() => setConfirm("deactivate")} className={ui.secondary}>Deactivate</button>
            : <button type="button" onClick={activate} disabled={status.busy} className={ui.secondary}>Activate</button>}
          {!room.hasBeenReserved && <button type="button" onClick={() => setConfirm("delete")} className={ui.danger}>Delete</button>}
        </div>
      </div>
      {!confirm && <Status error={status.error} success={status.success} />}

      {editing && (
        <form onSubmit={save} className="flex flex-col gap-3 border-t-[1.5px] border-navy/20 pt-4">
          <div className="grid gap-3 sm:grid-cols-3"><NumberInputs room={room} /></div>
          <Status error={edit.error} success={null} />
          <div><button type="submit" disabled={edit.busy} className={ui.button}>{edit.busy ? "Saving…" : "Save room"}</button></div>
        </form>
      )}
      {!editing && edit.success && <Status error={null} success={edit.success} />}

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <h4 className={ui.label}>Bookable dates</h4>
          {bookable.length === 0
            ? <p className={`${ui.note} mt-1`}>None yet: guests can&apos;t book this room.</p>
            : <ul className="mt-1 space-y-1 text-sm">{bookable.map((r) => <li key={r._id}>{shortDate(r.startDate)} → {shortDate(r.endDate)}</li>)}</ul>}
        </div>
        <div>
          <h4 className={ui.label}>Blocked dates</h4>
          {blocked.length === 0
            ? <p className={ui.muted}>None.</p>
            : <ul className="mt-1 space-y-1 text-sm">{blocked.map((r) => (
              <li key={r._id} className="flex flex-wrap items-center gap-x-3">
                <span>{shortDate(r.startDate)} → {shortDate(r.endDate)}{r.reason ? ` · ${r.reason}` : ""}</span>
                <button type="button" onClick={() => unblock(r._id)} disabled={status.busy} className={ui.ghost} aria-label={`Unblock ${shortDate(r.startDate)} to ${shortDate(r.endDate)}`}>Unblock</button>
              </li>
            ))}</ul>}
        </div>
      </div>

      <details>
        <summary className={`${ui.ghost} cursor-pointer`}>Manage dates</summary>
        <div className="mt-3"><RangeForm hotelId={hotelId} room={room} /></div>
      </details>

      {confirm && <ConfirmDialog
        title={confirm === "delete" ? `Delete room ${room.roomNumber}?` : `Deactivate room ${room.roomNumber}?`}
        message={confirm === "delete"
          ? "The room and its dates are removed permanently. This is only possible for rooms that were never reserved."
          : "Guests will no longer find this room. This is rejected while it has a confirmed or pending reservation."}
        confirmLabel={confirm === "delete" ? "Delete room" : "Deactivate room"}
        busy={status.busy}
        error={confirm ? status.error : null}
        onConfirm={confirmed}
        onCancel={() => { setConfirm(null); status.setError(null); }}
      />}
    </article>
  );
}

export function RoomsList({ hotelId, rooms, currency }: { hotelId: string; rooms: ManagedRoom[]; currency: string }) {
  if (rooms.length === 0) {
    return <p className={`${ui.card} text-navy/70`}>Your hotel has no rooms yet. Add the first one above.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      {rooms.map((room) => <RoomCard key={room._id} hotelId={hotelId} room={room} currency={currency} />)}
    </div>
  );
}

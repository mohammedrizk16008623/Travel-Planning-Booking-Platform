"use client";

import { api } from "@/features/platform/client";
import { ui } from "../ui";

import type { PlaceCity } from "../format";
import type { HotelProfile } from "../types";
import { Status } from "./Status";
import { useAction } from "./useAction";

export interface HotelFields {
  name: string;
  address: string;
  cityId: string;
  countryCode: string;
  description: string;
  starClass: number;
  amenities: string[];
}

export function readHotelFields(form: HTMLFormElement, cities: PlaceCity[]): HotelFields | string {
  const data = new FormData(form);
  const text = (key: string) => String(data.get(key) ?? "").trim();
  const city = cities.find((c) => c.id === text("cityId"));
  const starClass = Number(text("starClass"));
  if (!text("name") || !text("address") || !text("description")) return "Name, address and description are required.";
  if (!city) return "Choose a city from the list.";
  if (!Number.isInteger(starClass) || starClass < 1 || starClass > 5) return "Star class must be from 1 to 5.";
  const amenities = [...new Set(text("amenities").split(",").map((a) => a.trim()).filter(Boolean))];
  return {
    name: text("name"),
    address: text("address"),
    cityId: city.id,
    countryCode: city.countryCode,
    description: text("description"),
    starClass,
    amenities,
  };
}

/** The shared hotel profile fields (HTL-01), used by the admin create form too. */
export function HotelFieldsInputs({ hotel, cities }: { hotel?: Partial<HotelProfile>; cities: PlaceCity[] }) {
  return (
    <>
      <label className={ui.label}>Hotel name<input name="name" required maxLength={120} defaultValue={hotel?.name} className={ui.input} /></label>
      <label className={ui.label}>Street address<input name="address" required maxLength={200} defaultValue={hotel?.address} className={ui.input} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={ui.label}>
          City
          <select name="cityId" required defaultValue={hotel?.cityId ?? ""} className={ui.input}>
            <option value="" disabled>Choose a city</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}, {c.country}</option>)}
          </select>
        </label>
        <label className={ui.label}>
          Star class
          <select name="starClass" required defaultValue={hotel?.starClass ?? 3} className={ui.input}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} {n === 1 ? "star" : "stars"}</option>)}
          </select>
        </label>
      </div>
      <label className={ui.label}>Description<textarea name="description" required rows={5} maxLength={4000} defaultValue={hotel?.description} className={ui.input} /></label>
      <label className={ui.label}>
        Amenities <span className="normal-case tracking-normal text-navy/50">(separate with commas)</span>
        <input name="amenities" defaultValue={hotel?.amenities?.join(", ")} placeholder="WiFi, Pool, Gym" className={ui.input} />
      </label>
    </>
  );
}

/** HTL-01: the assigned moderator edits their hotel's profile. */
export function HotelProfileForm({ hotel, cities }: { hotel: HotelProfile; cities: PlaceCity[] }) {
  const { busy, error, success, run, setError } = useAction();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readHotelFields(event.currentTarget, cities);
    if (typeof fields === "string") return setError(fields);
    await run(() => api(`/hotels/${hotel._id}`, { method: "PATCH", body: fields }), "Hotel profile saved.");
  }

  return (
    <form onSubmit={submit} className={`${ui.card} flex flex-col gap-4`} aria-labelledby="profile-title">
      <h2 id="profile-title" className={ui.subtitle}>Hotel profile</h2>
      <HotelFieldsInputs hotel={hotel} cities={cities} />
      <Status error={error} success={success} />
      <div><button type="submit" disabled={busy} className={ui.button}>{busy ? "Saving…" : "Save profile"}</button></div>
    </form>
  );
}

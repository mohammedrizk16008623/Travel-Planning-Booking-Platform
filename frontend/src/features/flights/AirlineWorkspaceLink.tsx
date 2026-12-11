"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { flightUi as ui } from "./ui";

export function AirlineWorkspaceLink() {
  const router = useRouter();
  const [id, setId] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (/^[a-f\d]{24}$/i.test(id.trim())) router.push(`/account/airline/${id.trim()}`);
  }
  return <form onSubmit={submit} className={ui.card}>
    <h2 className={ui.subtitle}>Open airline workspace</h2>
    <p className={ui.muted}>Enter the airline ID assigned to your moderator account.</p>
    <label className={ui.label}>Airline ID<input value={id} onChange={(event) => setId(event.target.value)} required pattern="[a-fA-F0-9]{24}" className={ui.input} /></label>
    <button className="btn-slant" type="submit"><span>Manage airline</span></button>
  </form>;
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ui } from "@/features/platform/ui";
import { contentPath, contentTypes, readable } from "./format";

export function ContentLookup() {
  const router = useRouter();
  const [error, setError] = useState("");
  return <form className={`${ui.card} max-w-xl space-y-4`} onSubmit={(event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const type = String(data.get("type"));
    const id = String(data.get("id")).trim();
    if (!/^[a-f\d]{24}$/i.test(id)) { setError("Enter a valid 24-character content ID."); return; }
    setError("");
    router.push(contentPath(type, id));
  }}>
    <div><label htmlFor="content-type" className={ui.label}>Content type</label><select id="content-type" name="type" className={ui.input}>{contentTypes.map((type) => <option key={type} value={type}>{readable(type)}</option>)}</select></div>
    <div><label htmlFor="content-id" className={ui.label}>Content ID</label><input id="content-id" name="id" required className={ui.input} spellCheck={false} aria-invalid={!!error} aria-describedby={error ? "content-error" : "content-hint"} /><p id="content-hint" className={ui.muted}>Find this in a report or the content page address.</p>{error && <p id="content-error" role="alert" className={ui.error}>{error}</p>}</div>
    <button className={ui.button} type="submit">Inspect content</button>
  </form>;
}

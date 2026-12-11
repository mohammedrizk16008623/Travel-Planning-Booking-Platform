"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { contentPath, contentTypes, isContentId, isContentType, readable } from "./format";
import { ui } from "./ui";

export function ContentLookup() {
  const router = useRouter();
  const [error, setError] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const type = String(data.get("type") ?? "");
    const id = String(data.get("id") ?? "").trim();

    if (!isContentType(type) || !isContentId(id)) {
      setError("Select a content type and enter a valid 24-character content ID.");
      return;
    }

    setError("");
    router.push(contentPath(type, id));
  }

  return (
    <form className={`${ui.card} max-w-xl space-y-4`} onSubmit={submit}>
      <div>
        <label htmlFor="content-type" className={ui.label}>Content type</label>
        <select id="content-type" name="type" className={ui.input}>
          {contentTypes.map((type) => <option key={type} value={type}>{readable(type)}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="content-id" className={ui.label}>Content ID</label>
        <input
          id="content-id"
          name="id"
          required
          maxLength={24}
          className={ui.input}
          spellCheck={false}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "content-error" : "content-hint"}
          onChange={() => setError("")}
        />
        <p id="content-hint" className={ui.muted}>Find the ID in a report or the content page address.</p>
        {error && <p id="content-error" role="alert" className={ui.error}>{error}</p>}
      </div>
      <button className={ui.button} type="submit">Inspect content</button>
    </form>
  );
}
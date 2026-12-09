"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { refreshBlogPages } from "../api/actions";
import { blogApi } from "../api/client";
import { errorMessage } from "../api/errors";
import type { PostDetail, PostImage, PostStatus } from "../types";
import { LIMITS } from "../types";
import { ui } from "../ui";
import {
  imageFileError,
  parseTags,
  validatePost,
  type PostFieldErrors,
  type PostFields,
} from "../validation";
import { ConfirmDialog } from "./ConfirmDialog";
import { ItineraryPicker } from "./ItineraryPicker";

/**
 * BLG-01 / BLG-04 / BLG-08 / BLG-10 / BLG-13: write a new post or edit one
 * of yours — title, text, tags, draft or published, images and an optional
 * itinerary.
 */
export function PostEditor({
  post,
  notice = [],
}: {
  post?: PostDetail;
  /** Problems from saving the new post (e.g. an image that failed), shown once. */
  notice?: string[];
}) {
  const router = useRouter();
  const formId = useId();
  const isEdit = !!post;
  const [savedId, setSavedId] = useState<string | null>(null);
  /** The post this "new post" form already created, if any. */
  const createdId = useRef<string | null>(null);

  const [fields, setFields] = useState<PostFields>({
    title: post?.title ?? "",
    body: post?.body ?? "",
    tags: post?.tags.join(", ") ?? "",
  });
  const [status, setStatus] = useState<PostStatus>(post?.status ?? "draft");
  const [touched, setTouched] = useState<Partial<Record<keyof PostFields, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>(notice);
  const [dirty, setDirty] = useState(false);

  // New posts: images and itinerary are chosen now and saved right after the post.
  const [pendingImages, setPendingImages] = useState<File[]>([]);
  const [itineraryId, setItineraryId] = useState<string | null>(post?.itinerary?.id ?? null);

  const errors: PostFieldErrors = validatePost(fields);
  const show = (field: keyof PostFields) =>
    (submitted || touched[field]) && errors[field];

  // Warn before leaving with unsaved changes (GEN-14).
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty && !busy;
  }, [dirty, busy]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  /** Any change after a save makes the form editable and savable again. */
  function markChanged() {
    setDirty(true);
    setSavedId(null);
  }

  function update(field: keyof PostFields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    markChanged();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length > 0) {
      const first = Object.keys(errors)[0];
      document.getElementById(`${formId}-${first}`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    setWarnings([]);
    const input = {
      title: fields.title.trim(),
      body: fields.body.trim(),
      tags: parseTags(fields.tags),
      status,
    };
    try {
      // After the first save, this form updates that post instead of
      // creating another one (e.g. when the user comes back with Back).
      const existingId = post?.id ?? createdId.current;
      const saved = existingId
        ? await blogApi.updatePost(existingId, input)
        : await blogApi.createPost(input);
      const isNew = !existingId;
      if (isNew) createdId.current = saved.id;

      const problems: string[] = [];
      // New-post form: upload the images chosen here (edit uploads right away).
      if (!isEdit) {
        for (const file of pendingImages) {
          try {
            await blogApi.uploadImage(saved.id, file);
          } catch (err) {
            problems.push(`${file.name}: ${errorMessage(err)}`);
          }
        }
        setPendingImages([]);
      }
      if ((post?.itinerary?.id ?? null) !== itineraryId) {
        try {
          await blogApi.attachItinerary(saved.id, itineraryId);
        } catch (err) {
          problems.push(`Itinerary: ${errorMessage(err)}`);
        }
      }

      await refreshBlogPages({ postId: saved.id, authorId: saved.author.id });
      setDirty(false);
      if (problems.length > 0) {
        // The post is saved; the edit page shows what failed so it can be fixed there.
        setWarnings(problems);
        setBusy(false);
        if (isNew) {
          const issues = encodeURIComponent(problems.join("\n").slice(0, 600));
          router.replace(`/blog/${saved.id}/edit?issues=${issues}`);
        }
        return;
      }
      // Saved: say so right away, even if opening the post takes a moment.
      setSavedId(saved.id);
      setBusy(false);
      router.push(`/blog/${saved.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const tagCount = parseTags(fields.tags).length;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      {savedId && (
        <p role="status" className={ui.alertSuccess}>
          Saved! Opening your post…{" "}
          <Link href={`/blog/${savedId}`} className="font-medium underline">
            Open it now
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className={ui.alertError}>
          {error}
        </p>
      )}
      {warnings.length > 0 && (
        <div role="alert" className={ui.alertError}>
          <p>Your post was saved, but some extras failed:</p>
          <ul className="list-disc pl-5">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <label htmlFor={`${formId}-title`} className={ui.label}>
          Title
        </label>
        <input
          id={`${formId}-title`}
          className={ui.input}
          value={fields.title}
          maxLength={LIMITS.title}
          onChange={(event) => update("title", event.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, title: true }))}
          aria-invalid={!!show("title")}
          aria-describedby={`${formId}-title-hint`}
        />
        <p
          id={`${formId}-title-hint`}
          className={show("title") ? ui.fieldError : ui.muted}
        >
          {show("title") || `${fields.title.trim().length}/${LIMITS.title}`}
        </p>
      </div>

      <div>
        <label htmlFor={`${formId}-body`} className={ui.label}>
          Text
        </label>
        <textarea
          id={`${formId}-body`}
          className={ui.textarea}
          rows={14}
          value={fields.body}
          maxLength={LIMITS.body}
          onChange={(event) => update("body", event.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, body: true }))}
          aria-invalid={!!show("body")}
          aria-describedby={`${formId}-body-hint`}
        />
        <p
          id={`${formId}-body-hint`}
          className={show("body") ? ui.fieldError : ui.muted}
        >
          {show("body") ||
            `${fields.body.trim().length.toLocaleString("en")}/${LIMITS.body.toLocaleString("en")}`}
        </p>
      </div>

      <div>
        <label htmlFor={`${formId}-tags`} className={ui.label}>
          Tags <span className={ui.muted}>(optional)</span>
        </label>
        <input
          id={`${formId}-tags`}
          className={ui.input}
          value={fields.tags}
          placeholder="e.g. cairo, food, budget"
          onChange={(event) => update("tags", event.target.value)}
          onBlur={() => setTouched((t) => ({ ...t, tags: true }))}
          aria-invalid={!!show("tags")}
          aria-describedby={`${formId}-tags-hint`}
        />
        <p
          id={`${formId}-tags-hint`}
          className={show("tags") ? ui.fieldError : ui.muted}
        >
          {show("tags") ||
            `Separate tags with commas. ${tagCount}/${LIMITS.tags} tags.`}
        </p>
      </div>

      <fieldset>
        <legend className={ui.label}>Visibility</legend>
        <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
          {(
            [
              ["draft", "Draft", "Only you can see it"],
              ["published", "Published", "Everyone can read it"],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name={`${formId}-status`}
                value={value}
                checked={status === value}
                onChange={() => {
                  setStatus(value);
                  markChanged();
                }}
                className="mt-1"
              />
              <span>
                <span className="font-medium">{label}</span>
                <span className={`block ${ui.muted}`}>{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {isEdit ? (
        <ImageManager postId={post.id} authorId={post.author.id} initial={post.images} />
      ) : (
        <PendingImages files={pendingImages} onChange={(files) => {
          setPendingImages(files);
          markChanged();
        }} />
      )}

      <ItineraryPicker
        value={itineraryId}
        onChange={(id) => {
          setItineraryId(id);
          markChanged();
        }}
      />

      <div className="flex flex-wrap gap-3">
        <button type="submit" className={ui.button} disabled={busy}>
          {savedId
            ? "Saved ✓"
            : busy
              ? "Saving…"
            : isEdit
              ? "Save changes"
              : status === "published"
                ? "Publish post"
                : "Save draft"}
        </button>
        <Link
          href={isEdit ? `/blog/${post.id}` : "/blog/mine"}
          className={ui.buttonSecondary}
          onClick={(event) => {
            if (dirty && !window.confirm("Leave without saving your changes?")) {
              event.preventDefault();
            }
          }}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

/** Images chosen for a post that is not saved yet. */
function PendingImages({
  files,
  onChange,
}: {
  files: File[];
  onChange: (files: File[]) => void;
}) {
  const inputId = useId();
  const [error, setError] = useState<string | null>(null);

  function add(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    const problems: string[] = [];
    for (const file of Array.from(list)) {
      const problem = imageFileError(file);
      if (problem) problems.push(problem);
      else if (next.length >= LIMITS.images)
        problems.push(`A post can have at most ${LIMITS.images} images.`);
      else next.push(file);
    }
    setError(problems[0] ?? null);
    onChange(next);
  }

  return (
    <ImagesField
      inputId={inputId}
      count={files.length}
      error={error}
      onPick={add}
    >
      {files.map((file, index) => (
        <li key={`${file.name}-${index}`} className="flex items-center justify-between gap-2 text-sm">
          <span className="truncate">{file.name}</span>
          <button
            type="button"
            className={ui.buttonLink}
            onClick={() => onChange(files.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </li>
      ))}
    </ImagesField>
  );
}

/** BLG-10 / GEN-08: images of a saved post, uploaded and removed right away. */
function ImageManager({
  postId,
  authorId,
  initial,
}: {
  postId: string;
  authorId: string | null;
  initial: PostImage[];
}) {
  const inputId = useId();
  const [images, setImages] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<PostImage | null>(null);

  async function upload(list: FileList | null) {
    if (!list) return;
    setBusy(true);
    setError(null);
    for (const file of Array.from(list)) {
      const problem = imageFileError(file);
      if (problem) {
        setError(problem);
        continue;
      }
      try {
        const result = await blogApi.uploadImage(postId, file);
        setImages(result.images);
      } catch (err) {
        setError(`${file.name}: ${errorMessage(err)}`);
      }
    }
    void refreshBlogPages({ postId, authorId });
    setBusy(false);
  }

  async function remove() {
    if (!toDelete) return;
    setBusy(true);
    setError(null);
    try {
      const result = await blogApi.deleteImage(postId, toDelete.id);
      setImages(result.images);
      setToDelete(null);
      void refreshBlogPages({ postId, authorId });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <ImagesField
      inputId={inputId}
      count={images.length}
      error={toDelete ? null : error}
      busy={busy}
      onPick={upload}
    >
      {images.map((image, index) => (
        <li key={image.id} className="flex items-center gap-3 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.url} alt={`Image ${index + 1}`} className="h-14 w-20 border-[1.5px] border-navy object-cover" />
          <button
            type="button"
            className={ui.buttonLink}
            onClick={() => setToDelete(image)}
            disabled={busy}
          >
            Remove
          </button>
        </li>
      ))}
    </ImagesField>
      <ConfirmDialog
        open={!!toDelete}
        title="Remove this image?"
        message="The image will be deleted from your post. This cannot be undone."
        confirmLabel="Remove image"
        busy={busy}
        error={toDelete ? error : null}
        onConfirm={remove}
        onCancel={() => {
          setToDelete(null);
          setError(null);
        }}
      />
    </>
  );
}

function ImagesField({
  inputId,
  count,
  error,
  busy = false,
  onPick,
  children,
}: {
  inputId: string;
  count: number;
  error: string | null;
  busy?: boolean;
  onPick: (files: FileList | null) => void;
  children: React.ReactNode;
}) {
  const full = count >= LIMITS.images;
  return (
    <div>
      <label htmlFor={inputId} className={ui.label}>
        Images <span className={ui.muted}>(optional)</span>
      </label>
      <input
        id={inputId}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        disabled={busy || full}
        onChange={(event) => {
          onPick(event.target.files);
          event.target.value = "";
        }}
        aria-describedby={`${inputId}-hint`}
        className="block text-sm text-navy file:mr-3 file:border-[1.5px] file:border-navy file:bg-cream-light file:px-3 file:py-2 file:font-display file:text-xs file:font-bold file:uppercase file:italic file:tracking-wide file:text-navy hover:file:bg-cream"
      />
      <p id={`${inputId}-hint`} className={error ? ui.fieldError : ui.muted} role={error ? "alert" : undefined}>
        {error ??
          (busy
            ? "Uploading…"
            : `JPG or PNG, up to 5 MB each. ${count}/${LIMITS.images} images.`)}
      </p>
      {count > 0 && <ul className="mt-2 flex flex-col gap-2">{children}</ul>}
    </div>
  );
}

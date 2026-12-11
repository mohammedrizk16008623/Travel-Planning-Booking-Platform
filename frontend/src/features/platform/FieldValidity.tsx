"use client";

import { useEffect } from "react";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const CLASS = "field-validity-error mt-1 block text-xs font-semibold normal-case tracking-normal text-magenta-deep";

function isControl(target: EventTarget | null): target is Control {
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement;
}

/** The message under a control, made by this component (never React's own) */
function messageOf(control: Control): HTMLElement | null {
  const id = control.dataset.validityMessage;
  return id ? document.getElementById(id) : null;
}

/** The control's own words for what is wrong, in the site's tone */
function wording(control: Control): string {
  const v = control.validity;
  if (v.valueMissing) return control instanceof HTMLSelectElement ? "Choose one." : control.type === "checkbox" ? "Tick this box to go on." : "Fill this in.";
  if (v.rangeUnderflow && "min" in control) return `Use ${control.min} or more.`;
  if (v.rangeOverflow && "max" in control) return `Use ${control.max} or less.`;
  if (v.tooShort && "minLength" in control) return `Use at least ${control.minLength} characters.`;
  return control.validationMessage;
}

let ids = 0;

function show(control: Control) {
  let message = messageOf(control);
  if (!message) {
    message = document.createElement("span");
    message.id = `field-validity-${++ids}`;
    message.className = CLASS;
    control.dataset.validityMessage = message.id;
    control.insertAdjacentElement("afterend", message);
    const described = control.getAttribute("aria-describedby");
    control.setAttribute("aria-describedby", described ? `${described} ${message.id}` : message.id);
  }
  message.textContent = wording(control);
  control.setAttribute("aria-invalid", "true");
}

function clear(control: Control) {
  const message = messageOf(control);
  if (!message) return;
  const described = (control.getAttribute("aria-describedby") ?? "").split(" ").filter((id) => id && id !== message.id);
  if (described.length) control.setAttribute("aria-describedby", described.join(" "));
  else control.removeAttribute("aria-describedby");
  control.removeAttribute("aria-invalid");
  delete control.dataset.validityMessage;
  message.remove();
}

/**
 * GEN-02 for every form at once: a form's own checks (required, min, max,
 * pattern, type, length) show their message under the field that failed,
 * tied to it with aria-invalid and aria-describedby, instead of the
 * browser's passing bubble. The first wrong field gets the focus. The
 * message goes as soon as the field is right. Forms with `noValidate` keep
 * their own field errors. The backend still checks everything (its messages
 * show where each form shows errors).
 */
export function FieldValidity() {
  useEffect(() => {
    // The forms whose first wrong field has been focused this round
    const focused = new WeakSet<HTMLFormElement>();

    const onInvalid = (event: Event) => {
      const control = event.target;
      if (!isControl(control)) return;
      event.preventDefault();
      show(control);
      const form = control.form;
      if (form && !focused.has(form)) {
        focused.add(form);
        control.focus();
        // one submit fires all its invalid events in one task
        setTimeout(() => focused.delete(form), 0);
      }
    };
    const onChange = (event: Event) => {
      const control = event.target;
      if (!isControl(control) || !messageOf(control)) return;
      if (control.validity.valid) clear(control);
      else show(control);
    };
    const onReset = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      for (const element of Array.from(form.elements)) if (isControl(element)) clear(element);
    };

    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("input", onChange, true);
    document.addEventListener("change", onChange, true);
    document.addEventListener("reset", onReset, true);
    return () => {
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("input", onChange, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("reset", onReset, true);
    };
  }, []);
  return null;
}

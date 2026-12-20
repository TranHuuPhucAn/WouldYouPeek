"use client";
import { Toast } from "@/components/Toast";
import { useEffect, useId, useRef, useState } from "react";
import { ConfirmationDialog } from "@/components/ConfirmationDialog";
import type {
  CreatorProfile,
  SaveCreatorProfileRequest,
} from "@/contracts/creator-profile";
import {
  getCreatorProfile,
  saveCreatorProfile,
} from "@/lib/client/creator-profile-api";
import {
  normalizeCreatorDisplayName,
  validateCreatorDisplayName,
} from "@/lib/playlists/content";
import { ApiClientError } from "@/lib/client/api-response";
import { invalidateAccountView } from "@/components/auth/AuthStateSync";
import styles from "./Account.module.css";
export function CreatorProfileForm({
  initial,
  viewerId,
  onProfileChange,
}: {
  initial: CreatorProfile;
  viewerId: string;
  onProfileChange?: (profile: CreatorProfile) => void;
}) {
  const form = useId();
  const field = useRef<HTMLInputElement>(null);
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null),
    [profile, setProfile] = useState(initial),
    [name, setName] = useState(initial.displayName ?? ""),
    [pending, setPending] = useState(false),
    [error, setError] = useState<string | null>(null),
    [notice, setNotice] = useState<string | null>(null),
    [conflict, setConflict] = useState(false),
    [invalid, setInvalid] = useState(false),
    [unresolved, setUnresolved] = useState(false);
  const request = useRef<AbortController | null>(null),
    command = useRef<SaveCreatorProfileRequest | null>(null),
    valid = useRef(true),
    owner = useRef(viewerId),
    currentName = useRef(name);
  currentName.current = name;
  const normalized = normalizeCreatorDisplayName(name);
  const issue = validateCreatorDisplayName(name)[0];
  const canSave = unresolved || (!issue && normalized !== profile.displayName);
  function dismiss() {
    if (request.current) return;
    setOpener(null);
    if (!command.current) {
      setName(profile.displayName ?? "");
      setConflict(false);
      setError(null);
    }
  }
  useEffect(() => {
    valid.current = true;
    const invalidate = () => {
      valid.current = false;
      request.current?.abort();
      command.current = null;
      setName("");
      setProfile({ displayName: null, revision: 0 });
      setInvalid(true);
    };
    window.addEventListener("wyp:identity-invalidated", invalidate);
    if (owner.current !== viewerId) invalidate();
    return () => {
      valid.current = false;
      request.current?.abort();
      window.removeEventListener("wyp:identity-invalidated", invalidate);
    };
  }, [viewerId]);
  function auth(error: unknown) {
    if (error instanceof ApiClientError && [401, 403].includes(error.status)) {
      invalidateAccountView();
      return true;
    }
    return false;
  }
  async function saveName() {
    if (request.current || !valid.current || conflict) return;
    if (!canSave) return;
    const input = command.current ?? {
      requestId: crypto.randomUUID(),
      expectedRevision: profile.revision,
      displayName: normalized,
    };
    command.current = input;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const result = await saveCreatorProfile(input, controller.signal);
      if (!valid.current || controller.signal.aborted) return;
      if (result.profile.revision < profile.revision)
        throw new Error("Stale profile response");
      setProfile(result.profile);
      onProfileChange?.(result.profile);
      command.current = null;
      setUnresolved(false);
      if (result.profile.displayName !== input.displayName) {
        field.current?.focus();
        setConflict(true);
        setError(
          "Your public name has since changed. Load the current name before saving again.",
        );
      } else {
        if (
          normalizeCreatorDisplayName(currentName.current) === input.displayName
        ) {
          setName(result.profile.displayName ?? "");
          setOpener(null);
        }
        setNotice(
          "Public name saved. Existing publications keep their original credit.",
        );
      }
    } catch (error) {
      if (controller.signal.aborted || !valid.current || auth(error)) return;
      field.current?.focus();
      const rejected =
        error instanceof ApiClientError &&
        error.status >= 400 &&
        error.status < 500;
      if (rejected) command.current = null;
      setUnresolved(!rejected);
      const changed = error instanceof ApiClientError && error.status === 409;
      setConflict(changed);
      setError(
        changed
          ? "Your public name changed elsewhere. Load the saved name to compare it with your entry before saving again."
          : rejected
            ? error.message
            : `We couldn’t confirm the change to “${input.displayName}”. Retry the same save.`,
      );
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }
  async function reloadProfile() {
    if (request.current || command.current || !valid.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const latest = await getCreatorProfile(controller.signal);
      if (!valid.current || controller.signal.aborted) return;
      setProfile(latest);
      onProfileChange?.(latest);
      field.current?.focus();
      setConflict(false);
      setError(null);
    } catch (error) {
      if (!controller.signal.aborted && valid.current && !auth(error))
        setError("Your public name couldn’t load. Try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }
  const edit = useRef<HTMLButtonElement>(null);
  if (invalid) return <p role="status">Your sign-in changed. Refreshing…</p>;
  return (
    <section
      id="playlist-credit"
      tabIndex={-1}
      className={`product ${styles.credit}`}
    >
      <div className={styles.row}>
        <div>
          <h3>Public creator name</h3>
          <p>
            {profile.displayName ?? "Set a name before reviewing a playlist."}
          </p>
        </div>
        <button
          type="button"
          className="secondary-action"
          aria-haspopup="dialog"
          ref={edit}
          onClick={(event) => {
            setOpener(event.currentTarget);
            setNotice(null);
          }}
        >
          {profile.displayName ? "Edit public name" : "Set public name"}
        </button>
      </div>
      {opener && (
        <ConfirmationDialog
          title="Public creator name"
          returnFocus={opener}
          onDismiss={dismiss}
          description={
            <>
              <p>
                Players see this name on playlists you publish from this
                account. Your email stays private.
              </p>
              <p>
                Changing your name requires a fresh playlist review before you
                publish. Published playlists keep their original credit until
                you publish an update.
              </p>
            </>
          }
          body={
            <form
              id={form}
              onSubmit={(event) => {
                event.preventDefault();
                void saveName();
              }}
            >
              <p role="status">
                {conflict ? "Last known name" : "Current public name"} ·{" "}
                {profile.displayName ?? "Not set"}
              </p>
              <label>
                Public display name
                <input
                  ref={field}
                  value={name}
                  aria-invalid={!!issue}
                  aria-describedby={`${form}-guidance`}
                  autoComplete="nickname"
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <p
                id={`${form}-guidance`}
                aria-live="polite"
                className={issue && name ? styles.error : undefined}
              >
                {issue && name
                  ? issue.message
                  : "2–50 characters. Extra spaces are removed."}
              </p>
              {notice && (
                <p className={styles.success} role="status">
                  {notice} Your later edits are still here.
                </p>
              )}
              {error && (
                <p role="alert" className={styles.error}>
                  {error}
                </p>
              )}
              {conflict && (
                <button
                  type="button"
                  className="secondary-action"
                  disabled={pending}
                  aria-busy={pending}
                  onClick={() => void reloadProfile()}
                >
                  {pending ? "Loading…" : "Load current public name"}
                </button>
              )}
            </form>
          }
        >
          <button
            type="button"
            className="secondary-action"
            disabled={pending}
            onClick={dismiss}
          >
            {unresolved ? "Close" : "Cancel"}
          </button>
          <button
            form={form}
            className="primary-action"
            aria-busy={pending && !conflict}
            disabled={pending || conflict || !canSave}
          >
            {pending && !conflict
              ? "Saving…"
              : unresolved
                ? "Retry the same name save"
                : "Save public name"}
          </button>
        </ConfirmationDialog>
      )}
      {!opener && notice && (
        <Toast message={notice} returnFocus={() => edit.current?.focus()} />
      )}
      {!opener && unresolved && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

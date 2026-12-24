import { useCallback, useEffect, useRef, useState } from "react";
import {
  createProfile,
  getAvatarCatalog,
  getAssignableLibraries,
  getEditableProfileList,
  profileErrorMessage,
  updateProfile,
  type EditableProfile,
  type HouseholdManager
} from "../api/silo";
import { LoadingState } from "../components/LoadingState";
import { ProfileForm, type LibrariesState } from "../components/ProfileForm";
import { BUNDLED_CATEGORIES, type AvatarCategory } from "../core/profileAvatars";
import {
  CHOOSE_A_LIBRARY_MESSAGE,
  EMPTY_ACCESS,
  createAccessFields,
  hasProfileNamed,
  needsLibrary,
  updateAccessFields,
  withRequests,
  withChild,
  withLibrary,
  type AccessLimits
} from "../core/profileAccess";
import type { Session } from "../types";
import { PlainError } from "../api/errors";
import { LoadError } from "../components/LoadError";

/** `profileId` absent = Create (TvCreateProfileViewModel), present = Edit (TvEditProfileViewModel). */
export function ProfileEditorScreen({ session, manager, profileId, onDone, onCancel }: {
  session: Session;
  manager: HouseholdManager;
  profileId?: string;
  onDone: (savedChild: boolean) => void;
  onCancel: () => void;
}) {
  const editing = profileId !== undefined;
  const [loading, setLoading] = useState(editing);
  const [name, setName] = useState("");
  const [selectedAvatar, setSelectedAvatar] = useState<string | null>(null);
  const [selectedAvatarUrl, setSelectedAvatarUrl] = useState<string>();
  const [avatarCategories, setAvatarCategories] = useState<AvatarCategory[]>([]);
  const [browsedCategory, setBrowsedCategory] = useState<string | null>(null);
  /** The avatar the profile had: a save sends the avatar only when it changed, so an upload is left alone. */
  const [loadedAvatar, setLoadedAvatar] = useState<string | null>(null);
  const [access, setAccess] = useState<AccessLimits>(EMPTY_ACCESS);
  /** The server has the per-profile requests switch (#172, `requests_allowed_supported`). */
  const [requestsSupported, setRequestsSupported] = useState(false);
  const [libraries, setLibraries] = useState<LibrariesState>({ kind: "loading" });
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pin, setPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Why the profile to edit isn't here. */
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  // Loaded state an edit compares against (Android loadedHasPin / loadedAccess).
  const existing = useRef<EditableProfile[]>([]);
  const loadedHasPin = useRef(false);
  const loadedAccess = useRef<AccessLimits>(EMPTY_ACCESS);

  const loadLibraries = useCallback(() => {
    setLibraries(current => current.kind === "failed" ? { ...current, retrying: true } : { kind: "loading" });
    getAssignableLibraries(session)
      .then(result => setLibraries({ kind: "loaded", libraries: result }))
      .catch(() => setLibraries({ kind: "failed", message: "", retrying: false }));
  }, [session]);

  useEffect(() => {
    let alive = true;
    loadLibraries();
    getEditableProfileList(session)
      .then(({ profiles, requestsAllowedSupported, farmAvatarsSupported }) => {
        if (!alive) return;
        // A server without farm avatars offers none (Android hides the picker too).
        if (farmAvatarsSupported) {
          getAvatarCatalog(session)
            .then(categories => { if (alive) setAvatarCategories(categories.length ? categories : BUNDLED_CATEGORIES); })
            .catch(() => { if (alive) setAvatarCategories(BUNDLED_CATEGORIES); });
        }
        setRequestsSupported(requestsAllowedSupported);
        existing.current = profiles;
        if (!editing) return;
        const profile = profiles.find(candidate => candidate.id === profileId);
        if (!profile) {
          setLoadError(new PlainError("Profile not found"));
          return;
        }
        const loaded: AccessLimits = {
          ...EMPTY_ACCESS,
          isChild: profile.isChild,
          maxContentRating: profile.maxContentRating,
          libraryRestrictionsEnabled: profile.libraryRestrictionsEnabled,
          allowedLibraryIds: profile.allowedLibraryIds,
          requestsAllowed: profile.requestsAllowed
        };
        loadedHasPin.current = profile.hasPin;
        loadedAccess.current = loaded;
        setName(profile.name);
        setSelectedAvatar(profile.avatarEmoji || null);
        setLoadedAvatar(profile.avatarEmoji || null);
        setSelectedAvatarUrl(profile.avatarUrl);
        setAccess(loaded);
        setPinEnabled(profile.hasPin);
        setLoadError(null);
      })
      // Create: the list is only a best-effort duplicate pre-check; the server still enforces it.
      .catch(cause => { if (alive && editing) setLoadError(cause); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [editing, loadLibraries, profileId, session, attempt]);

  async function submit() {
    if (submitting) return;
    if (!name.trim()) return setError("Profile name is required");
    if (hasProfileNamed(existing.current, name, profileId)) return setError("A profile with this name already exists");
    // Create needs 4 digits once a PIN is on; edit allows blank to keep the stored PIN.
    const pinInvalid = editing ? pin.length > 0 && pin.length !== 4 : pin.length !== 4;
    if (pinEnabled && pinInvalid) return setError("PIN must be 4 digits");
    const assignable = libraries.kind === "loaded" ? libraries.libraries.map(library => library.id) : null;
    if (needsLibrary(access, editing ? loadedAccess.current : null, assignable)) return setError(CHOOSE_A_LIBRARY_MESSAGE);

    setSubmitting(true);
    setError(null);
    try {
      if (editing && profileId) {
        // A new PIN sets it; turning off a stored PIN clears it (PATCH null); otherwise omit.
        const patch: Record<string, unknown> = { name, ...updateAccessFields(access, loadedAccess.current, assignable, requestsSupported) };
        if (selectedAvatar !== loadedAvatar) patch.avatar = selectedAvatar;
        if (pinEnabled && pin) patch.pin = pin;
        else if (!pinEnabled && loadedHasPin.current) patch.pin = null;
        await updateProfile(session, manager, profileId, patch);
      } else {
        await createProfile(session, manager, { name, avatar: selectedAvatar, pin: pinEnabled ? pin : null, ...createAccessFields(access, requestsSupported) });
      }
      onDone(access.isChild);
    } catch (cause) {
      setError(profileErrorMessage(cause, editing ? "Couldn't update the profile." : "Couldn't create the profile."));
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <main className="content-screen profile-selection-screen">
        <LoadError title="Couldn't load this profile" cause={loadError} busy={loading} onRetry={() => { setLoading(true); setAttempt(value => value + 1); }} />
      </main>
    );
  }
  if (loading) return <LoadingState label="Loading profile" />;

  return (
    <ProfileForm
      state={{
        title: editing ? "Edit Profile" : "New Profile",
        subtitle: editing ? "Pick a look and update this profile." : "Pick a look for this profile.",
        name,
        serverUrl: session.serverUrl,
        selectedAvatar,
        selectedAvatarUrl,
        avatarCategories,
        browsedCategory,
        initialAvatar: loadedAvatar,
        access,
        requestsSupported,
        libraries,
        pinEnabled,
        pin,
        pinHelper: editing ? "New 4-Digit PIN (leave blank to keep)" : "4-Digit PIN",
        submitLabel: editing ? "Save Changes" : "Create Profile",
        isSubmitting: submitting,
        error
      }}
      callbacks={{
        onNameChanged: value => { setName(value); setError(null); },
        onAvatarCategoryOpened: setBrowsedCategory,
        onAvatarSelected: ref => { setSelectedAvatar(ref); setSelectedAvatarUrl(undefined); },
        onChildToggled: child => { setAccess(current => withChild(current, child)); setError(null); },
        onContentRatingSelected: rating => setAccess(current => ({ ...current, maxContentRating: rating, ratingTouched: true })),
        onLibraryRestrictionsToggled: restricted => {
          setAccess(current => ({ ...current, libraryRestrictionsEnabled: restricted, librariesTouched: true }));
          setError(null);
        },
        onLibraryToggled: (id, allowed) => { setAccess(current => withLibrary(current, id, allowed)); setError(null); },
        onRequestsToggled: allowed => setAccess(current => withRequests(current, allowed)),
        onRetryLibraries: loadLibraries,
        onPinToggled: enabled => { setPinEnabled(enabled); if (!enabled) setPin(""); },
        onPinChanged: value => { setPin(value.replace(/\D/g, "").slice(0, 4)); setError(null); },
        onSubmit: () => void submit(),
        onCancel
      }}
    />
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { getActiveUserIdFromStorage } from '@/contexts/UserContext';
import { db, isFirestoreQuotaError } from '@/lib/firebase';
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';

const WORKSPACE_SYNC_DEBOUNCE_MS = 2000;
const firestoreDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingWorkspaceFlushes = new Map<string, () => void>();
let flushListenersAttached = false;

function ensureFlushListeners() {
  if (flushListenersAttached || typeof window === 'undefined') return;
  flushListenersAttached = true;

  const flushAll = () => {
    const flushes = Array.from(pendingWorkspaceFlushes.values());
    flushes.forEach((fn) => fn());
  };

  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushAll();
    }
  });
}

export function resolveScopedStorageKey(rawKey: string, userId?: string | null): string {
  if (rawKey.startsWith('evolutigas_auth_') || rawKey.startsWith('evolutigas_global_')) {
    return rawKey;
  }
  const resolvedUid = userId !== undefined ? userId : getActiveUserIdFromStorage();
  const activeId = resolvedUid || 'anon';
  return `u_${activeId}_${rawKey}`;
}

function resolveMetaTimestampKey(rawKey: string, userId: string): string {
  return `u_${userId}__meta_ts__${rawKey}`;
}

export function getLocalKeyTimestamp(rawKey: string, userId: string): number {
  try {
    const raw = window.localStorage.getItem(resolveMetaTimestampKey(rawKey, userId));
    return raw ? Number(raw) || 0 : 0;
  } catch {
    return 0;
  }
}

function setLocalKeyTimestamp(rawKey: string, userId: string, ts: number): void {
  try {
    window.localStorage.setItem(resolveMetaTimestampKey(rawKey, userId), String(ts));
  } catch {
    // ignore
  }
}

export function readScopedLocalStorage<T>(rawKey: string, fallbackValue: T): T {
  if (typeof window === 'undefined') return fallbackValue;
  try {
    const scoped = resolveScopedStorageKey(rawKey);
    const raw = window.localStorage.getItem(scoped);
    if (raw !== null) {
      return JSON.parse(raw) as T;
    }
    const legacyRaw = window.localStorage.getItem(rawKey);
    return legacyRaw !== null ? (JSON.parse(legacyRaw) as T) : fallbackValue;
  } catch {
    return fallbackValue;
  }
}

export function writeScopedLocalStorage<T>(
  rawKey: string,
  value: T,
  syncFirestore = true,
  senderId?: string
): void {
  if (typeof window === 'undefined') return;
  try {
    const currentUid = getActiveUserIdFromStorage();
    const targetKey = resolveScopedStorageKey(rawKey, currentUid);
    const serialized = JSON.stringify(value);
    const prevRaw = window.localStorage.getItem(targetKey);

    window.localStorage.setItem(targetKey, serialized);

    const nowMs = Date.now();
    if (currentUid && prevRaw !== serialized) {
      setLocalKeyTimestamp(rawKey, currentUid, nowMs);
    }

    window.dispatchEvent(
      new CustomEvent('evolutigas-storage-sync', {
        detail: { rawKey, targetKey, senderId },
      })
    );

    if (syncFirestore && currentUid && prevRaw !== serialized && !rawKey.startsWith('evolutigas_auth_')) {
      ensureFlushListeners();
      const timerId = `${currentUid}::${rawKey}`;
      const existing = firestoreDebounceTimers.get(timerId);
      if (existing) clearTimeout(existing);

      const flushNow = () => {
        const activeTimer = firestoreDebounceTimers.get(timerId);
        if (activeTimer) clearTimeout(activeTimer);
        firestoreDebounceTimers.delete(timerId);
        pendingWorkspaceFlushes.delete(timerId);
        const ts = getLocalKeyTimestamp(rawKey, currentUid) || Date.now();
        setDoc(
          doc(db, 'formTemplates', `user_workspace__${currentUid}`),
          {
            ownerId: currentUid,
            updatedAt: new Date(ts).toISOString(),
            keys: {
              [rawKey]: serialized,
            },
            keyTimestamps: {
              [rawKey]: ts,
            },
          },
          { merge: true }
        ).catch((err) => {
          console.warn('Firestore workspace sync error:', err);
        });
      };

      pendingWorkspaceFlushes.set(timerId, flushNow);
      const timer = setTimeout(flushNow, WORKSPACE_SYNC_DEBOUNCE_MS);
      firestoreDebounceTimers.set(timerId, timer);
    }
  } catch (err) {
    console.warn(`useLocalStorage: failed to write key "${rawKey}"`, err);
  }
}

/**
 * Bidirectional sync between local browser storage and Firestore workspace document.
 * - Pulls any newer or missing keys from Firestore into localStorage.
 * - Pushes any local keys that are missing or newer in localStorage up to Firestore.
 */
export async function syncAllLocalWorkspaceWithCloud(userId: string): Promise<{ quotaError: boolean }> {
  if (typeof window === 'undefined' || !userId) return { quotaError: false };
  try {
    const docRef = doc(db, 'formTemplates', `user_workspace__${userId}`);
    const snap = await getDoc(docRef);
    const cloudData = snap.exists() ? snap.data() : null;
    const cloudKeys: Record<string, string> =
      cloudData && cloudData.keys && typeof cloudData.keys === 'object' ? cloudData.keys : {};
    const cloudTimestamps: Record<string, number> =
      cloudData && cloudData.keyTimestamps && typeof cloudData.keyTimestamps === 'object'
        ? cloudData.keyTimestamps
        : {};

    let updatedLocal = false;

    // 1. Pull from cloud to localStorage when cloud has keys missing locally or newer than local
    Object.entries(cloudKeys).forEach(([rawKey, cloudVal]) => {
      if (typeof cloudVal !== 'string') return;
      const scopedKey = `u_${userId}_${rawKey}`;
      const localVal = window.localStorage.getItem(scopedKey);
      const localTs = getLocalKeyTimestamp(rawKey, userId);
      const cloudTs = Number(cloudTimestamps[rawKey]) || 1;

      if (localVal === null || (cloudTs >= localTs && localVal !== cloudVal)) {
        window.localStorage.setItem(scopedKey, cloudVal);
        setLocalKeyTimestamp(rawKey, userId, cloudTs);
        updatedLocal = true;
        window.dispatchEvent(
          new CustomEvent('evolutigas-storage-sync', {
            detail: { rawKey, targetKey: scopedKey },
          })
        );
      }
    });

    if (updatedLocal) {
      window.dispatchEvent(new Event('evolutigas-user-changed'));
    }

    // 2. Push any local keys for this user that are missing in cloud or newer locally
    const prefix = `u_${userId}_`;
    const keysToPush: Record<string, string> = {};
    const tsToPush: Record<string, number> = {};

    for (let i = 0; i < window.localStorage.length; i++) {
      const fullKey = window.localStorage.key(i);
      if (!fullKey || !fullKey.startsWith(prefix)) continue;
      if (fullKey.startsWith(`u_${userId}__meta_ts__`)) continue;

      const rawKey = fullKey.slice(prefix.length);
      if (
        !rawKey ||
        rawKey.startsWith('ai_quota_') ||
        rawKey.startsWith('evolutigas_custom_form_templates_')
      ) {
        continue;
      }

      const localVal = window.localStorage.getItem(fullKey);
      if (localVal === null) continue;

      const localTs = getLocalKeyTimestamp(rawKey, userId);
      const cloudVal = cloudKeys[rawKey];
      const cloudTs = Number(cloudTimestamps[rawKey]) || 0;

      if (cloudVal === undefined || (localTs > cloudTs && localVal !== cloudVal)) {
        const effectiveTs = localTs || Date.now();
        setLocalKeyTimestamp(rawKey, userId, effectiveTs);
        keysToPush[rawKey] = localVal;
        tsToPush[rawKey] = effectiveTs;
      }
    }

    if (Object.keys(keysToPush).length > 0) {
      await setDoc(
        docRef,
        {
          ownerId: userId,
          updatedAt: new Date().toISOString(),
          keys: keysToPush,
          keyTimestamps: tsToPush,
        },
        { merge: true }
      );
    }
    return { quotaError: false };
  } catch (err) {
    console.warn('Failed to sync workspace with cloud:', err);
    return { quotaError: isFirestoreQuotaError(err) };
  }
}

/**
 * Real-time subscription to the user's cloud workspace document so changes made in
 * Chrome immediately appear in Safari, mobile, or the preview window.
 */
export function subscribeWorkspaceFromCloud(userId: string, onQuotaError?: () => void): () => void {
  if (typeof window === 'undefined' || !userId) return () => {};
  const docRef = doc(db, 'formTemplates', `user_workspace__${userId}`);

  return onSnapshot(
    docRef,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      if (!data || !data.keys || typeof data.keys !== 'object') return;

      const cloudKeys = data.keys as Record<string, string>;
      const cloudTimestamps = (data.keyTimestamps || {}) as Record<string, number>;

      Object.entries(cloudKeys).forEach(([rawKey, cloudVal]) => {
        if (typeof cloudVal !== 'string') return;
        const scopedKey = `u_${userId}_${rawKey}`;
        const localVal = window.localStorage.getItem(scopedKey);
        const localTs = getLocalKeyTimestamp(rawKey, userId);
        const cloudTs = Number(cloudTimestamps[rawKey]) || 1;

        if (localVal !== cloudVal && (localVal === null || cloudTs >= localTs)) {
          window.localStorage.setItem(scopedKey, cloudVal);
          setLocalKeyTimestamp(rawKey, userId, cloudTs);
          window.dispatchEvent(
            new CustomEvent('evolutigas-storage-sync', {
              detail: { rawKey, targetKey: scopedKey },
            })
          );
        }
      });
    },
    (err) => {
      if (onQuotaError && isFirestoreQuotaError(err)) {
        onQuotaError();
      }
    }
  );
}

/**
 * Drop-in replacement for reading/writing JSON in localStorage,
 * automatically isolated 100% per logged-in classmate and synced to Firestore with debounce.
 */
export function useLocalStorage<T>(key: string, initialValue: T) {
  const [activeUserId, setActiveUserId] = useState<string | null>(() => getActiveUserIdFromStorage());
  const scopedKey = resolveScopedStorageKey(key, activeUserId);
  const instanceId = useRef<string>(`ls_${Math.random().toString(36).slice(2, 9)}`).current;

  const readValue = useCallback((): T => {
    return readScopedLocalStorage<T>(key, initialValue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, activeUserId]);

  const [value, setValue] = useState<T>(readValue);
  const latestValueRef = useRef<T>(value);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  // Re-read when the key or the logged-in classmate changes
  useEffect(() => {
    const nextVal = readValue();
    latestValueRef.current = nextVal;
    setValue(nextVal);
  }, [scopedKey, readValue]);

  useEffect(() => {
    const handleUserChange = () => {
      const nextUid = getActiveUserIdFromStorage();
      setActiveUserId(nextUid);
      const nextVal = readScopedLocalStorage<T>(key, initialValue);
      latestValueRef.current = nextVal;
      setValue(nextVal);
    };

    const handleSameTabSync = (e: Event) => {
      const custom = e as CustomEvent<{ rawKey?: string; senderId?: string }>;
      if (custom.detail?.rawKey === key && custom.detail?.senderId !== instanceId) {
        const nextVal = readScopedLocalStorage<T>(key, initialValue);
        latestValueRef.current = nextVal;
        setValue(nextVal);
      }
    };

    window.addEventListener('evolutigas-user-changed', handleUserChange);
    window.addEventListener('evolutigas-storage-sync', handleSameTabSync);
    return () => {
      window.removeEventListener('evolutigas-user-changed', handleUserChange);
      window.removeEventListener('evolutigas-storage-sync', handleSameTabSync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, instanceId]);

  const setStoredValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const resolved = next instanceof Function ? next(latestValueRef.current) : next;
      latestValueRef.current = resolved;
      setValue(resolved);
      writeScopedLocalStorage(key, resolved, true, instanceId);
    },
    [key, instanceId]
  );

  return [value, setStoredValue] as const;
}


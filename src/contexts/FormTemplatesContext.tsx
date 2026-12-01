import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { FormTemplate, SavedFormPreset } from '@/types/formTemplate';
import { db, stripUndefined, isFirestoreQuotaError } from '@/lib/firebase';
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc, query, where } from 'firebase/firestore';
import { getActiveUserIdFromStorage } from '@/contexts/UserContext';
import { writeScopedLocalStorage } from '@/hooks/useLocalStorage';
import {
  ATESTADO_HCUFG_TEMPLATE_ID,
  loadOfficialAtestadoTemplate,
} from '@/lib/atestadoTemplate';

const COLLECTION_NAME = 'formTemplates';
const LOCAL_TEMPLATES_KEY = 'evolutigas_custom_form_templates_v2';
const LOCAL_COMMUNITY_KEY = 'evolutigas_community_form_templates_v1';
const LOCAL_PRESETS_KEY = 'evolutigas_saved_form_presets_v2';
const DISMISSED_OFFICIAL_KEY = 'evolutigas_dismissed_official_templates_v1';
const LEGACY_MIGRATED_KEY = 'evolutigas_auth_legacy_migrated_v1';
const PDF_CHUNK_SIZE = 650_000;
export const OFFICIAL_AUTHOR_ID = 'pdrtorres';

export function isOfficialTemplateOwner(ownerId?: string): boolean {
  if (!ownerId) return true;
  const clean = ownerId.trim().toLowerCase();
  return clean === OFFICIAL_AUTHOR_ID || clean.includes('pdrtorres');
}

function normalizeTplName(name?: string): string {
  return (name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function getTemplatesFingerprint(list: FormTemplate[]): string {
  return list
    .map(
      (t) =>
        `${t.id}:${t.name || ''}:${t.fields?.length || 0}:${t.pdfBase64?.length || 0}:${t.isCommunity ? 1 : 0}`
    )
    .join('|');
}

function getScopedTemplatesKey(userId: string | null): string {
  return `u_${userId || 'anon'}_${LOCAL_TEMPLATES_KEY}`;
}

function getScopedPresetsKey(userId: string | null): string {
  return `u_${userId || 'anon'}_${LOCAL_PRESETS_KEY}`;
}

function getScopedDismissedKey(userId: string | null): string {
  return `u_${userId || 'anon'}_${DISMISSED_OFFICIAL_KEY}`;
}

function loadDismissedOfficialIds(userId: string | null): Set<string> {
  try {
    const raw = localStorage.getItem(getScopedDismissedKey(userId));
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveDismissedOfficialIds(userId: string | null, ids: Set<string>) {
  try {
    localStorage.setItem(getScopedDismissedKey(userId), JSON.stringify(Array.from(ids)));
  } catch {
    // ignore
  }
}

function loadLocalTemplates(userId: string | null): FormTemplate[] {
  try {
    const raw = localStorage.getItem(getScopedTemplatesKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalTemplates(userId: string | null, list: FormTemplate[]) {
  try {
    localStorage.setItem(getScopedTemplatesKey(userId), JSON.stringify(list));
  } catch {
    // ignore quota error
  }
}

function loadLocalCommunityTemplates(): FormTemplate[] {
  try {
    const raw = localStorage.getItem(LOCAL_COMMUNITY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalCommunityTemplates(list: FormTemplate[]) {
  try {
    localStorage.setItem(LOCAL_COMMUNITY_KEY, JSON.stringify(list));
  } catch {
    // ignore quota error
  }
}

function loadLocalPresets(userId: string | null): SavedFormPreset[] {
  try {
    const raw = localStorage.getItem(getScopedPresetsKey(userId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalPresets(userId: string | null, list: SavedFormPreset[]) {
  try {
    writeScopedLocalStorage(LOCAL_PRESETS_KEY, list, Boolean(userId));
  } catch {
    // ignore
  }
}

function splitIntoChunks(str: string, chunkSize: number): string[] {
  if (!str) return [''];
  const chunks: string[] = [];
  for (let i = 0; i < str.length; i += chunkSize) {
    chunks.push(str.slice(i, i + chunkSize));
  }
  return chunks;
}

async function persistTemplateToFirestore(template: FormTemplate): Promise<void> {
  const clean = stripUndefined(template);
  const usesSharedPdf = Boolean(clean.sharedPdfSourceId);
  const fullBase64 = usesSharedPdf ? '' : clean.pdfBase64 || '';
  const chunks = splitIntoChunks(fullBase64, PDF_CHUNK_SIZE);

  const mainPayload = {
    ...clean,
    pdfBase64: chunks[0] || '',
    pdfChunkCount: chunks.length,
  };

  await setDoc(doc(db, COLLECTION_NAME, clean.id), mainPayload);

  if (chunks.length > 1) {
    const chunkWrites: Promise<void>[] = [];
    for (let idx = 1; idx < chunks.length; idx++) {
      chunkWrites.push(
        setDoc(doc(db, COLLECTION_NAME, `pdf_chunk__${clean.id}__${idx}`), {
          ownerId: clean.ownerId || 'anon',
          templateId: clean.id,
          chunkIndex: idx,
          data: chunks[idx],
        })
      );
    }
    await Promise.all(chunkWrites);
  }
}

function assembleTemplatePdf(
  item: FormTemplate,
  chunkMap: Map<string, Record<number, string>>,
  fallbackBase64 = ''
): FormTemplate {
  let fullBase64 = item.pdfBase64 || '';
  const chunkCount = item.pdfChunkCount || 1;
  if (chunkCount > 1 && !item.sharedPdfSourceId) {
    const extraChunks = chunkMap.get(item.id) || {};
    const parts = [fullBase64];
    let allChunksReady = true;
    for (let idx = 1; idx < chunkCount; idx++) {
      if (typeof extraChunks[idx] === 'string') {
        parts.push(extraChunks[idx]);
      } else {
        allChunksReady = false;
        break;
      }
    }
    if (allChunksReady) {
      fullBase64 = parts.join('');
    } else if (fallbackBase64) {
      fullBase64 = fallbackBase64;
    }
  }
  return {
    ...item,
    pdfBase64: fullBase64,
  };
}

async function fetchMissingTemplateChunks(
  items: FormTemplate[],
  chunkMap: Map<string, Record<number, string>>,
  localLists: FormTemplate[][] = []
): Promise<void> {
  const chunkRequests: Array<Promise<void>> = [];

  for (const item of items) {
    const chunkCount = item.pdfChunkCount || 1;
    if (chunkCount <= 1 || item.sharedPdfSourceId) continue;

    // Only treat local copy as already hydrated if it holds > 1 chunk's worth of PDF bytes
    const existingLocal = localLists
      .flat()
      .find((t) => t.id === item.id && (t.pdfBase64?.length || 0) > PDF_CHUNK_SIZE);
    if (existingLocal && !chunkMap.has(item.id)) {
      continue;
    }

    const existingChunks = chunkMap.get(item.id) || {};
    for (let idx = 1; idx < chunkCount; idx++) {
      if (typeof existingChunks[idx] === 'string') continue;
      chunkRequests.push(
        getDoc(doc(db, COLLECTION_NAME, `pdf_chunk__${item.id}__${idx}`))
          .then((snap) => {
            if (!snap.exists()) return;
            const cData = snap.data() as { data?: string } | undefined;
            if (typeof cData?.data === 'string') {
              const bucket = chunkMap.get(item.id) || {};
              bucket[idx] = cData.data;
              chunkMap.set(item.id, bucket);
            }
          })
          .catch(() => {})
      );
    }
  }

  if (chunkRequests.length > 0) {
    await Promise.all(chunkRequests);
  }
}

async function removeTemplateFromFirestore(templateId: string, chunkCount = 5): Promise<void> {
  const deletions: Promise<void>[] = [deleteDoc(doc(db, COLLECTION_NAME, templateId))];
  for (let idx = 1; idx < chunkCount; idx++) {
    deletions.push(deleteDoc(doc(db, COLLECTION_NAME, `pdf_chunk__${templateId}__${idx}`)));
  }
  await Promise.allSettled(deletions);
}

export interface FormTemplatesContextValue {
  templates: FormTemplate[];
  communityTemplates: FormTemplate[];
  saveTemplate: (template: FormTemplate) => Promise<void>;
  deleteTemplate: (id: string) => Promise<void>;
  clearAllTemplates: () => Promise<void>;
  renameTemplate: (id: string, newName: string) => Promise<void>;
  getTemplate: (id: string) => FormTemplate | undefined;
  publishToCommunity: (template: FormTemplate, authorName?: string) => Promise<void>;
  addCommunityTemplateToMyForms: (communityTemplate: FormTemplate) => Promise<FormTemplate>;
  removeFromCommunity: (communityTemplate: FormTemplate) => Promise<void>;
  isTemplateInMyForms: (communityTemplate: FormTemplate) => boolean;
  presets: SavedFormPreset[];
  savePreset: (preset: SavedFormPreset) => void;
  deletePreset: (id: string) => void;
  getPresetsForForm: (formId: string) => SavedFormPreset[];
  refreshTemplates: (force?: boolean) => Promise<void>;
  firestoreQuotaError: boolean;
}

const FormTemplatesContext = createContext<FormTemplatesContextValue | null>(null);

export function FormTemplatesProvider({ children }: { children: React.ReactNode }) {
  const [activeUserId, setActiveUserId] = useState<string | null>(() => getActiveUserIdFromStorage());
  const [templates, setTemplates] = useState<FormTemplate[]>(() => loadLocalTemplates(activeUserId));
  const [communityTemplates, setCommunityTemplates] = useState<FormTemplate[]>(() =>
    loadLocalCommunityTemplates()
  );
  const [presets, setPresets] = useState<SavedFormPreset[]>(() => loadLocalPresets(activeUserId));
  const [firestoreQuotaError, setFirestoreQuotaError] = useState(false);

  const deletedIdsRef = useRef<Set<string>>(new Set());
  const uploadedRescueIdsRef = useRef<Set<string>>(new Set());
  const promotedOfficialIdsRef = useRef<Set<string>>(new Set());
  const lastSavedTplFpRef = useRef<string>(getTemplatesFingerprint(templates));
  const lastSavedCommFpRef = useRef<string>(getTemplatesFingerprint(communityTemplates));
  const lastCloudFetchTsRef = useRef<number>(0);
  const lastFetchedUidRef = useRef<string | null>(null);

  useEffect(() => {
    const handleUserChanged = () => {
      const uid = getActiveUserIdFromStorage();
      setActiveUserId(uid);
      const localTpls = loadLocalTemplates(uid);
      lastSavedTplFpRef.current = getTemplatesFingerprint(localTpls);
      setTemplates(localTpls);
      setPresets(loadLocalPresets(uid));
    };

    const handleStorageSync = (e: Event) => {
      const custom = e as CustomEvent<{ rawKey?: string }>;
      if (custom.detail?.rawKey === LOCAL_PRESETS_KEY) {
        const uid = getActiveUserIdFromStorage();
        setPresets(loadLocalPresets(uid));
      }
    };

    window.addEventListener('evolutigas-user-changed', handleUserChanged);
    window.addEventListener('evolutigas-storage-sync', handleStorageSync);
    return () => {
      window.removeEventListener('evolutigas-user-changed', handleUserChanged);
      window.removeEventListener('evolutigas-storage-sync', handleStorageSync);
    };
  }, []);

  const ensureBuiltInOfficialTemplates = useCallback(
    async (
      uid: string,
      baseTemplates: FormTemplate[],
      baseCommunity: FormTemplate[],
      allowCloudPersist: boolean
    ) => {
      const builtInAtestado = await loadOfficialAtestadoTemplate().catch(() => null);
      if (!builtInAtestado) return;

      const dismissed = loadDismissedOfficialIds(uid);
      const isPdr = isOfficialTemplateOwner(uid);
      const isDeletedThisSession = deletedIdsRef.current.has(ATESTADO_HCUFG_TEMPLATE_ID);

      let nextTemplates = [...baseTemplates];
      const hasTplInMine = nextTemplates.some(
        (t) =>
          t.id === builtInAtestado.id ||
          t.sourceTemplateId === builtInAtestado.id ||
          t.sharedPdfSourceId === builtInAtestado.id ||
          normalizeTplName(t.name) === normalizeTplName(builtInAtestado.name)
      );

      if (!hasTplInMine && !isDeletedThisSession && (isPdr || !dismissed.has(builtInAtestado.id))) {
        nextTemplates = [builtInAtestado, ...nextTemplates];
      }

      let nextCommunity = [...baseCommunity];
      const hasInComm = nextCommunity.some(
        (c) =>
          c.id === builtInAtestado.id ||
          c.sourceTemplateId === builtInAtestado.id ||
          normalizeTplName(c.name) === normalizeTplName(builtInAtestado.name)
      );
      if (!hasInComm && !isDeletedThisSession) {
        nextCommunity = [builtInAtestado, ...nextCommunity];
      }

      const nextTplFp = getTemplatesFingerprint(nextTemplates);
      if (nextTplFp !== lastSavedTplFpRef.current) {
        lastSavedTplFpRef.current = nextTplFp;
        setTemplates(nextTemplates);
        saveLocalTemplates(uid, nextTemplates);
      }

      const nextCommFp = getTemplatesFingerprint(nextCommunity);
      if (nextCommFp !== lastSavedCommFpRef.current) {
        lastSavedCommFpRef.current = nextCommFp;
        setCommunityTemplates(nextCommunity);
        saveLocalCommunityTemplates(nextCommunity);
      }

      if (
        allowCloudPersist &&
        isPdr &&
        !isDeletedThisSession &&
        !uploadedRescueIdsRef.current.has(ATESTADO_HCUFG_TEMPLATE_ID)
      ) {
        uploadedRescueIdsRef.current.add(ATESTADO_HCUFG_TEMPLATE_ID);
        persistTemplateToFirestore(builtInAtestado).catch(() => {});
      }
    },
    []
  );

  const loadTemplatesFromCloud = useCallback(
    async (uid: string, force = false) => {
      if (!uid) {
        setTemplates([]);
        setPresets([]);
        return;
      }

      const now = Date.now();
      if (!force && lastFetchedUidRef.current === uid && now - lastCloudFetchTsRef.current < 30_000) {
        return;
      }
      if (force && lastFetchedUidRef.current === uid && now - lastCloudFetchTsRef.current < 10_000) {
        return;
      }

      const syncTsKey = `evolutigas_tpl_cloud_sync_ts__${uid}`;
      let lastSavedSyncTs = 0;
      try {
        lastSavedSyncTs = Number(localStorage.getItem(syncTsKey) || '0');
      } catch {}
      const localFallbackList = loadLocalTemplates(uid);
      if (!force && localFallbackList.length > 0 && now - lastSavedSyncTs < 4 * 60 * 60 * 1000) {
        lastFetchedUidRef.current = uid;
        lastCloudFetchTsRef.current = now;
        await ensureBuiltInOfficialTemplates(uid, localFallbackList, loadLocalCommunityTemplates(), false);
        return;
      }

    lastFetchedUidRef.current = uid;
    lastCloudFetchTsRef.current = now;

    setPresets(loadLocalPresets(uid));
    const legacyOwnerId = localStorage.getItem(LEGACY_MIGRATED_KEY);

    try {
      // Scoped queries read ONLY community templates, official templates, and this user's own docs/chunks
      // (avoiding reading private templates and heavy pdf_chunk__* docs of all other classmates).
      const [commSnap, offSnap, ownSnap] = await Promise.all([
        getDocs(query(collection(db, COLLECTION_NAME), where('isCommunity', '==', true))),
        getDocs(query(collection(db, COLLECTION_NAME), where('isOfficial', '==', true))),
        getDocs(query(collection(db, COLLECTION_NAME), where('ownerId', '==', uid))),
      ]);

      setFirestoreQuotaError(false);

      const chunkMap = new Map<string, Record<number, string>>();
      const docMap = new Map<string, FormTemplate>();

      const ingestSnap = (snap: Awaited<ReturnType<typeof getDocs>>) => {
        snap.forEach((docSnap) => {
          if (
            docSnap.id.startsWith('user_profile__') ||
            docSnap.id.startsWith('user_workspace__') ||
            docSnap.id.startsWith('system_') ||
            docSnap.id.startsWith('z_telemetry__')
          ) {
            return;
          }

          if (docSnap.id.startsWith('pdf_chunk__')) {
            const cData = docSnap.data() as {
              templateId?: string;
              chunkIndex?: number;
              data?: string;
            };
            if (cData?.templateId && typeof cData.chunkIndex === 'number' && typeof cData.data === 'string') {
              const existing = chunkMap.get(cData.templateId) || {};
              existing[cData.chunkIndex] = cData.data;
              chunkMap.set(cData.templateId, existing);
            }
            return;
          }

          const data = docSnap.data() as FormTemplate;
          if (!data || !data.id || !data.fields) return;
          if (!docMap.has(data.id)) {
            docMap.set(data.id, data);
          }
        });
      };

      ingestSnap(commSnap);
      ingestSnap(offSnap);
      ingestSnap(ownSnap);

      const allRawDocs = Array.from(docMap.values());
      const localCommList = loadLocalCommunityTemplates();

      // Hydrate multi-chunk PDFs ONLY for active official or this user's personal templates (skip unused community PDFs until added)
      const activeChunkTargets = allRawDocs.filter(
        (tpl) =>
          !tpl.id.startsWith('comm_') &&
          (Boolean(tpl.isOfficial) || isOfficialTemplateOwner(tpl.ownerId) || tpl.ownerId === uid)
      );
      await fetchMissingTemplateChunks(activeChunkTargets, chunkMap, [localFallbackList, localCommList]);

      const allCloudTemplates: FormTemplate[] = allRawDocs.map((item) => {
        const fallback =
          localFallbackList.find((t) => t.id === item.id)?.pdfBase64 ||
          localCommList.find((t) => t.id === item.id)?.pdfBase64 ||
          '';
        return assembleTemplatePdf(item, chunkMap, fallback);
      });

      const officialTemplates: FormTemplate[] = [];
      const officialById = new Map<string, FormTemplate>();

      for (const tpl of allCloudTemplates) {
        if (tpl.id.startsWith('comm_')) continue;
        const isFromPdr = isOfficialTemplateOwner(tpl.ownerId);
        if (tpl.isOfficial || isFromPdr) {
          const enrichedOfficial: FormTemplate = {
            ...tpl,
            ownerId: tpl.ownerId || OFFICIAL_AUTHOR_ID,
            ownerName: tpl.ownerName || OFFICIAL_AUTHOR_ID,
            isOfficial: true,
            isCommunity: true,
          };
          officialTemplates.push(enrichedOfficial);
          officialById.set(enrichedOfficial.id, enrichedOfficial);

          if (
            isOfficialTemplateOwner(uid) &&
            (!tpl.isOfficial || !tpl.isCommunity || !tpl.ownerId) &&
            !promotedOfficialIdsRef.current.has(tpl.id)
          ) {
            promotedOfficialIdsRef.current.add(tpl.id);
            persistTemplateToFirestore(enrichedOfficial).catch(() => {});
          }
        }
      }

      const loadedTemplates: FormTemplate[] = [];
      const cloudIds = new Set<string>();
      const dismissedOfficial = loadDismissedOfficialIds(uid);

      for (const tpl of allCloudTemplates) {
        if (tpl.id.startsWith('comm_')) continue;
        if (deletedIdsRef.current.has(tpl.id)) continue;

        const belongsToCurrentUser =
          tpl.ownerId === uid || (!tpl.ownerId && (legacyOwnerId === uid || isOfficialTemplateOwner(uid)));

        if (belongsToCurrentUser) {
          let hydratedPdfBase64 = tpl.pdfBase64;
          if (!hydratedPdfBase64 && tpl.sharedPdfSourceId) {
            hydratedPdfBase64 =
              officialById.get(tpl.sharedPdfSourceId)?.pdfBase64 ||
              localFallbackList.find((t) => t.id === tpl.id)?.pdfBase64 ||
              '';
          }
          const enriched: FormTemplate = isOfficialTemplateOwner(uid)
            ? {
                ...tpl,
                pdfBase64: hydratedPdfBase64,
                ownerId: OFFICIAL_AUTHOR_ID,
                ownerName: tpl.ownerName || OFFICIAL_AUTHOR_ID,
                isOfficial: true,
                isCommunity: true,
              }
            : { ...tpl, pdfBase64: hydratedPdfBase64 };
          loadedTemplates.push(enriched);
          cloudIds.add(enriched.id);
        }
      }

      for (const localTpl of localFallbackList) {
        if (
          localTpl &&
          localTpl.id &&
          localTpl.pdfBase64 &&
          !cloudIds.has(localTpl.id) &&
          !deletedIdsRef.current.has(localTpl.id)
        ) {
          if (localTpl.ownerId && localTpl.ownerId !== uid && !isOfficialTemplateOwner(uid)) {
            continue;
          }
          const tagged: FormTemplate = isOfficialTemplateOwner(uid)
            ? {
                ...localTpl,
                ownerId: OFFICIAL_AUTHOR_ID,
                ownerName: localTpl.ownerName || OFFICIAL_AUTHOR_ID,
                isOfficial: true,
                isCommunity: true,
              }
            : { ...localTpl, ownerId: uid };
          loadedTemplates.push(tagged);
          cloudIds.add(tagged.id);

          if (isOfficialTemplateOwner(uid)) {
            officialById.set(tagged.id, tagged);
            if (!officialTemplates.some((o) => o.id === tagged.id)) {
              officialTemplates.push(tagged);
            }
          }

          if (!uploadedRescueIdsRef.current.has(tagged.id)) {
            uploadedRescueIdsRef.current.add(tagged.id);
            persistTemplateToFirestore(tagged).catch((err) => {
              console.warn('Could not rescue local template to Firestore:', err);
            });
          }
        }
      }

      if (!isOfficialTemplateOwner(uid)) {
        for (const officialTpl of officialTemplates) {
          if (deletedIdsRef.current.has(officialTpl.id)) continue;
          if (dismissedOfficial.has(officialTpl.id)) continue;

          const alreadyHasCopy = loadedTemplates.some(
            (ut) =>
              ut.id === officialTpl.id ||
              ut.sourceTemplateId === officialTpl.id ||
              ut.sharedPdfSourceId === officialTpl.id ||
              normalizeTplName(ut.name) === normalizeTplName(officialTpl.name)
          );
          if (!alreadyHasCopy) {
            loadedTemplates.push(officialTpl);
            cloudIds.add(officialTpl.id);
          }
        }
      }

      const commMap = new Map<string, FormTemplate>();
      for (const offTpl of officialTemplates) {
        if (deletedIdsRef.current.has(offTpl.id)) continue;
        commMap.set(offTpl.id, offTpl);
      }

      for (const tpl of allCloudTemplates) {
        if (deletedIdsRef.current.has(tpl.id)) continue;
        if (tpl.id.startsWith('comm_') || tpl.isCommunity) {
          const key = tpl.sourceTemplateId || tpl.id;
          if (!commMap.has(key)) {
            commMap.set(key, {
              ...tpl,
              isCommunity: true,
              ownerName: tpl.ownerName || tpl.ownerId || 'colega',
            });
          }
        }
      }

      const commList = Array.from(commMap.values()).sort((a, b) => {
        if (Boolean(a.isOfficial) !== Boolean(b.isOfficial)) {
          return a.isOfficial ? -1 : 1;
        }
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });

      loadedTemplates.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

      const hasCloudBuiltInAtestado = allCloudTemplates.some((t) => t.id === ATESTADO_HCUFG_TEMPLATE_ID);
      await ensureBuiltInOfficialTemplates(uid, loadedTemplates, commList, !hasCloudBuiltInAtestado);

      try {
        localStorage.setItem(syncTsKey, String(Date.now()));
      } catch {}
    } catch (error) {
      console.warn('Firestore fetch fallback to localStorage:', error);
      lastFetchedUidRef.current = null;
      if (isFirestoreQuotaError(error)) setFirestoreQuotaError(true);
      const localList = loadLocalTemplates(uid);
      const commLocal = loadLocalCommunityTemplates();
      setTemplates(localList);
      setCommunityTemplates(commLocal);
      await ensureBuiltInOfficialTemplates(uid, localList, commLocal, false);
    }
  }, [ensureBuiltInOfficialTemplates]);

  useEffect(() => {
    const uid = activeUserId;
    if (!uid) {
      lastFetchedUidRef.current = null;
      setTemplates([]);
      setPresets([]);
      return;
    }
    void loadTemplatesFromCloud(uid);
  }, [activeUserId, loadTemplatesFromCloud]);

  const refreshTemplates = useCallback(
    async (force = false) => {
      const uid = getActiveUserIdFromStorage();
      if (!uid) return;
      await loadTemplatesFromCloud(uid, force);
    },
    [loadTemplatesFromCloud]
  );

  const saveTemplate = useCallback(async (template: FormTemplate) => {
    const uid = getActiveUserIdFromStorage() || 'anon';
    const isPdr = isOfficialTemplateOwner(uid);
    const isEditingForeignOfficial =
      !isPdr &&
      ((template.ownerId && template.ownerId !== uid) ||
        (template.isOfficial && template.ownerId !== uid));

    const targetId = isEditingForeignOfficial ? `${template.id}__${uid}` : template.id;
    deletedIdsRef.current.delete(targetId);

    const sharedSourceId =
      isEditingForeignOfficial && template.isOfficial
        ? template.sharedPdfSourceId || template.sourceTemplateId || template.id
        : template.sharedPdfSourceId;

    const taggedTemplate: FormTemplate = stripUndefined({
      ...template,
      id: targetId,
      ownerId: isPdr ? OFFICIAL_AUTHOR_ID : uid,
      ownerName: isPdr ? OFFICIAL_AUTHOR_ID : template.ownerName || uid,
      isOfficial: isPdr ? true : false,
      isCommunity: isPdr ? true : Boolean(template.isCommunity),
      sourceTemplateId: isEditingForeignOfficial
        ? template.sourceTemplateId || template.id
        : template.sourceTemplateId,
      ...(sharedSourceId ? { sharedPdfSourceId: sharedSourceId } : {}),
    });

    setTemplates((prev) => {
      const filtered = isEditingForeignOfficial
        ? prev.filter((t) => t.id !== template.id && t.id !== taggedTemplate.id)
        : prev;
      const exists = filtered.some((t) => t.id === taggedTemplate.id);
      const next = exists
        ? filtered.map((t) => (t.id === taggedTemplate.id ? taggedTemplate : t))
        : [taggedTemplate, ...filtered];
      lastSavedTplFpRef.current = getTemplatesFingerprint(next);
      saveLocalTemplates(uid, next);
      return next;
    });

    try {
      await persistTemplateToFirestore(taggedTemplate);
    } catch (e) {
      console.error('Error saving template to Firestore', e);
    }
  }, []);

  const deleteTemplate = useCallback(
    async (id: string) => {
      const uid = getActiveUserIdFromStorage() || 'anon';
      const target = templates.find((t) => t.id === id);
      const isPdr = isOfficialTemplateOwner(uid);

      if (target && !isPdr && (target.isOfficial || (target.ownerId && target.ownerId !== uid))) {
        const dismissed = loadDismissedOfficialIds(uid);
        dismissed.add(id);
        if (target.sourceTemplateId) dismissed.add(target.sourceTemplateId);
        saveDismissedOfficialIds(uid, dismissed);

        setTemplates((prev) => {
          const next = prev.filter((t) => t.id !== id);
          lastSavedTplFpRef.current = getTemplatesFingerprint(next);
          saveLocalTemplates(uid, next);
          return next;
        });
        return;
      }

      deletedIdsRef.current.add(id);
      setTemplates((prev) => {
        const next = prev.filter((t) => t.id !== id);
        lastSavedTplFpRef.current = getTemplatesFingerprint(next);
        saveLocalTemplates(uid, next);
        return next;
      });
      try {
        await removeTemplateFromFirestore(id);
      } catch (e) {
        console.error('Error deleting template from Firestore', e);
      }
    },
    [templates]
  );

  const clearAllTemplates = useCallback(async () => {
    const uid = getActiveUserIdFromStorage() || 'anon';
    const isPdr = isOfficialTemplateOwner(uid);
    const ownIds: string[] = [];
    const dismissed = loadDismissedOfficialIds(uid);

    templates.forEach((t) => {
      if (!isPdr && (t.isOfficial || (t.ownerId && t.ownerId !== uid))) {
        dismissed.add(t.id);
      } else {
        ownIds.push(t.id);
        deletedIdsRef.current.add(t.id);
      }
    });

    saveDismissedOfficialIds(uid, dismissed);
    lastSavedTplFpRef.current = '';
    setTemplates([]);
    setPresets([]);
    saveLocalTemplates(uid, []);
    saveLocalPresets(uid, []);
    try {
      await Promise.allSettled(ownIds.map((id) => removeTemplateFromFirestore(id)));
    } catch (e) {
      console.error('Error clearing all templates from Firestore', e);
    }
  }, [templates]);

  const renameTemplate = useCallback(
    async (id: string, newName: string) => {
      const template = templates.find((t) => t.id === id);
      if (template) {
        const updated = { ...template, name: newName };
        await saveTemplate(updated);
      }
    },
    [templates, saveTemplate]
  );

  const getTemplate = useCallback((id: string) => templates.find((t) => t.id === id), [templates]);

  const publishToCommunity = useCallback(async (template: FormTemplate, authorName?: string) => {
    const uid = getActiveUserIdFromStorage() || 'anon';
    const isPdr = isOfficialTemplateOwner(uid);
    const cleanAuthor = (authorName || template.ownerName || uid).trim();

    const updatedOwn: FormTemplate = stripUndefined({
      ...template,
      sharedPdfSourceId: undefined,
      ownerId: isPdr ? OFFICIAL_AUTHOR_ID : template.ownerId || uid,
      ownerName: isPdr ? OFFICIAL_AUTHOR_ID : cleanAuthor,
      isOfficial: isPdr ? true : Boolean(template.isOfficial),
      isCommunity: true,
    });

    setTemplates((prev) => {
      const next = prev.map((t) => (t.id === updatedOwn.id ? updatedOwn : t));
      lastSavedTplFpRef.current = getTemplatesFingerprint(next);
      saveLocalTemplates(uid, next);
      return next;
    });

    const commId = isPdr
      ? updatedOwn.id
      : updatedOwn.id.startsWith('comm_')
        ? updatedOwn.id
        : `comm_${updatedOwn.id}`;

    const commTemplate: FormTemplate = stripUndefined({
      ...updatedOwn,
      id: commId,
      sourceTemplateId: updatedOwn.id,
      isCommunity: true,
      ownerId: isPdr ? OFFICIAL_AUTHOR_ID : uid,
      ownerName: isPdr ? OFFICIAL_AUTHOR_ID : cleanAuthor,
      createdAt: updatedOwn.createdAt || new Date().toISOString(),
    });

    setCommunityTemplates((prev) => {
      const filtered = prev.filter(
        (c) => c.id !== commTemplate.id && c.id !== updatedOwn.id && c.sourceTemplateId !== updatedOwn.id
      );
      const next = [commTemplate, ...filtered];
      lastSavedCommFpRef.current = getTemplatesFingerprint(next);
      saveLocalCommunityTemplates(next);
      return next;
    });

    try {
      await persistTemplateToFirestore(updatedOwn);
      if (commId !== updatedOwn.id) {
        await persistTemplateToFirestore(commTemplate);
      }
    } catch (e) {
      console.error('Error publishing template to Comunitigas', e);
    }
  }, []);

  const addCommunityTemplateToMyForms = useCallback(
    async (communityTemplate: FormTemplate): Promise<FormTemplate> => {
      const uid = getActiveUserIdFromStorage() || 'anon';
      const baseId = communityTemplate.sourceTemplateId || communityTemplate.id;

      const dismissed = loadDismissedOfficialIds(uid);
      if (dismissed.has(communityTemplate.id) || dismissed.has(baseId)) {
        dismissed.delete(communityTemplate.id);
        dismissed.delete(baseId);
        saveDismissedOfficialIds(uid, dismissed);
      }

      const existing = templates.find(
        (t) =>
          t.id === communityTemplate.id ||
          t.id === baseId ||
          t.sourceTemplateId === communityTemplate.id ||
          t.sourceTemplateId === baseId
      );
      if (existing) {
        return existing;
      }

      // Ensure multi-chunk community PDFs are fully hydrated on demand when added
      let hydratedCommunity = communityTemplate;
      if ((communityTemplate.pdfChunkCount || 1) > 1 && !communityTemplate.sharedPdfSourceId) {
        const chunkMap = new Map<string, Record<number, string>>();
        await fetchMissingTemplateChunks([communityTemplate], chunkMap);
        hydratedCommunity = assembleTemplatePdf(communityTemplate, chunkMap, communityTemplate.pdfBase64);
      }

      if (hydratedCommunity.isOfficial && !isOfficialTemplateOwner(uid)) {
        setTemplates((prev) => {
          if (prev.some((t) => t.id === hydratedCommunity.id)) return prev;
          const next = [hydratedCommunity, ...prev];
          lastSavedTplFpRef.current = getTemplatesFingerprint(next);
          saveLocalTemplates(uid, next);
          return next;
        });
        return hydratedCommunity;
      }

      const personalId = `${baseId.replace(/^comm_/, '')}__${uid}`;
      deletedIdsRef.current.delete(personalId);
      const personalCopy: FormTemplate = stripUndefined({
        ...hydratedCommunity,
        id: personalId,
        ownerId: uid,
        isOfficial: false,
        isCommunity: false,
        sourceTemplateId: hydratedCommunity.id,
        sharedPdfSourceId: undefined,
        createdAt: new Date().toISOString(),
      });

      setTemplates((prev) => {
        const exists = prev.some((t) => t.id === personalCopy.id);
        const next = exists ? prev : [personalCopy, ...prev];
        lastSavedTplFpRef.current = getTemplatesFingerprint(next);
        saveLocalTemplates(uid, next);
        return next;
      });

      try {
        await persistTemplateToFirestore(personalCopy);
      } catch (e) {
        console.error('Error saving community template to personal forms', e);
      }

      return personalCopy;
    },
    [templates]
  );

  const removeFromCommunity = useCallback(
    async (communityTemplate: FormTemplate) => {
      const uid = getActiveUserIdFromStorage() || 'anon';
      deletedIdsRef.current.add(communityTemplate.id);

      setCommunityTemplates((prev) => {
        const next = prev.filter((c) => c.id !== communityTemplate.id);
        lastSavedCommFpRef.current = getTemplatesFingerprint(next);
        saveLocalCommunityTemplates(next);
        return next;
      });

      const sourceId = communityTemplate.sourceTemplateId || communityTemplate.id.replace(/^comm_/, '');
      setTemplates((prev) => {
        const next = prev.map((t) =>
          t.id === sourceId || t.id === communityTemplate.id ? { ...t, isCommunity: false } : t
        );
        lastSavedTplFpRef.current = getTemplatesFingerprint(next);
        saveLocalTemplates(uid, next);
        return next;
      });

      try {
        if (communityTemplate.id.startsWith('comm_')) {
          await removeTemplateFromFirestore(communityTemplate.id);
        }
        const ownMatch = templates.find((t) => t.id === sourceId);
        if (ownMatch) {
          await persistTemplateToFirestore({ ...ownMatch, isCommunity: false });
        }
      } catch (e) {
        console.error('Error removing template from Comunitigas', e);
      }
    },
    [templates]
  );

  const isTemplateInMyForms = useCallback(
    (communityTemplate: FormTemplate): boolean => {
      const baseId = communityTemplate.sourceTemplateId || communityTemplate.id;
      return templates.some(
        (t) =>
          t.id === communityTemplate.id ||
          t.id === baseId ||
          t.sourceTemplateId === communityTemplate.id ||
          t.sourceTemplateId === baseId ||
          normalizeTplName(t.name) === normalizeTplName(communityTemplate.name)
      );
    },
    [templates]
  );

  const savePreset = useCallback((preset: SavedFormPreset) => {
    const uid = getActiveUserIdFromStorage() || 'anon';
    const taggedPreset: SavedFormPreset = stripUndefined({ ...preset, ownerId: uid });
    setPresets((prev) => {
      const exists = prev.some((p) => p.id === taggedPreset.id);
      const next = exists
        ? prev.map((p) => (p.id === taggedPreset.id ? taggedPreset : p))
        : [taggedPreset, ...prev];
      saveLocalPresets(uid, next);
      return next;
    });
  }, []);

  const deletePreset = useCallback((id: string) => {
    const uid = getActiveUserIdFromStorage() || 'anon';
    setPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveLocalPresets(uid, next);
      return next;
    });
  }, []);

  const getPresetsForForm = useCallback(
    (formId: string) => presets.filter((p) => p.formId === formId),
    [presets]
  );

  const value = useMemo<FormTemplatesContextValue>(
    () => ({
      templates,
      communityTemplates,
      saveTemplate,
      deleteTemplate,
      clearAllTemplates,
      renameTemplate,
      getTemplate,
      publishToCommunity,
      addCommunityTemplateToMyForms,
      removeFromCommunity,
      isTemplateInMyForms,
      presets,
      savePreset,
      deletePreset,
      getPresetsForForm,
      refreshTemplates,
      firestoreQuotaError,
    }),
    [
      templates,
      communityTemplates,
      saveTemplate,
      deleteTemplate,
      clearAllTemplates,
      renameTemplate,
      getTemplate,
      publishToCommunity,
      addCommunityTemplateToMyForms,
      removeFromCommunity,
      isTemplateInMyForms,
      presets,
      savePreset,
      deletePreset,
      getPresetsForForm,
      refreshTemplates,
      firestoreQuotaError,
    ]
  );

  return <FormTemplatesContext.Provider value={value}>{children}</FormTemplatesContext.Provider>;
}

export function useFormTemplatesContext(): FormTemplatesContextValue {
  const ctx = useContext(FormTemplatesContext);
  if (!ctx) {
    throw new Error('useFormTemplates must be used within a FormTemplatesProvider');
  }
  return ctx;
}

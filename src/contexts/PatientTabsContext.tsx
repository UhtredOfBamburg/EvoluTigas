import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import type { FormField, FormTemplate, MedicationItem } from '@/types/formTemplate';
import {
  isControleEspecialTemplate,
  isExamFormTemplate,
  isPrescriptionField,
  isReceitaTemplate,
  isRequestDateField,
  formatMedicationsToText,
  todayBr,
  type VerticalAlignMode,
} from '@/lib/formFieldHelpers';
import { isAihTemplate } from '@/lib/aihFieldsLayout';
import {
  ATESTADO_META_KEYS,
  buildInitialAtestadoValues,
  isHcUfgAtestadoTemplate,
  syncAtestadoValues,
} from '@/lib/atestadoTemplate';

export { todayBr };

export interface PatientFormDraft {
  id: string;
  title: string;
  templateId: string;
  values: Record<string, string>;
  medications: MedicationItem[];
  prescricaoMode: 'formulario' | 'livre';
  fieldFontSizes: Record<string, number>;
  fieldAlignments: Record<string, VerticalAlignMode>;
  presetId?: string;
  updatedAt: string;
}

export interface PatientExamMessage {
  role: 'user' | 'assistant';
  content: string;
  type?: 'image' | 'text';
}

export interface PatientTab {
  id: string;
  nome: string;
  prontuario: string;
  nascimento: string;
  cns: string;
  cpf: string;
  telefone: string;
  mae: string;
  sexo: string;
  endereco: string;
  cep: string;
  municipio: string;
  ibge: string;
  uf: string;
  anamnese: string;
  examMessages: PatientExamMessage[];
  docs: PatientFormDraft[];
  activeDocId: string;
  createdAt: string;
}

export function resolveSemanticFormTemplate(
  targetType: string,
  list: FormTemplate[]
): FormTemplate | undefined {
  if (!targetType || list.length === 0) return undefined;
  const exact = list.find((t) => t.id === targetType);
  if (exact) return exact;

  if (targetType === 'receita_controle') {
    return list.find((t) => isControleEspecialTemplate(t)) || list.find((t) => isReceitaTemplate(t));
  }
  if (targetType === 'receita_simples') {
    return (
      list.find((t) => isReceitaTemplate(t) && !isControleEspecialTemplate(t)) ||
      list.find((t) => isReceitaTemplate(t))
    );
  }
  if (targetType === 'pedido_exames') {
    return list.find((t) => isExamFormTemplate(t));
  }
  if (targetType === 'encaminhamento') {
    return list.find((t) =>
      (t.name || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes('encaminh')
    );
  }
  if (targetType === 'aih') {
    return list.find((t) => isAihTemplate(t));
  }
  if (targetType === 'atestado') {
    return (
      list.find((t) => isHcUfgAtestadoTemplate(t)) ||
      list.find(
        (t) =>
          t.category === 'atestado' ||
          (t.name || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .includes('atestado')
      )
    );
  }
  return undefined;
}

/**
 * Extracts demographic fields from a PatientTab into matching FormTemplate fields.
 * Carefully avoids overwriting provider/buyer/hospital/authorizer fields.
 */
export function buildPatientAutofillValues(
  tab: PatientTab,
  template?: FormTemplate | null
): Record<string, string> {
  if (!template) return {};
  const mapped: Record<string, string> = {};

  if (isHcUfgAtestadoTemplate(template)) {
    if (tab.nome) mapped[ATESTADO_META_KEYS.paciente] = tab.nome;
    if (tab.cpf) mapped[ATESTADO_META_KEYS.cpf] = tab.cpf;
    return mapped;
  }

  template.fields.forEach((f: FormField) => {
    const rawLower = (f.label || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    const isThirdParty =
      rawLower.includes('comprador') ||
      rawLower.includes('fornecedor') ||
      rawLower.includes('emitente') ||
      rawLower.includes('autorizador') ||
      rawLower.includes('solicitante') ||
      rawLower.includes('executante') ||
      rawLower.includes('empresa') ||
      rawLower.includes('seguradora') ||
      rawLower.includes('medico') ||
      rawLower.includes('profissional');

    if (
      tab.nome &&
      !isThirdParty &&
      !rawLower.includes('mae') &&
      !rawLower.includes('estabelec') &&
      (rawLower.includes('paciente') ||
        rawLower === 'nome' ||
        rawLower === 'nome completo' ||
        rawLower === 'para' ||
        rawLower === 'para:' ||
        rawLower.startsWith('para ') ||
        f.id === 'nome')
    ) {
      mapped[f.id] = tab.nome;
      return;
    }

    if (
      tab.prontuario &&
      !rawLower.includes('cnes') &&
      (rawLower.includes('prontu') || rawLower.includes('registro'))
    ) {
      mapped[f.id] = tab.prontuario;
      return;
    }

    if (tab.nascimento && rawLower.includes('nasc')) {
      mapped[f.id] = tab.nascimento;
      return;
    }

    if (tab.mae && (rawLower.includes('mae') || rawLower.includes('responsavel'))) {
      mapped[f.id] = tab.mae;
      return;
    }

    if (tab.sexo && rawLower.includes('sexo') && f.type !== 'checkbox') {
      mapped[f.id] = tab.sexo;
      return;
    }

    if (tab.cns && !isThirdParty && rawLower.includes('cns')) {
      mapped[f.id] = tab.cns;
      return;
    }

    if (tab.cpf && !isThirdParty && !rawLower.includes('cnpj') && rawLower.includes('cpf')) {
      mapped[f.id] = tab.cpf;
      return;
    }

    if (tab.telefone && !isThirdParty && (rawLower.includes('tel') || rawLower.includes('fone') || rawLower.includes('cel'))) {
      mapped[f.id] = tab.telefone;
      return;
    }

    if (tab.endereco && !isThirdParty && rawLower.includes('endere')) {
      mapped[f.id] = tab.endereco;
      return;
    }

    if (tab.cep && !isThirdParty && rawLower.includes('cep')) {
      mapped[f.id] = tab.cep;
      return;
    }

    if (tab.municipio && !isThirdParty && (rawLower.includes('municip') || rawLower.includes('cidade'))) {
      mapped[f.id] = tab.municipio;
      return;
    }

    if (tab.ibge && !isThirdParty && rawLower.includes('ibge')) {
      mapped[f.id] = tab.ibge;
      return;
    }

    if (tab.uf && !isThirdParty && (rawLower === 'uf' || rawLower.includes('uf ') || rawLower.endsWith(' uf'))) {
      mapped[f.id] = tab.uf;
    }
  });

  return mapped;
}

let idSeq = 0;

function nextUid(prefix: string): string {
  idSeq += 1;
  return `${prefix}_${Date.now()}_${idSeq}_${Math.random().toString(36).slice(2, 6)}`;
}

function makeDefaultDraft(templateId = 'receita_simples', title = 'Receita #1'): PatientFormDraft {
  return {
    id: nextUid('doc'),
    title,
    templateId,
    values: {},
    medications: [{ id: '1', via: 'Oral', quantidade: 'CONTÍNUO', item: '', posologia: '' }],
    prescricaoMode: 'formulario',
    fieldFontSizes: {},
    fieldAlignments: {},
    updatedAt: new Date().toISOString(),
  };
}

function makeBlankPatientTab(indexLabel = 1, seed?: Partial<PatientTab>): PatientTab {
  const firstDoc = makeDefaultDraft(
    seed?.docs?.[0]?.templateId || 'receita_simples',
    seed?.docs?.[0]?.title || 'Receita #1'
  );
  return {
    id: nextUid('ptab'),
    nome: seed?.nome ?? '',
    prontuario: seed?.prontuario ?? '',
    nascimento: seed?.nascimento ?? '',
    cns: seed?.cns ?? '',
    cpf: seed?.cpf ?? '',
    telefone: seed?.telefone ?? '',
    mae: seed?.mae ?? '',
    sexo: seed?.sexo ?? '',
    endereco: seed?.endereco ?? '',
    cep: seed?.cep ?? '',
    municipio: seed?.municipio ?? '',
    ibge: seed?.ibge ?? '',
    uf: seed?.uf ?? '',
    anamnese: seed?.anamnese ?? '',
    examMessages: seed?.examMessages ?? [],
    docs: seed?.docs && seed.docs.length > 0 ? seed.docs : [firstDoc],
    activeDocId: seed?.activeDocId || (seed?.docs?.[0]?.id ?? firstDoc.id),
    createdAt: new Date().toISOString(),
    ...seed,
    // Keep indexLabel referenced meaningfully if empty
    ...(seed ? {} : { nome: '' }),
  };
  void indexLabel;
}

interface PatientTabsContextValue {
  tabs: PatientTab[];
  activeTab: PatientTab;
  activeDoc: PatientFormDraft;
  selectTab: (tabId: string) => void;
  addTab: (seed?: Partial<PatientTab>) => PatientTab;
  closeTab: (tabId: string) => void;
  updateActivePatient: (patch: Partial<PatientTab>) => void;
  appendToAnamnese: (text: string) => void;
  setActiveExamMessages: (
    updater: PatientExamMessage[] | ((prev: PatientExamMessage[]) => PatientExamMessage[])
  ) => void;
  selectDoc: (docId: string) => void;
  createDoc: (options: {
    templateId: string;
    title?: string;
    values?: Record<string, string>;
    medications?: MedicationItem[];
    prescricaoMode?: 'formulario' | 'livre';
    templatesList?: FormTemplate[];
    cid?: string;
    fromGuide?: boolean;
  }) => PatientFormDraft;
  deleteDoc: (docId: string) => void;
  updateActiveDoc: (patch: Partial<PatientFormDraft>) => void;
}

const PatientTabsContext = createContext<PatientTabsContextValue | null>(null);

const STORAGE_TABS_KEY = 'evolutigas_v2_patient_tabs_v1';
const STORAGE_ACTIVE_KEY = 'evolutigas_v2_active_tab_v1';

export function PatientTabsProvider({ children }: { children: React.ReactNode }) {
  const [rawTabs, setRawTabs] = useLocalStorage<PatientTab[]>(STORAGE_TABS_KEY, []);
  const [activeTabId, setActiveTabId] = useLocalStorage<string>(STORAGE_ACTIVE_KEY, '');
  const [initialized, setInitialized] = useState(false);

  // Guarantee at least 1 clean patient tab exists
  const tabs = useMemo<PatientTab[]>(() => {
    if (Array.isArray(rawTabs) && rawTabs.length > 0) {
      return rawTabs.map((t) => {
        const docs = Array.isArray(t.docs) && t.docs.length > 0 ? t.docs : [makeDefaultDraft()];
        const activeDocId = docs.some((d) => d.id === t.activeDocId) ? t.activeDocId : docs[0].id;
        return {
          ...t,
          examMessages: Array.isArray(t.examMessages) ? t.examMessages : [],
          docs,
          activeDocId,
        };
      });
    }
    return [];
  }, [rawTabs]);

  useEffect(() => {
    if (!initialized && tabs.length === 0) {
      const initial = makeBlankPatientTab(1);
      setRawTabs([initial]);
      setActiveTabId(initial.id);
      setInitialized(true);
    } else if (!initialized && tabs.length > 0) {
      if (!tabs.some((t) => t.id === activeTabId)) {
        setActiveTabId(tabs[0].id);
      }
      setInitialized(true);
    }
  }, [initialized, tabs, activeTabId, setRawTabs, setActiveTabId]);

  const activeTab = useMemo<PatientTab>(() => {
    return tabs.find((t) => t.id === activeTabId) || tabs[0] || makeBlankPatientTab(1);
  }, [tabs, activeTabId]);

  const activeDoc = useMemo<PatientFormDraft>(() => {
    return (
      activeTab.docs.find((d) => d.id === activeTab.activeDocId) ||
      activeTab.docs[0] ||
      makeDefaultDraft()
    );
  }, [activeTab]);

  const selectTab = useCallback(
    (tabId: string) => {
      setActiveTabId(tabId);
    },
    [setActiveTabId]
  );

  const addTab = useCallback(
    (seed?: Partial<PatientTab>) => {
      const next = makeBlankPatientTab(tabs.length + 1, seed);
      setRawTabs((prev) => [...(Array.isArray(prev) ? prev : []), next]);
      setActiveTabId(next.id);
      return next;
    },
    [tabs.length, setRawTabs, setActiveTabId]
  );

  const closeTab = useCallback(
    (tabId: string) => {
      setRawTabs((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        if (list.length <= 1) {
          const fresh = makeBlankPatientTab(1);
          setActiveTabId(fresh.id);
          return [fresh];
        }
        const remaining = list.filter((t) => t.id !== tabId);
        if (activeTabId === tabId && remaining[0]) {
          setActiveTabId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeTabId, setRawTabs, setActiveTabId]
  );

  const updateActivePatient = useCallback(
    (patch: Partial<PatientTab>) => {
      setRawTabs((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) =>
          t.id === activeTab.id ? { ...t, ...patch } : t
        )
      );
    },
    [activeTab.id, setRawTabs]
  );

  const appendToAnamnese = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setRawTabs((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) => {
          if (t.id !== activeTab.id) return t;
          const nextAnamnese = t.anamnese.trim()
            ? `${t.anamnese.trim()}\n\n${clean}`
            : clean;
          return { ...t, anamnese: nextAnamnese };
        })
      );
    },
    [activeTab.id, setRawTabs]
  );

  const setActiveExamMessages = useCallback(
    (updater: PatientExamMessage[] | ((prev: PatientExamMessage[]) => PatientExamMessage[])) => {
      setRawTabs((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) => {
          if (t.id !== activeTab.id) return t;
          const current = Array.isArray(t.examMessages) ? t.examMessages : [];
          const nextMsgs = typeof updater === 'function' ? updater(current) : updater;
          return { ...t, examMessages: nextMsgs };
        })
      );
    },
    [activeTab.id, setRawTabs]
  );

  const selectDoc = useCallback(
    (docId: string) => {
      setRawTabs((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) =>
          t.id === activeTab.id ? { ...t, activeDocId: docId } : t
        )
      );
    },
    [activeTab.id, setRawTabs]
  );

  const createDoc = useCallback(
    (options: {
      templateId: string;
      title?: string;
      values?: Record<string, string>;
      medications?: MedicationItem[];
      prescricaoMode?: 'formulario' | 'livre';
      templatesList?: FormTemplate[];
      cid?: string;
      fromGuide?: boolean;
    }) => {
      const resolvedTpl = options.templatesList
        ? resolveSemanticFormTemplate(options.templateId, options.templatesList)
        : undefined;
      const finalTplId = resolvedTpl?.id || options.templateId;

      const existingSameCount =
        activeTab.docs.filter((d) => d.templateId === finalTplId || d.templateId === options.templateId)
          .length + 1;

      const labelMap: Record<string, string> = {
        receita_simples: 'Receita Simples',
        receita_controle: 'Controle Especial',
        encaminhamento: 'Encaminhamento',
        pedido_exames: 'Pedido de Exames',
        atestado: 'Atestado Médico',
        aih: 'AIH SUS',
      };
      const defaultTitle =
        options.title ||
        `${resolvedTpl?.name || labelMap[options.templateId] || 'Documento'} #${existingSameCount}`;

      const autoDemoValues = resolvedTpl
        ? buildPatientAutofillValues(activeTab, resolvedTpl)
        : {};
      let nextValues: Record<string, string> = {
        ...autoDemoValues,
        ...(options.values || {}),
      };

      if (isHcUfgAtestadoTemplate(resolvedTpl)) {
        nextValues = syncAtestadoValues({
          ...buildInitialAtestadoValues({
            paciente: nextValues[ATESTADO_META_KEYS.paciente] || activeTab.nome || '',
            cpf: nextValues[ATESTADO_META_KEYS.cpf] || activeTab.cpf || '',
            cid: options.cid || nextValues[ATESTADO_META_KEYS.cid] || '',
            dias: nextValues[ATESTADO_META_KEYS.dias] || '',
          }),
          ...nextValues,
        });
      }

      if (resolvedTpl) {
        resolvedTpl.fields.forEach((f) => {
          const lower = (f.label || '').toLowerCase();
          if ((options.fromGuide || (options.medications && options.medications.length > 0)) && isRequestDateField(f)) {
            nextValues[f.id] = nextValues[f.id] || todayBr();
          }
          if (options.cid && /\bcid(?:\s*-?\s*10)?\b/.test(lower) && !lower.includes('cidade')) {
            nextValues[f.id] = options.cid;
          }
        });

        if (options.medications && options.medications.length > 0) {
          const formatted = formatMedicationsToText(options.medications);
          resolvedTpl.fields
            .filter((f) => isPrescriptionField(f, resolvedTpl))
            .forEach((pf) => {
              nextValues[pf.id] = formatted;
            });
        }
      }

      const newDraft: PatientFormDraft = {
        id: nextUid('doc'),
        title: defaultTitle,
        templateId: finalTplId,
        values: nextValues,
        medications:
          options.medications && options.medications.length > 0
            ? options.medications
            : [{ id: '1', via: 'Oral', quantidade: 'CONTÍNUO', item: '', posologia: '' }],
        prescricaoMode: options.prescricaoMode || 'formulario',
        fieldFontSizes: {},
        fieldAlignments: {},
        updatedAt: new Date().toISOString(),
      };

      setRawTabs((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) =>
          t.id === activeTab.id
            ? { ...t, docs: [...t.docs, newDraft], activeDocId: newDraft.id }
            : t
        )
      );

      return newDraft;
    },
    [activeTab, setRawTabs]
  );

  const deleteDoc = useCallback(
    (docId: string) => {
      setRawTabs((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) => {
          if (t.id !== activeTab.id) return t;
          if (t.docs.length <= 1) {
            const replacement = makeDefaultDraft(t.docs[0]?.templateId || 'receita_simples', 'Rascunho #1');
            return { ...t, docs: [replacement], activeDocId: replacement.id };
          }
          const remaining = t.docs.filter((d) => d.id !== docId);
          const nextActive = t.activeDocId === docId ? remaining[0].id : t.activeDocId;
          return { ...t, docs: remaining, activeDocId: nextActive };
        })
      );
    },
    [activeTab.id, setRawTabs]
  );

  const updateActiveDoc = useCallback(
    (patch: Partial<PatientFormDraft>) => {
      setRawTabs((prev) =>
        (Array.isArray(prev) ? prev : []).map((t) => {
          if (t.id !== activeTab.id) return t;
          const nextDocs = t.docs.map((d) =>
            d.id === t.activeDocId
              ? { ...d, ...patch, updatedAt: new Date().toISOString() }
              : d
          );
          return { ...t, docs: nextDocs };
        })
      );
    },
    [activeTab.id, setRawTabs]
  );

  const value = useMemo<PatientTabsContextValue>(
    () => ({
      tabs,
      activeTab,
      activeDoc,
      selectTab,
      addTab,
      closeTab,
      updateActivePatient,
      appendToAnamnese,
      setActiveExamMessages,
      selectDoc,
      createDoc,
      deleteDoc,
      updateActiveDoc,
    }),
    [
      tabs,
      activeTab,
      activeDoc,
      selectTab,
      addTab,
      closeTab,
      updateActivePatient,
      appendToAnamnese,
      setActiveExamMessages,
      selectDoc,
      createDoc,
      deleteDoc,
      updateActiveDoc,
    ]
  );

  return <PatientTabsContext.Provider value={value}>{children}</PatientTabsContext.Provider>;
}

export function usePatientTabs(): PatientTabsContextValue {
  const ctx = useContext(PatientTabsContext);
  if (!ctx) {
    throw new Error('usePatientTabs must be used within a PatientTabsProvider');
  }
  return ctx;
}

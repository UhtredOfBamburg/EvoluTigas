import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Card, CardContent, Button, Input, Label, Textarea } from '@/components/ui';
import {
  FileText,
  Download,
  Plus,
  Trash2,
  Loader2,
  Sparkles,
  BookmarkCheck,
  RotateCcw,
  SlidersHorizontal,
  ImagePlus,
  X,
  Copy,
  Check,
  FolderKanban,
  Bed,
  Pencil,
  Calendar,
  ChevronDown,
  Printer,
  Columns2,
  Users,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { useFormTemplates, isOfficialTemplateOwner } from '@/hooks/useFormTemplates';
import { useUser } from '@/contexts/UserContext';
import {
  usePatientTabs,
  resolveSemanticFormTemplate,
  buildPatientAutofillValues,
} from '@/contexts/PatientTabsContext';
import { useEnfermariaPatients } from '@/hooks/useEnfermariaPatients';
import { useAiGenerate } from '@/hooks/useAiGenerate';
import { useToast } from '@/hooks/useToast';
import { copyToClipboard } from '@/lib/utils';
import {
  generateFilledPdf,
  generateBaseTemplatePdf,
  downloadPdfBytes,
  formatMedicationsToText,
  formatDateBr,
  groupMirroredFields,
  isPrescriptionField,
  isRequestedExamsField,
  isDateField,
  isHalfSheetSingleViaTemplate,
  isReceitaTemplate,
  isControleEspecialTemplate,
  isExamFormTemplate,
  ensureReceitaDateField,
  type BasePageLayout,
  type VerticalAlignMode,
  type HalfSheetLayoutMode,
} from '@/lib/generateFilledPdf';
import { prepareFileInlineData } from '@/lib/fileToBase64';
import { PdfLiveViewer } from '@/components/formularios/PdfLiveViewer';
import { ExamSelectorBlock } from '@/components/formularios/ExamSelectorBlock';
import { SusAutocompleteInput } from '@/components/formularios/SusAutocompleteInput';
import {
  isAihTemplate,
  normalizeAihTemplate,
  detectAihSmartFieldRole,
  SUS_CLINICAS,
  SUS_CARATER_INTERNACAO,
  SUS_RACA_COR,
  type AihSmartFieldRole,
} from '@/lib/aihFieldsLayout';
import { lookupCep } from '@/lib/susData';
import type { FormField, FormTemplate, MedicationItem } from '@/types/formTemplate';

const QUANTIDADE_SUGGESTIONS = [
  'CONTÍNUO',
  '1 CAIXA',
  '2 CAIXAS',
  '3 CAIXAS',
  '1 FRASCO',
  '2 FRASCOS',
  '30 COMPRIMIDOS',
  '60 COMPRIMIDOS',
  '90 COMPRIMIDOS',
  '1 TUBO',
  'USO ÚNICO',
];

function todayBr(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function brDateToIso(br: string): string {
  const match = (br || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return '';
  return `${match[3]}-${match[2]}-${match[1]}`;
}

function maskDateBrInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
}

function resolveFormTemplate(targetType: string, list: FormTemplate[]): FormTemplate | undefined {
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
  return undefined;
}

export interface FormulariosProps {
  embedded?: boolean;
  isExpanded?: boolean;
}

export default function Formularios({ embedded = false, isExpanded = false }: FormulariosProps = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { generate } = useAiGenerate();
  const { currentUser } = useUser();
  const {
    activeTab,
    activeDoc,
    selectDoc,
    createDoc,
    deleteDoc,
    updateActiveDoc,
    updateActivePatient,
  } = usePatientTabs();
  const {
    templates,
    communityTemplates,
    saveTemplate,
    deleteTemplate,
    clearAllTemplates,
    renameTemplate,
    publishToCommunity,
    addCommunityTemplateToMyForms,
    removeFromCommunity,
    isTemplateInMyForms,
    getPresetsForForm,
    savePreset,
    deletePreset,
  } = useFormTemplates();

  const { patients } = useEnfermariaPatients();
  const internados = patients.filter((p) => p.status === 'internado');

  const locState = (location.state as any) || {};
  const [embeddedView, setEmbeddedView] = useState<'split' | 'fields' | 'preview'>('split');
  const [editingDocTitleId, setEditingDocTitleId] = useState<string | null>(null);
  const [editingDocTitleVal, setEditingDocTitleVal] = useState<string>('');

  const [formType, setFormType] = useState<string>(activeDoc?.templateId || templates[0]?.id || '');
  const [isManagingTemplates, setIsManagingTemplates] = useState<boolean>(
    !embedded && (location.pathname.endsWith('/meus') || Boolean(locState.openManage))
  );
  const [templatesPanelTab, setTemplatesPanelTab] = useState<'meus' | 'comunitigas'>('meus');
  const [selectedPublishId, setSelectedPublishId] = useState<string>('');
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [editingTplName, setEditingTplName] = useState<string>('');

  const [activeTemplate, setActiveTemplate] = useState<FormTemplate | null>(null);
  const [isLoadingTemplate, setIsLoadingTemplate] = useState<boolean>(false);

  const [templateValues, setTemplateValues] = useState<Record<string, string>>({});
  const [fieldFontSizes, setFieldFontSizes] = useState<Record<string, number>>({});
  const [fieldAlignments, setFieldAlignments] = useState<Record<string, VerticalAlignMode>>({});
  const [prescricaoMode, setPrescricaoMode] = useState<'formulario' | 'livre'>('formulario');
  const [medications, setMedications] = useState<MedicationItem[]>([
    { id: '1', via: 'Oral', quantidade: 'CONTÍNUO', item: '', posologia: '' },
  ]);

  // Saved preset bar state
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [isSavingPreset, setIsSavingPreset] = useState<boolean>(false);
  const [presetNameInput, setPresetNameInput] = useState<string>('');

  // AI Auto-fill state (recolhido por padrão — 100% opcional!)
  const [showAiAutoFill, setShowAiAutoFill] = useState<boolean>(false);
  const [aiContextText, setAiContextText] = useState<string>('');
  const [aiScreenshot, setAiScreenshot] = useState<{ name: string; mimeType: string; data: string } | null>(null);
  const [isAutoFilling, setIsAutoFilling] = useState<boolean>(false);
  const aiImageInputRef = useRef<HTMLInputElement>(null);

  // Live PDF preview state
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [basePdfState, setBasePdfState] = useState<{
    bytes: Uint8Array;
    cacheKey: string;
    pageLayouts: BasePageLayout[];
  } | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [copiedText, setCopiedText] = useState<boolean>(false);
  const [halfSheetMode, setHalfSheetMode] = useState<HalfSheetLayoutMode>(() => {
    try {
      const saved = localStorage.getItem('evolutigas_half_sheet_mode_v1') as HalfSheetLayoutMode | null;
      if (saved === 'half_blank_form' || saved === 'half_empty_white' || saved === 'full_original') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'half_blank_form';
  });
  const printTriggerRef = useRef<(() => void) | null>(null);

  const handleChangeHalfSheetMode = (mode: HalfSheetLayoutMode) => {
    setHalfSheetMode(mode);
    try {
      localStorage.setItem('evolutigas_half_sheet_mode_v1', mode);
    } catch {
      // ignore
    }
  };

  const appliedLocationKeyRef = useRef<string>('');
  const hydratedDocSigRef = useRef<string>('');
  const skipPersistRef = useRef<boolean>(true);
  const prevTabDemoRef = useRef<{ tabId: string; tplId: string; values: Record<string, string> }>({
    tabId: '',
    tplId: '',
    values: {},
  });

  // Handle legacy navigation state (from Ambulatório, Enfermaria, Prescrições, CommandPalette)
  useEffect(() => {
    if (embedded) return;
    const incomingForm = (locState.selectedForm || locState.formType || '') as string;
    const hasIncomingPayload = Boolean(
      incomingForm ||
        locState.fromGuide ||
        (Array.isArray(locState.medications) && locState.medications.length > 0) ||
        locState.patientName ||
        locState.examesSolicitados ||
        locState.prescricao
    );
    if (!hasIncomingPayload || templates.length === 0) return;
    if (appliedLocationKeyRef.current === location.key) return;
    appliedLocationKeyRef.current = location.key;

    if (locState.patientName && !activeTab.nome.trim()) {
      updateActivePatient({ nome: String(locState.patientName) });
    }

    const mappedMeds: MedicationItem[] | undefined =
      Array.isArray(locState.medications) && locState.medications.length > 0
        ? locState.medications.map((m: any, i: number) => ({
            id: String(i + 1),
            via: m.via || 'Oral',
            quantidade: m.quantidade || 'CONTÍNUO',
            item: m.item || '',
            posologia: m.posologia || '',
          }))
        : undefined;

    const targetTplId = incomingForm || activeDoc.templateId || templates[0]?.id || 'receita_simples';
    const resolvedTpl = resolveSemanticFormTemplate(targetTplId, templates);
    const extraValues: Record<string, string> = {};
    if (resolvedTpl) {
      resolvedTpl.fields.forEach((f) => {
        const lower = f.label.toLowerCase();
        if (locState.patientName && (lower.includes('paciente') || f.id === 'nome')) {
          extraValues[f.id] = locState.patientName;
        }
        if (locState.cid && /\bcid(?:\s*-?\s*10)?\b/.test(lower) && !lower.includes('cidade')) {
          extraValues[f.id] = locState.cid;
        }
        if ((locState.dias || locState.diasAfastamento) && lower.includes('dias')) {
          extraValues[f.id] = String(locState.dias || locState.diasAfastamento);
        }
        if (locState.especialidade && lower.includes('especialidade')) {
          extraValues[f.id] = locState.especialidade;
        }
        if (locState.motivo && (lower.includes('motivo') || lower.includes('sintomas') || lower.includes('justificativa') || lower.includes('observa'))) {
          extraValues[f.id] = locState.motivo;
        }
        if (locState.indicacaoClinica && lower.includes('indica')) {
          extraValues[f.id] = locState.indicacaoClinica;
        }
        if (locState.examesSolicitados && isRequestedExamsField(f, resolvedTpl)) {
          extraValues[f.id] = locState.examesSolicitados;
        }
        if (locState.prescricao && isPrescriptionField(f, resolvedTpl)) {
          extraValues[f.id] = locState.prescricao;
        }
      });
    }

    if (mappedMeds || locState.examesSolicitados || locState.motivo || locState.prescricao || locState.fromGuide) {
      createDoc({
        templateId: targetTplId,
        values: extraValues,
        medications: mappedMeds,
        prescricaoMode: !mappedMeds && locState.prescricao ? 'livre' : 'formulario',
        templatesList: templates,
        cid: locState.cid,
        fromGuide: Boolean(locState.fromGuide),
      });
    } else if (incomingForm && resolvedTpl) {
      updateActiveDoc({ templateId: resolvedTpl.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key, templates.length, embedded]);

  // Keep formType aligned with activeDoc.templateId
  useEffect(() => {
    if (activeDoc?.templateId) {
      setFormType(activeDoc.templateId);
    }
  }, [activeDoc?.id, activeDoc?.templateId]);

  // Resolve activeTemplate from user templates (normalizing AIH boxes and Receita date fields)
  useEffect(() => {
    const target = activeDoc?.templateId || formType;
    const custom = resolveSemanticFormTemplate(target, templates);
    if (custom) {
      if (custom.id !== formType) {
        setFormType(custom.id);
      }
      setActiveTemplate(normalizeAihTemplate(ensureReceitaDateField(custom)));
      setIsLoadingTemplate(false);
      return;
    }

    if (templates.length > 0 && (!target || !templates.some((t) => t.id === target))) {
      setFormType(templates[0].id);
      setActiveTemplate(normalizeAihTemplate(ensureReceitaDateField(templates[0])));
      setIsLoadingTemplate(false);
      return;
    }

    setActiveTemplate(null);
    setPdfBytes(null);
    setIsLoadingTemplate(false);
  }, [activeDoc?.templateId, formType, templates]);

  // Hydrate form state whenever activeTab, activeDoc, or activeTemplate changes
  useEffect(() => {
    if (!activeTemplate || !activeDoc) return;
    const sig = `${activeTab.id}::${activeDoc.id}::${activeTemplate.id}`;
    if (hydratedDocSigRef.current === sig) return;
    hydratedDocSigRef.current = sig;
    skipPersistRef.current = true;

    const initialSizes: Record<string, number> = {};
    const initialAligns: Record<string, VerticalAlignMode> = {};
    const autoDemo = buildPatientAutofillValues(activeTab, activeTemplate);
    const savedValues = activeDoc.values || {};
    const initialValues: Record<string, string> = {};

    activeTemplate.fields.forEach((f) => {
      const lower = f.label.toLowerCase();
      const isReqDate =
        isDateField(f) &&
        !lower.includes('nascimento') &&
        !lower.includes('fornecedor') &&
        !lower.includes('comprador') &&
        !lower.includes('dispensa') &&
        !lower.includes('entrega');
      initialSizes[f.id] = activeDoc.fieldFontSizes?.[f.id] || f.fontSize || (isReqDate ? 12.06 : 10);
      initialAligns[f.id] =
        activeDoc.fieldAlignments?.[f.id] ||
        (f.slashDateSlots || f.combCells || f.combCellX ? 'middle' : 'bottom');

      const draftVal = savedValues[f.id];
      if (draftVal !== undefined && draftVal !== '') {
        initialValues[f.id] = draftVal;
      } else if (autoDemo[f.id]) {
        initialValues[f.id] = autoDemo[f.id];
      }
    });

    if (activeTemplate.id === 'atestado' && !initialValues.textoAtestado) {
      const pName = initialValues.nome || activeTab.nome || '_____________________________________';
      const dias = initialValues.dias || '____';
      const cidPart = initialValues.cid ? ` (CID-10: ${initialValues.cid})` : '';
      initialValues.textoAtestado = `Atesto para os devidos fins que o(a) paciente ${pName} foi atendido(a) nesta unidade de saúde e necessita de ${dias} dia(s) de afastamento de suas atividades habituais por motivo de doença${cidPart}.`;
    }

    const draftMeds =
      Array.isArray(activeDoc.medications) && activeDoc.medications.length > 0
        ? activeDoc.medications
        : [{ id: '1', via: 'Oral', quantidade: 'CONTÍNUO', item: '', posologia: '' }];

    const mode = activeDoc.prescricaoMode || 'formulario';
    setMedications(draftMeds);
    setPrescricaoMode(mode);
    if (mode === 'formulario') {
      const formatted = formatMedicationsToText(draftMeds);
      if (formatted) {
        activeTemplate.fields
          .filter((f) => isPrescriptionField(f, activeTemplate))
          .forEach((pf) => {
            initialValues[pf.id] = formatted;
          });
      }
    }

    prevTabDemoRef.current = { tabId: activeTab.id, tplId: activeTemplate.id, values: autoDemo };
    setFieldFontSizes(initialSizes);
    setFieldAlignments(initialAligns);
    setTemplateValues(initialValues);
    setSelectedPresetId(activeDoc.presetId || '');

    setTimeout(() => {
      skipPersistRef.current = false;
    }, 0);
  }, [activeTab, activeDoc, activeTemplate]);

  // Live propagation when user edits Patient Tab demographics (nome, prontuario, nascimento, cns...) while Formulários is open
  useEffect(() => {
    if (!activeTemplate) return;
    if (
      prevTabDemoRef.current.tabId !== activeTab.id ||
      prevTabDemoRef.current.tplId !== activeTemplate.id
    ) {
      return;
    }
    const nextAuto = buildPatientAutofillValues(activeTab, activeTemplate);
    const prevAuto = prevTabDemoRef.current.values;

    const changedKeys = Array.from(new Set([...Object.keys(nextAuto), ...Object.keys(prevAuto)])).filter(
      (k) => (nextAuto[k] || '') !== (prevAuto[k] || '')
    );
    if (changedKeys.length === 0) return;

    setTemplateValues((prev) => {
      let didUpdate = false;
      const updated = { ...prev };
      changedKeys.forEach((k) => {
        const cur = updated[k] || '';
        const oldAuto = prevAuto[k] || '';
        if (!cur || cur === oldAuto) {
          updated[k] = nextAuto[k] || '';
          didUpdate = true;
        }
      });
      return didUpdate ? updated : prev;
    });
    prevTabDemoRef.current = { tabId: activeTab.id, tplId: activeTemplate.id, values: nextAuto };
  }, [
    activeTemplate,
    activeTab.id,
    activeTab.nome,
    activeTab.prontuario,
    activeTab.nascimento,
    activeTab.cns,
    activeTab.cpf,
    activeTab.telefone,
    activeTab.mae,
    activeTab.sexo,
    activeTab.endereco,
    activeTab.cep,
    activeTab.municipio,
    activeTab.ibge,
    activeTab.uf,
  ]);

  // Persist user edits cleanly back into the active PatientTab document
  useEffect(() => {
    if (skipPersistRef.current || !activeTemplate || !activeDoc) return;
    const expectedSig = `${activeTab.id}::${activeDoc.id}::${activeTemplate.id}`;
    if (hydratedDocSigRef.current !== expectedSig) return;

    const timer = setTimeout(() => {
      updateActiveDoc({
        templateId: activeTemplate.id,
        values: templateValues,
        medications,
        prescricaoMode,
        fieldFontSizes,
        fieldAlignments,
        presetId: selectedPresetId,
      });
    }, 180);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateValues, medications, prescricaoMode, fieldFontSizes, fieldAlignments, selectedPresetId]);

  // Keep prescription field synchronized when in 'formulario' mode
  useEffect(() => {
    if (!activeTemplate || prescricaoMode !== 'formulario') return;
    const prescFields = activeTemplate.fields.filter((f) => isPrescriptionField(f, activeTemplate));
    if (prescFields.length === 0) return;

    const formatted = formatMedicationsToText(medications);
    setTemplateValues((prev) => {
      const next = { ...prev };
      prescFields.forEach((pf) => {
        next[pf.id] = formatted;
      });
      return next;
    });
  }, [medications, prescricaoMode, activeTemplate]);

  // Auto-update Atestado body text only when it still matches the auto-generated template
  const lastAutoAtestadoRef = useRef<string>('');
  useEffect(() => {
    if (activeTemplate?.id !== 'atestado') return;
    const pName = templateValues.nome || '_____________________________________';
    const dias = templateValues.dias || '____';
    const cidPart = templateValues.cid ? ` (CID-10: ${templateValues.cid})` : '';
    const autoText = `Atesto para os devidos fins que o(a) paciente ${pName} foi atendido(a) nesta unidade de saúde e necessita de ${dias} dia(s) de afastamento de suas atividades habituais por motivo de doença${cidPart}.`;
    setTemplateValues((prev) => {
      const currentBody = prev.textoAtestado || '';
      if (currentBody && currentBody !== lastAutoAtestadoRef.current && !currentBody.includes('_____________________________________') && !currentBody.includes('____ dia(s)')) {
        return prev;
      }
      lastAutoAtestadoRef.current = autoText;
      return { ...prev, textoAtestado: autoText };
    });
  }, [activeTemplate?.id, templateValues.nome, templateValues.dias, templateValues.cid]);

  // 1. Prepara e cacheia folha base em branco instantaneamente ao trocar de molde / modo Meia Folha (0ms ao digitar!)
  useEffect(() => {
    if (!activeTemplate) {
      setBasePdfState(null);
      return;
    }
    let cancelled = false;
    generateBaseTemplatePdf(activeTemplate, halfSheetMode)
      .then((res) => {
        if (!cancelled) setBasePdfState(res);
      })
      .catch((err) => {
        if (!cancelled) console.error('Error generating base template PDF:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTemplate, halfSheetMode]);

  // 2. Mantém pdfBytes vetorial atualizado em background lento para Ctrl+P / downloads sem travar a digitação
  const syncedPdfSigRef = useRef<string>('');
  const latestPdfBuildRef = useRef<{
    sig: string;
    template: FormTemplate | null;
    values: Record<string, string>;
    fieldFontSizes: Record<string, number>;
    fieldAlignments: Record<string, VerticalAlignMode>;
    halfSheetMode: HalfSheetLayoutMode;
  }>({
    sig: '',
    template: null,
    values: {},
    fieldFontSizes: {},
    fieldAlignments: {},
    halfSheetMode: 'half_blank_form',
  });

  const currentRenderSig = activeTemplate
    ? JSON.stringify([activeTemplate.id, halfSheetMode, templateValues, fieldFontSizes, fieldAlignments])
    : '';
  latestPdfBuildRef.current = {
    sig: currentRenderSig,
    template: activeTemplate,
    values: templateValues,
    fieldFontSizes,
    fieldAlignments,
    halfSheetMode,
  };

  useEffect(() => {
    if (!activeTemplate) return;
    let cancelled = false;
    const isInitialForTemplate = syncedPdfSigRef.current === '';
    const delayMs = isInitialForTemplate ? 120 : 1100;

    const timer = setTimeout(() => {
      const targetSig = latestPdfBuildRef.current.sig;
      generateFilledPdf(activeTemplate, templateValues, {
        fieldFontSizes,
        fieldAlignments,
        halfSheetMode,
      })
        .then((bytes) => {
          if (!cancelled) {
            syncedPdfSigRef.current = targetSig;
            setPdfBytes(bytes);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            console.error('Error generating live PDF preview:', err);
          }
        });
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTemplate, templateValues, fieldFontSizes, fieldAlignments, halfSheetMode]);

  const ensureLatestPdfBytes = React.useCallback(async (): Promise<Uint8Array | null> => {
    const snap = latestPdfBuildRef.current;
    if (!snap.template) return null;
    if (pdfBytes && syncedPdfSigRef.current === snap.sig) {
      return pdfBytes;
    }
    const bytes = await generateFilledPdf(snap.template, snap.values, {
      fieldFontSizes: snap.fieldFontSizes,
      fieldAlignments: snap.fieldAlignments,
      halfSheetMode: snap.halfSheetMode,
    });
    syncedPdfSigRef.current = snap.sig;
    setPdfBytes(bytes);
    return bytes;
  }, [pdfBytes]);

  // Group fields across 1ª Via and 2ª Via so the user fills each field only once
  const fieldGroups = React.useMemo(
    () => (activeTemplate ? groupMirroredFields(activeTemplate.fields, activeTemplate) : []),
    [activeTemplate]
  );

  const setGroupValue = (groupFields: FormField[], val: string) => {
    setTemplateValues((prev) => {
      const next = { ...prev };
      groupFields.forEach((f) => {
        next[f.id] = val;
      });
      return next;
    });
  };

  const setFieldsByRole = (
    updates: Partial<Record<NonNullable<AihSmartFieldRole>, string>>,
    options?: { onlyIfEmpty?: Array<NonNullable<AihSmartFieldRole>> }
  ) => {
    if (!activeTemplate) return;
    const onlyEmptySet = new Set(options?.onlyIfEmpty || []);
    setTemplateValues((prev) => {
      const next = { ...prev };
      activeTemplate.fields.forEach((f) => {
        const role = detectAihSmartFieldRole(f.label);
        if (!role) return;
        const val = updates[role];
        if (val === undefined) return;
        if (onlyEmptySet.has(role) && (next[f.id] || '').trim()) return;
        next[f.id] = val;
      });
      return next;
    });
  };

  const getValueByRole = (role: NonNullable<AihSmartFieldRole>): string => {
    if (!activeTemplate) return '';
    const match = activeTemplate.fields.find((f) => detectAihSmartFieldRole(f.label) === role);
    return match ? templateValues[match.id] || '' : '';
  };

  const [isLookingUpCep, setIsLookingUpCep] = useState(false);
  const handleCepLookup = async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setIsLookingUpCep(true);
    try {
      const info = await lookupCep(digits);
      if (!info) {
        toast('CEP não encontrado. Você pode preencher o endereço manualmente.', 'info');
        return;
      }
      const enderecoAuto = [info.logradouro, info.bairro].filter(Boolean).join(' - ').toUpperCase();
      setFieldsByRole({
        ...(enderecoAuto ? { endereco: enderecoAuto } : {}),
        ...(info.localidade ? { municipio: info.localidade.toUpperCase() } : {}),
        ...(info.ibge ? { ibge: info.ibge } : {}),
        ...(info.uf ? { uf: info.uf.toUpperCase() } : {}),
      });
      toast(`Endereço preenchido para ${info.localidade}/${info.uf} (IBGE ${info.ibge})!`, 'success');
    } finally {
      setIsLookingUpCep(false);
    }
  };

  const adjustGroupFontSize = (groupFields: FormField[], delta: number, defaultSize = 10) => {
    setFieldFontSizes((prev) => {
      const primaryId = groupFields[0]?.id;
      const current = (primaryId ? prev[primaryId] : undefined) ?? defaultSize;
      const nextSize = Math.max(5, Math.min(24, Number((current + delta).toFixed(2))));
      const next = { ...prev };
      groupFields.forEach((f) => {
        next[f.id] = nextSize;
      });
      return next;
    });
  };

  const setGroupAlignment = (groupFields: FormField[], align: VerticalAlignMode) => {
    setFieldAlignments((prev) => {
      const next = { ...prev };
      groupFields.forEach((f) => {
        next[f.id] = align;
      });
      return next;
    });
  };

  const handleSwitchTemplate = (newTemplateId: string) => {
    setFormType(newTemplateId);
    if (newTemplateId) {
      updateActiveDoc({ templateId: newTemplateId });
    }
  };

  const handleClearForm = () => {
    if (!activeTemplate) return;
    const emptyMeds: MedicationItem[] = [
      { id: '1', via: 'Oral', quantidade: 'CONTÍNUO', item: '', posologia: '' },
    ];
    setTemplateValues({});
    setMedications(emptyMeds);
    setSelectedPresetId('');
    updateActiveDoc({ values: {}, medications: emptyMeds, presetId: '' });
    toast('Campos limpos.', 'info');
  };

  const handleSavePreset = () => {
    if (!activeTemplate) return;
    if (!presetNameInput.trim()) {
      toast('Digite um nome para o modelo de preenchimento.', 'error');
      return;
    }
    const id = `preset_${Date.now()}`;
    savePreset({
      id,
      formId: activeTemplate.id,
      name: presetNameInput.trim(),
      values: templateValues,
      medications,
      prescricaoMode,
      fieldFontSizes,
      createdAt: new Date().toISOString(),
    });
    setSelectedPresetId(id);
    setPresetNameInput('');
    setIsSavingPreset(false);
    toast('Modelo de preenchimento salvo! Reutilize quando quiser.', 'success');
  };

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    if (!presetId || !activeTemplate) return;
    const formPresets = getPresetsForForm(activeTemplate.id);
    const chosen = formPresets.find((p) => p.id === presetId);
    if (!chosen) return;

    setTemplateValues(chosen.values || {});
    if (chosen.medications && chosen.medications.length > 0) {
      setMedications(chosen.medications);
    }
    if (chosen.prescricaoMode) {
      setPrescricaoMode(chosen.prescricaoMode);
    }
    if (chosen.fieldFontSizes) {
      setFieldFontSizes((prev) => ({ ...prev, ...chosen.fieldFontSizes }));
    }
    toast(`Modelo "${chosen.name}" aplicado.`, 'success');
  };

  // Handle image upload or Ctrl+V paste into AI Auto-fill box
  const handleScreenshotFile = async (file: File) => {
    try {
      const inline = await prepareFileInlineData(file);
      setAiScreenshot({ name: file.name || 'print_cadastro.jpg', ...inline });
      toast('Imagem/print anexado para leitura por IA.', 'info');
    } catch (err) {
      console.error(err);
      toast('Não foi possível processar a imagem anexada.', 'error');
    }
  };

  const handleAiPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await handleScreenshotFile(file);
          return;
        }
      }
    }
  };

  const handlePullEnfermariaPatient = (patientId: string) => {
    if (!patientId || !activeTemplate) return;
    const chosen = patients.find((p) => p.id === patientId);
    if (!chosen) return;

    setTemplateValues((prev) => {
      const next = { ...prev };
      fieldGroups.forEach((g) => {
        const lower = g.label.toLowerCase();
        if (lower.includes('paciente') || g.primaryField.id === 'nome') {
          g.fields.forEach((f) => {
            next[f.id] = chosen.name;
          });
        }
        if (lower.includes('idade') && chosen.age) {
          g.fields.forEach((f) => {
            next[f.id] = `${chosen.age} anos`;
          });
        }
        if (lower.includes('leito') && chosen.bed) {
          g.fields.forEach((f) => {
            next[f.id] = chosen.bed;
          });
        }
        if (
          (lower.includes('indica') || lower.includes('hipótese') || lower.includes('diagnostico') || lower.includes('diagnóstico')) &&
          chosen.diagnosis
        ) {
          g.fields.forEach((f) => {
            next[f.id] = chosen.diagnosis;
          });
        }
      });
      return next;
    });

    if (!activeTab.nome.trim() && chosen.name) {
      updateActivePatient({ nome: chosen.name });
    }

    setAiContextText(
      `Paciente: ${chosen.name}, ${chosen.age} anos, sexo ${chosen.sex}, internado no ${chosen.bed}.\nHipótese Diagnóstica: ${chosen.diagnosis}.\nComorbidades: ${chosen.comorbidades || 'Nega'}.\nAntibióticos/Medicações: ${chosen.antibioticos || 'N/A'}.`
    );
    toast(`Dados de ${chosen.name} conectados ao formulário!`, 'success');
  };

  const handleRunAiAutoFill = async () => {
    if (!activeTemplate) return;
    if (!aiContextText.trim() && !aiScreenshot) {
      toast('Cole o texto do prontuário/caso, selecione um paciente ou anexe um print primeiro.', 'error');
      return;
    }

    setIsAutoFilling(true);
    try {
      const result = await generate<{
        values?: Record<string, string>;
        medications?: Array<{ via?: string; quantidade?: string; item?: string; posologia?: string }>;
      }>({
        type: 'preencher-formulario-ia',
        formFields: fieldGroups.map((g) => ({
          id: g.primaryField.id,
          label: g.label,
          type: g.primaryField.type,
        })),
        customPrompt: aiContextText,
        inlineData: aiScreenshot ? { mimeType: aiScreenshot.mimeType, data: aiScreenshot.data } : undefined,
        parseJson: true,
        errorMessage: 'Não foi possível preencher automaticamente os campos com a IA.',
      });

      if (result) {
        if (result.values && typeof result.values === 'object') {
          setTemplateValues((prev) => {
            const next = { ...prev };
            Object.entries(result.values!).forEach(([k, v]) => {
              if (v !== undefined && v !== null && String(v).trim() !== '') {
                const strVal = String(v);
                next[k] = strVal;
                const matchingGroup = fieldGroups.find((g) => g.fields.some((f) => f.id === k));
                if (matchingGroup) {
                  matchingGroup.fields.forEach((f) => {
                    next[f.id] = strVal;
                  });
                }
              }
            });
            return next;
          });
        }
        if (Array.isArray(result.medications) && result.medications.length > 0) {
          const mapped: MedicationItem[] = result.medications.map((m, idx) => ({
            id: `${Date.now()}_${idx}`,
            via: m.via || 'Oral',
            quantidade: m.quantidade || 'CONTÍNUO',
            item: m.item || '',
            posologia: m.posologia || '',
          }));
          setMedications(mapped);
          setPrescricaoMode('formulario');
        }
        toast('Campos preenchidos automaticamente pela IA!', 'success');
      }
    } finally {
      setIsAutoFilling(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!activeTemplate) return;
    setIsGeneratingPdf(true);
    try {
      const bytes = await ensureLatestPdfBytes();
      if (!bytes) return;
      const patientLabel = templateValues.nome ? ` - ${templateValues.nome.slice(0, 30)}` : '';
      downloadPdfBytes(bytes, `${activeTemplate.name}${patientLabel}.pdf`);
      toast('PDF baixado com sucesso!', 'success');
    } catch (err) {
      console.error(err);
      toast('Erro ao gerar o PDF para download.', 'error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleCustomizeTemplateBoxes = async () => {
    if (!activeTemplate) return;
    const enriched = normalizeAihTemplate(ensureReceitaDateField(activeTemplate));
    if (activeTemplate.isBuiltIn) {
      const copyId = `tpl_${activeTemplate.id}_${Date.now()}`;
      const copyTemplate: FormTemplate = {
        ...enriched,
        id: copyId,
        name: `${activeTemplate.name} (Personalizado)`,
        isBuiltIn: false,
        createdAt: new Date().toISOString(),
      };
      await saveTemplate(copyTemplate);
      navigate('/formularios/novo', { state: { editTemplateId: copyId } });
    } else {
      if (enriched.fields.length !== activeTemplate.fields.length) {
        await saveTemplate(enriched);
      }
      navigate('/formularios/novo', { state: { editTemplateId: activeTemplate.id } });
    }
  };

  const handleCopyAllText = async () => {
    if (!activeTemplate) return;
    const summary = fieldGroups
      .map((g) => {
        const val = templateValues[g.primaryField.id];
        if (!val) return null;
        return `${g.label}: ${val}`;
      })
      .filter(Boolean)
      .join('\n');
    if (!summary) {
      toast('Nenhum campo preenchido para copiar.', 'info');
      return;
    }
    const ok = await copyToClipboard(summary);
    if (ok) {
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 1800);
      toast('Conteúdo copiado para a área de transferência!', 'success');
    } else {
      toast('Não foi possível copiar automaticamente.', 'error');
    }
  };

  const formPresets = activeTemplate ? getPresetsForForm(activeTemplate.id) : [];
  const isDualCompact = embedded && !isExpanded;

  const quickDocTemplates: Array<{ label: string; type: string }> = [
    { label: '+ Receita', type: 'receita_simples' },
    { label: '+ Controle Esp.', type: 'receita_controle' },
    { label: '+ Encam.', type: 'encaminhamento' },
    { label: '+ Exames', type: 'pedido_exames' },
    { label: '+ AIH', type: 'aih' },
  ];

  const handleCreateQuickDoc = (semanticType: string) => {
    const resolved = resolveSemanticFormTemplate(semanticType, templates);
    if (!resolved) {
      toast('Molde não encontrado na sua lista. Adicione em Gerenciar Moldes.', 'info');
      return;
    }
    const created = createDoc({
      templateId: resolved.id,
      templatesList: templates,
    });
    setFormType(created.templateId);
    toast(`"${created.title}" criado na aba de ${activeTab.nome || 'Paciente'}.`, 'success');
  };

  return (
    <div className={embedded ? 'space-y-3 pb-2' : 'space-y-4 max-w-[1400px] mx-auto pb-6'}>
      {/* Patient Multi-Doc Drafts Bar (Receitas, Encaminhamentos, AIH salvos nesta aba) */}
      <div className="rounded-xl border border-[#E6E3DC] bg-white px-3 py-2 shadow-2xs space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap flex-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0 mr-1">
              Docs ({activeTab.docs.length}):
            </span>
            {activeTab.docs.map((docItem) => {
              const isDocActive = docItem.id === activeDoc.id;
              const isRenaming = editingDocTitleId === docItem.id;
              return (
                <div
                  key={docItem.id}
                  className={`group inline-flex items-center gap-1 rounded-lg border text-xs transition-colors shrink-0 ${
                    isDocActive
                      ? 'bg-teal-700 text-white border-teal-700 shadow-2xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-300 hover:bg-teal-50/50'
                  }`}
                >
                  {isRenaming ? (
                    <input
                      autoFocus
                      value={editingDocTitleVal}
                      onChange={(e) => setEditingDocTitleVal(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (editingDocTitleVal.trim()) {
                            updateActiveDoc({ title: editingDocTitleVal.trim() });
                          }
                          setEditingDocTitleId(null);
                        } else if (e.key === 'Escape') {
                          setEditingDocTitleId(null);
                        }
                      }}
                      onBlur={() => {
                        if (editingDocTitleVal.trim()) {
                          updateActiveDoc({ title: editingDocTitleVal.trim() });
                        }
                        setEditingDocTitleId(null);
                      }}
                      className="h-6 w-32 px-2 text-xs bg-white text-slate-900 rounded border border-teal-400 focus:outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => selectDoc(docItem.id)}
                      onDoubleClick={() => {
                        if (isDocActive) {
                          setEditingDocTitleId(docItem.id);
                          setEditingDocTitleVal(docItem.title);
                        }
                      }}
                      title="Clique para alternar; duplo clique para renomear"
                      className="px-2.5 py-1 font-medium max-w-[170px] truncate"
                    >
                      {docItem.title}
                    </button>
                  )}
                  {isDocActive && !isRenaming && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDocTitleId(docItem.id);
                        setEditingDocTitleVal(docItem.title);
                      }}
                      className="p-0.5 opacity-80 hover:opacity-100"
                      title="Renomear documento"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </button>
                  )}
                  {activeTab.docs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteDoc(docItem.id);
                      }}
                      className={`pr-1.5 pl-0.5 opacity-70 hover:opacity-100 ${
                        isDocActive ? 'text-white/90 hover:text-white' : 'text-slate-400 hover:text-red-600'
                      }`}
                      title="Remover documento desta aba"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {quickDocTemplates.map((qd) => (
              <button
                key={qd.type}
                type="button"
                onClick={() => handleCreateQuickDoc(qd.type)}
                className="px-2 py-1 rounded-md text-[11px] font-semibold border border-dashed border-slate-300 bg-white text-slate-600 hover:border-teal-500 hover:text-teal-800 hover:bg-teal-50/40 transition-colors whitespace-nowrap"
                title={`Adicionar novo rascunho de ${qd.label.replace('+ ', '')} para este paciente`}
              >
                {qd.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Top Header & Form Selector Bar */}
      <div className="flex flex-col gap-3">
        {embedded ? (
          <div className="flex items-center justify-between gap-2 flex-wrap bg-white rounded-xl border border-[#E6E3DC] px-3 py-2 shadow-2xs">
            <div className="flex items-center gap-2 min-w-[200px] flex-1">
              <FileText className="w-4 h-4 text-teal-700 shrink-0" />
              <select
                value={formType}
                onChange={(e) => handleSwitchTemplate(e.target.value)}
                aria-label="Selecionar molde do formulário"
                className="h-8 flex-1 min-w-[180px] rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {isDualCompact && (
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                  {(
                    [
                      { id: 'split', label: 'Tudo' },
                      { id: 'fields', label: 'Só Campos' },
                      { id: 'preview', label: 'Só PDF' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setEmbeddedView(mode.id)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        embeddedView === mode.id
                          ? 'bg-white text-teal-800 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              )}

              {activeTemplate && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCustomizeTemplateBoxes}
                  className="h-8 text-[11px] px-2 border-slate-200 text-slate-700 hover:bg-slate-100"
                  title="Ajustar posição das caixas neste PDF"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 mr-1 text-teal-600" />
                  Caixas
                </Button>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (isManagingTemplates && templatesPanelTab === 'meus') {
                    setIsManagingTemplates(false);
                  } else {
                    setTemplatesPanelTab('meus');
                    setIsManagingTemplates(true);
                  }
                }}
                className={`h-8 text-[11px] px-2 border-slate-200 ${
                  isManagingTemplates
                    ? 'bg-teal-50 text-teal-800 border-teal-300'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FolderKanban className="w-3.5 h-3.5 mr-1 text-teal-600" />
                Moldes ({templates.length})
              </Button>

              <Button
                size="sm"
                onClick={() => navigate('/formularios/novo')}
                className="h-8 text-[11px] px-2.5 bg-teal-600 hover:bg-teal-700 text-white"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                + PDF
              </Button>
            </div>
          </div>
        ) : (
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {activeTemplate ? activeTemplate.name : 'Central de Formulários'}
            </h1>
            <p className="text-slate-500 text-xs mt-0.5">
              Preenchimento inteligente sobre o PDF original com visualização nativa em tempo real.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {activeTemplate && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleCustomizeTemplateBoxes}
                className="text-xs border-slate-200 text-slate-700 hover:bg-slate-100"
                title="Abrir editor visual para mover, redimensionar ou adicionar caixas neste PDF"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 mr-1.5 text-teal-600" />
                Ajustar Caixas no PDF
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (isManagingTemplates && templatesPanelTab === 'comunitigas') {
                  setIsManagingTemplates(false);
                } else {
                  setTemplatesPanelTab('comunitigas');
                  setIsManagingTemplates(true);
                }
              }}
              className={`text-xs border-slate-200 ${
                isManagingTemplates && templatesPanelTab === 'comunitigas'
                  ? 'bg-teal-50 text-teal-800 border-teal-300'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5 mr-1.5 text-teal-600" />
              Documentos da Comunitigas ({communityTemplates.length})
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (isManagingTemplates && templatesPanelTab === 'meus') {
                  setIsManagingTemplates(false);
                } else {
                  setTemplatesPanelTab('meus');
                  setIsManagingTemplates(true);
                }
              }}
              className={`text-xs border-slate-200 ${
                isManagingTemplates && templatesPanelTab === 'meus'
                  ? 'bg-teal-50 text-teal-800 border-teal-300'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5 mr-1.5 text-teal-600" />
              Gerenciar Moldes ({templates.length})
            </Button>
            <Button
              size="sm"
              onClick={() => navigate('/formularios/novo')}
              className="text-xs bg-teal-600 hover:bg-teal-700 text-white"
            >
              <Plus className="w-3.5 h-3.5 mr-1.5" />
              Importar Novo PDF
            </Button>
          </div>
        </div>
        )}

        {/* Painel Unificado: Meus Moldes PDF & Documentos da Comunitigas */}
        {isManagingTemplates && (
          <Card className="border-teal-200 bg-slate-50/70 shadow-2xs">
            <CardContent className="p-4 space-y-3">
              {/* Abas do Painel */}
              <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setTemplatesPanelTab('meus')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      templatesPanelTab === 'meus'
                        ? 'bg-teal-700 text-white shadow-2xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <FolderKanban className="w-3.5 h-3.5" />
                    Meus Formulários ({templates.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTemplatesPanelTab('comunitigas')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      templatesPanelTab === 'comunitigas'
                        ? 'bg-teal-700 text-white shadow-2xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    Documentos da Comunitigas ({communityTemplates.length})
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {templatesPanelTab === 'meus' && templates.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        clearAllTemplates();
                        handleSwitchTemplate('');
                        toast('Todos os moldes salvos foram removidos.', 'info');
                      }}
                      className="h-7 text-xs text-red-600 border-red-200 hover:bg-red-50 bg-white"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" /> Limpar Todos
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsManagingTemplates(false)}
                    className="h-7 text-xs text-slate-500"
                  >
                    <X className="w-3.5 h-3.5 mr-1" /> Fechar
                  </Button>
                </div>
              </div>

              {templatesPanelTab === 'meus' ? (
                <>
                  <p className="text-xs text-slate-500">
                    Os formulários oficiais (@pdrtorres) já vêm incluídos automaticamente. Você pode selecionar qualquer molde para preencher, ajustar caixas ou compartilhar seus formulários na aba <strong>Documentos da Comunitigas</strong>.
                  </p>

                  {templates.length === 0 ? (
                    <div className="p-4 rounded-lg bg-white border border-slate-200 text-center text-xs text-slate-500">
                      Nenhum molde PDF na sua lista. Clique em <strong>Importar Novo PDF</strong> acima ou adicione moldes prontos na aba{' '}
                      <button
                        type="button"
                        onClick={() => setTemplatesPanelTab('comunitigas')}
                        className="text-teal-700 font-semibold underline"
                      >
                        Documentos da Comunitigas
                      </button>
                      .
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {templates.map((t) => {
                        const isOfficial = Boolean(t.isOfficial || isOfficialTemplateOwner(t.ownerId));
                        return (
                          <div
                            key={t.id}
                            onClick={() => {
                              handleSwitchTemplate(t.id);
                            }}
                            className={`p-3 rounded-lg border bg-white cursor-pointer transition-all flex flex-col justify-between gap-2 ${
                              formType === t.id
                                ? 'border-teal-500 ring-1 ring-teal-500/30'
                                : 'border-slate-200 hover:border-teal-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              {editingTplId === t.id ? (
                                <input
                                  autoFocus
                                  value={editingTplName}
                                  onChange={(e) => setEditingTplName(e.target.value)}
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.stopPropagation();
                                      if (editingTplName.trim()) {
                                        renameTemplate(t.id, editingTplName.trim());
                                      }
                                      setEditingTplId(null);
                                    } else if (e.key === 'Escape') {
                                      e.stopPropagation();
                                      setEditingTplId(null);
                                    }
                                  }}
                                  onBlur={() => {
                                    if (editingTplName.trim()) {
                                      renameTemplate(t.id, editingTplName.trim());
                                    }
                                    setEditingTplId(null);
                                  }}
                                  className="w-full text-xs font-semibold text-slate-900 border-b border-teal-500 focus:outline-none bg-transparent"
                                />
                              ) : (
                                <div className="min-w-0 flex-1">
                                  <span className="text-xs font-semibold text-slate-900 truncate block">
                                    {t.name}
                                  </span>
                                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                    {isOfficial ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                                        <ShieldCheck className="w-3 h-3 text-teal-600" />
                                        Oficial · pdrtorres
                                      </span>
                                    ) : t.isCommunity ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700">
                                        <Users className="w-3 h-3 text-teal-600" />
                                        Na Comunitigas
                                      </span>
                                    ) : null}
                                  </div>
                                </div>
                              )}
                              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await publishToCommunity(t, currentUser?.name || currentUser?.id);
                                    toast(`"${t.name}" compartilhado em Documentos da Comunitigas!`, 'success');
                                  }}
                                  className="px-1.5 py-0.5 text-[11px] font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded flex items-center gap-1"
                                  title="Compartilhar este formulário na aba Documentos da Comunitigas para toda a turma"
                                >
                                  <Share2 className="w-3 h-3" />
                                  Comunitigas
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate('/formularios/novo', { state: { editTemplateId: t.id } })
                                  }
                                  className="px-1.5 py-0.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded"
                                  title="Ajustar caixas e campos no PDF"
                                >
                                  Editar Caixas
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTplId(t.id);
                                    setEditingTplName(t.name);
                                  }}
                                  className="p-1 text-slate-400 hover:text-teal-600"
                                  title="Renomear molde"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteTemplate(t.id);
                                    toast(`"${t.name}" removido dos seus formulários.`, 'info');
                                  }}
                                  className="p-1 text-slate-400 hover:text-red-600"
                                  title="Remover molde"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {t.pages.length} pág. · {t.fields.length} campo(s) mapeado(s)
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : (
                /* ABA: DOCUMENTOS DA COMUNITIGAS */
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap bg-white border border-teal-200/80 rounded-lg p-3">
                    <div className="space-y-0.5">
                      <h3 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-teal-600" />
                        Documentos da Comunitigas — Repositório Colaborativo
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Aqui ficam os formulários oficiais do <strong>@pdrtorres</strong> e os documentos compartilhados pela comunidade. Qualquer usuário pode publicar um formulário criado ou adicionar os formulários abaixo aos seus próprios formulários.
                      </p>
                    </div>

                    {templates.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <select
                          value={selectedPublishId}
                          onChange={(e) => setSelectedPublishId(e.target.value)}
                          className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        >
                          <option value="">Escolher um dos meus formulários...</option>
                          {templates.map((ut) => (
                            <option key={ut.id} value={ut.id}>
                              {ut.name}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          type="button"
                          onClick={async () => {
                            const target = templates.find((ut) => ut.id === (selectedPublishId || templates[0]?.id));
                            if (!target) return;
                            await publishToCommunity(target, currentUser?.name || currentUser?.id);
                            setSelectedPublishId('');
                            toast(`"${target.name}" publicado em Documentos da Comunitigas!`, 'success');
                          }}
                          className="h-8 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                        >
                          <Share2 className="w-3.5 h-3.5 mr-1.5" />
                          Adicionar à Comunitigas
                        </Button>
                      </div>
                    )}
                  </div>

                  {communityTemplates.length === 0 ? (
                    <div className="p-4 rounded-lg bg-white border border-slate-200 text-center text-xs text-slate-500">
                      Nenhum documento publicado na Comunitigas ainda. Use o seletor acima ou clique em <strong>Comunitigas</strong> em qualquer um dos seus formulários para compartilhar com a turma!
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {communityTemplates.map((ct) => {
                        const isOfficial = Boolean(ct.isOfficial || isOfficialTemplateOwner(ct.ownerId));
                        const alreadyInMyForms = isTemplateInMyForms(ct);
                        const canRemoveFromComm =
                          !isOfficial &&
                          (ct.ownerId === currentUser?.id || isOfficialTemplateOwner(currentUser?.id));

                        return (
                          <div
                            key={ct.id}
                            className="p-3 rounded-lg border border-slate-200 hover:border-teal-300 bg-white transition-all flex flex-col justify-between gap-2.5"
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {ct.name}
                                </span>
                                {canRemoveFromComm && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await removeFromCommunity(ct);
                                      toast(`"${ct.name}" removido da Comunitigas.`, 'info');
                                    }}
                                    className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                                    title="Remover da Comunitigas"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isOfficial ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                                    <ShieldCheck className="w-3 h-3 text-teal-600" />
                                    Oficial · @pdrtorres
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700">
                                    <Users className="w-3 h-3 text-slate-500" />
                                    Por @{ct.ownerName || ct.ownerId || 'colega'}
                                  </span>
                                )}
                                <span className="text-[11px] text-slate-400">
                                  {ct.pages.length} pág. · {ct.fields.length} campo(s)
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={async () => {
                                  const added = await addCommunityTemplateToMyForms(ct);
                                  handleSwitchTemplate(added.id);
                                  toast(`"${ct.name}" aberto para preenchimento!`, 'success');
                                }}
                                className="flex-1 px-2.5 py-1.5 rounded text-xs font-semibold bg-teal-600 hover:bg-teal-700 text-white transition-colors text-center"
                              >
                                Abrir e Preencher
                              </button>

                              {alreadyInMyForms ? (
                                <span className="px-2.5 py-1.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1 shrink-0">
                                  <Check className="w-3 h-3" />
                                  Nos Meus Formulários
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const added = await addCommunityTemplateToMyForms(ct);
                                    handleSwitchTemplate(added.id);
                                    toast(`"${ct.name}" adicionado aos seus formulários!`, 'success');
                                  }}
                                  className="px-2.5 py-1.5 rounded text-xs font-semibold bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 transition-colors flex items-center gap-1 shrink-0"
                                >
                                  <Plus className="w-3 h-3" />
                                  Adicionar aos Meus
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Form Switcher Pills (exibido em tela cheia ou modo expandido) */}
        {!isDualCompact && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1.5 pt-0.5">
            {templates.map((t) => (
              <button
                key={t.id}
                onClick={() => handleSwitchTemplate(t.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border flex items-center gap-1.5 ${
                  formType === t.id
                    ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                    : 'bg-teal-50/60 text-teal-900 border-teal-200 hover:bg-teal-100/70'
                }`}
              >
                <FileText className="w-3 h-3" />
                {t.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setTemplatesPanelTab('comunitigas');
                setIsManagingTemplates(true);
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors border border-dashed border-teal-400 text-teal-800 bg-white hover:bg-teal-50 flex items-center gap-1.5"
              title="Ver e adicionar formulários da Comunitigas"
            >
              <Users className="w-3.5 h-3.5 text-teal-600" />
              + Documentos da Comunitigas ({communityTemplates.length})
            </button>
          </div>
        )}
      </div>

      {/* Main Split-Screen / Adaptive Estúdio Workspace */}
      <div className={isDualCompact ? 'flex flex-col gap-3' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'}>
        {/* LEFT COLUMN: Form Controls, Saved Presets & AI Auto-Fill */}
        <div
          className={
            isDualCompact
              ? embeddedView === 'preview'
                ? 'hidden'
                : embeddedView === 'split'
                ? 'space-y-3 max-h-[38vh] overflow-y-auto pr-1 custom-scrollbar'
                : 'space-y-3'
              : 'lg:col-span-6 space-y-4 lg:max-h-[calc(100vh-185px)] lg:overflow-y-auto pr-1'
          }
        >
          {/* 1. Saved Fill Presets Bar (Matching Reference Image 3) */}
          <Card className="border-slate-200 shadow-2xs">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex-1 min-w-[180px]">
                  <select
                    value={selectedPresetId}
                    onChange={(e) => handleSelectPreset(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="">
                      Selecionar modelo ({formPresets.length} salvo{formPresets.length === 1 ? '' : 's'})
                    </option>
                    {formPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsSavingPreset((v) => !v)}
                  className="h-9 text-xs font-semibold text-teal-700 border-teal-300 bg-teal-50/50 hover:bg-teal-100/70"
                >
                  <BookmarkCheck className="w-3.5 h-3.5 mr-1.5" />
                  SALVAR MODELO
                </Button>

                {selectedPresetId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      deletePreset(selectedPresetId);
                      setSelectedPresetId('');
                      toast('Modelo removido.', 'info');
                    }}
                    className="h-9 text-xs text-red-600 border-red-200 hover:bg-red-50"
                    title="Excluir modelo selecionado"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleClearForm}
                  className="h-9 text-xs text-slate-600 border-slate-200 hover:bg-slate-100"
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                  LIMPAR
                </Button>
              </div>

              {isSavingPreset && (
                <div className="flex items-center gap-2 pt-2">
                  <Input
                    value={presetNameInput}
                    onChange={(e) => setPresetNameInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSavePreset()}
                    placeholder="Nome do modelo (ex: AIH Apendicectomia, Receita HAS...)"
                    className="h-8 text-xs flex-1"
                    autoFocus
                  />
                  <Button size="sm" onClick={handleSavePreset} className="h-8 text-xs bg-teal-600 text-white">
                    Confirmar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setIsSavingPreset(false)}
                    className="h-8 text-xs"
                  >
                    Cancelar
                  </Button>
                </div>
              )}

              <p className="text-[11px] text-slate-400">
                Salve este preenchimento como modelo e reutilize depois com 1 clique.
              </p>
            </CardContent>
          </Card>

          {/* 2. AI Auto-Fill Card ("Preencher automático" — Matching Reference Images 2 & 3) */}
          {showAiAutoFill && (
            <div className="rounded-xl border border-teal-300/80 bg-teal-50/50 p-4 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <span className="font-bold text-sm text-slate-900">Preencher automático</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-teal-700 font-medium">preenchimento inteligente por IA</span>
                  <button
                    type="button"
                    onClick={() => setShowAiAutoFill(false)}
                    className="text-slate-400 hover:text-slate-600"
                    title="Minimizar preenchimento automático"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-600">
                Cole o contexto (prontuário ou resumo do caso) ou cole/anexe um print da tela de cadastro e os campos deste formulário se preenchem sozinhos.
              </p>

              <Textarea
                value={aiContextText}
                onChange={(e) => setAiContextText(e.target.value)}
                onPaste={handleAiPaste}
                placeholder="Cole aqui a evolução/prontuário do paciente ou dê Ctrl+V em um print da tela de cadastro do hospital..."
                className="min-h-[68px] text-xs bg-white border-teal-200 focus-visible:ring-teal-500"
              />

              {aiScreenshot && (
                <div className="flex items-center justify-between bg-white border border-teal-200 rounded-lg px-3 py-1.5 text-xs">
                  <span className="text-teal-800 font-medium truncate">
                    Imagem anexada: {aiScreenshot.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAiScreenshot(null)}
                    className="text-slate-400 hover:text-red-600 ml-2"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    ref={aiImageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleScreenshotFile(f);
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => aiImageInputRef.current?.click()}
                    className="h-8 text-xs bg-white border-teal-200 text-teal-800 hover:bg-teal-100/50"
                  >
                    <ImagePlus className="w-3.5 h-3.5 mr-1.5" />
                    Anexar Print
                  </Button>
                  {activeTab.anamnese.trim() && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setAiContextText(activeTab.anamnese)}
                      className="h-8 text-xs bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                    >
                      Usar Anamnese da Aba
                    </Button>
                  )}
                </div>

                <Button
                  type="button"
                  size="sm"
                  onClick={handleRunAiAutoFill}
                  disabled={isAutoFilling}
                  className="h-8 text-xs bg-teal-600 hover:bg-teal-700 text-white font-semibold px-4"
                >
                  {isAutoFilling ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Preenchendo campos...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 mr-1.5" /> Preencher Formulário com IA
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {!showAiAutoFill && (
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setShowAiAutoFill(true)}
                className="text-xs text-teal-700 font-medium hover:underline flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" /> Preencher com IA a partir de prontuário ou print (opcional)
              </button>
            </div>
          )}

          {/* 3. Dynamic Form Fields List (Matching Reference Images 1, 2 & 3) */}
          <Card className="border-slate-200 shadow-2xs">
            <CardContent className="p-5 space-y-6">
              {isLoadingTemplate ? (
                <div className="py-12 flex items-center justify-center text-slate-400 gap-2 text-sm">
                  <Loader2 className="w-5 h-5 animate-spin" /> Carregando estrutura do formulário...
                </div>
              ) : !activeTemplate ? (
                <div className="py-12 px-4 flex flex-col items-center text-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center">
                    <FileText className="w-6 h-6" />
                  </div>
                  <div className="space-y-1 max-w-md">
                    <h3 className="text-base font-bold text-slate-900">
                      Nenhuma receita ou formulário cadastrado ainda
                    </h3>
                    <p className="text-xs text-slate-500">
                      A central foi limpa. Clique abaixo para enviar o PDF oficial da sua receita, atestado, pedido de exames, AIH ou APAC e mapear os campos.
                    </p>
                  </div>
                  <Button
                    onClick={() => navigate('/formularios/novo')}
                    className="mt-1 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold"
                  >
                    <Plus className="w-4 h-4 mr-1.5" />
                    Importar Novo PDF Oficial
                  </Button>
                </div>
              ) : (
                fieldGroups.map((group) => {
                  const field = group.primaryField;
                  const groupFields = group.fields;
                  const currentVal =
                    groupFields.map((f) => templateValues[f.id]).find((v) => v !== undefined && v !== '') || '';
                  const currentPt = fieldFontSizes[field.id] ?? field.fontSize ?? 10;
                  const isPresc = isPrescriptionField(field, activeTemplate);
                  const isDate = isDateField(field);
                  const isBirthDate = isDate && group.label.toLowerCase().includes('nascimento');
                  const defaultFieldPt = isDate && !isBirthDate ? 12.06 : 10;
                  const effectivePt = fieldFontSizes[field.id] ?? field.fontSize ?? defaultFieldPt;
                  const currentAlign: VerticalAlignMode =
                    fieldAlignments[field.id] ||
                    (field.slashDateSlots || field.combCells || field.combCellX ? 'middle' : 'bottom');
                  const isExamList = isRequestedExamsField(field, activeTemplate);
                  const isSexoField =
                    group.label.toLowerCase().includes('sexo') && field.type !== 'checkbox';
                  const smartRole = field.type === 'text' ? detectAihSmartFieldRole(group.label) : null;
                  const activeCidPrincipal =
                    smartRole === 'procedimento_nome' || smartRole === 'procedimento_codigo'
                      ? getValueByRole('cid_principal')
                      : '';

                  return (
                    <div key={group.key} className="space-y-2.5">
                      {/* Field Header Row with Label + Multi-Via Badge + Per-Field Font Stepper (- 12.06 + pt) + Alignment Selector */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Label className="text-[11px] font-bold tracking-[0.14em] uppercase text-slate-500">
                            {group.label}
                            {field.required && <span className="text-red-500 ml-1">*</span>}
                          </Label>
                          {groupFields.length > 1 && (
                            <span
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-teal-50 text-teal-700 border border-teal-200"
                              title="Ao preencher este campo, o texto é inserido automaticamente nas duas vias do documento"
                            >
                              Preenche nas {groupFields.length} vias
                            </span>
                          )}
                        </div>

                        {field.type !== 'checkbox' && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="flex items-center border border-slate-200 rounded-full bg-white h-8 px-2.5 gap-2 shadow-2xs">
                              <button
                                type="button"
                                onClick={() => adjustGroupFontSize(groupFields, -0.5, field.fontSize || defaultFieldPt)}
                                className="text-slate-500 hover:text-slate-900 font-bold text-xs px-1 transition-colors"
                                title="Diminuir tamanho da fonte deste campo"
                              >
                                −
                              </button>
                              <span className="text-xs font-bold font-mono tabular-nums text-slate-800 min-w-[34px] text-center">
                                {effectivePt}
                              </span>
                              <button
                                type="button"
                                onClick={() => adjustGroupFontSize(groupFields, 0.5, field.fontSize || defaultFieldPt)}
                                className="text-slate-500 hover:text-slate-900 font-bold text-xs px-1 transition-colors"
                                title="Aumentar tamanho da fonte deste campo"
                              >
                                +
                              </button>
                              <span className="text-[11px] text-slate-400">pt</span>
                            </div>

                            <div
                              className="relative flex items-center border border-slate-200 rounded-full bg-white h-8 px-2.5 shadow-2xs"
                              title="Alinhamento vertical do texto dentro da caixa do PDF"
                            >
                              <select
                                value={currentAlign}
                                onChange={(e) =>
                                  setGroupAlignment(groupFields, e.target.value as VerticalAlignMode)
                                }
                                className="appearance-none bg-transparent pr-4 pl-0.5 text-[11px] font-semibold text-slate-700 focus:outline-none cursor-pointer"
                              >
                                <option value="bottom">▼</option>
                                <option value="middle">•</option>
                                <option value="top">▲</option>
                              </select>
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500 pointer-events-none absolute right-2" />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* A. Standardized Prescription Block (Reference Image 1) */}
                      {isPresc ? (
                        <div className="space-y-3">
                          <div className="inline-flex items-center p-1 rounded-full bg-slate-100 border border-slate-200">
                            <button
                              type="button"
                              onClick={() => setPrescricaoMode('formulario')}
                              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all ${
                                prescricaoMode === 'formulario'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              Formulário
                            </button>
                            <button
                              type="button"
                              onClick={() => setPrescricaoMode('livre')}
                              className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all ${
                                prescricaoMode === 'livre'
                                  ? 'bg-white text-slate-900 shadow-xs'
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              Texto Livre
                            </button>
                          </div>

                          {prescricaoMode === 'livre' ? (
                            <Textarea
                              value={currentVal}
                              onChange={(e) => setGroupValue(groupFields, e.target.value)}
                              placeholder="Digite a prescrição livremente..."
                              className="min-h-[180px] text-sm rounded-xl border-slate-200"
                            />
                          ) : (
                            <div className="space-y-3">
                              <datalist id="quantidade-suggestions">
                                {QUANTIDADE_SUGGESTIONS.map((q) => (
                                  <option key={q} value={q} />
                                ))}
                              </datalist>

                              {medications.map((med, index) => (
                                <div
                                  key={med.id}
                                  className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/90 space-y-3 relative"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-semibold text-slate-400">
                                      Medicamento #{index + 1}
                                    </span>
                                    {medications.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMedications((prev) => prev.filter((m) => m.id !== med.id))
                                        }
                                        className="text-slate-400 hover:text-red-600 p-1"
                                        title="Remover medicamento"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className="space-y-1">
                                      <Label className="text-xs text-slate-600">Via:</Label>
                                      <select
                                        value={med.via}
                                        onChange={(e) => {
                                          const next = [...medications];
                                          next[index] = { ...next[index], via: e.target.value };
                                          setMedications(next);
                                        }}
                                        className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                                      >
                                        <option value="Oral">Oral</option>
                                        <option value="Sublingual">Sublingual</option>
                                        <option value="Intravenosa">Intravenosa</option>
                                        <option value="Intramuscular">Intramuscular</option>
                                        <option value="Subcutânea">Subcutânea</option>
                                        <option value="Tópica">Tópica</option>
                                        <option value="Inalatória">Inalatória</option>
                                        <option value="Nasal">Nasal</option>
                                        <option value="Oftálmica">Oftálmica</option>
                                        <option value="Intravaginal">Intravaginal</option>
                                        <option value="SNG / Oral">SNG / Oral</option>
                                        <option value="Uso Interno">Uso Interno</option>
                                        <option value="Uso Externo">Uso Externo</option>
                                        {![
                                          'Oral',
                                          'Sublingual',
                                          'Intravenosa',
                                          'Intramuscular',
                                          'Subcutânea',
                                          'Tópica',
                                          'Inalatória',
                                          'Nasal',
                                          'Oftálmica',
                                          'Intravaginal',
                                          'SNG / Oral',
                                          'Uso Interno',
                                          'Uso Externo',
                                        ].includes(med.via) && <option value={med.via}>{med.via}</option>}
                                      </select>
                                    </div>

                                    <div className="sm:col-span-2 space-y-1">
                                      <Label className="text-xs text-slate-600">Quantidade:</Label>
                                      <Input
                                        list="quantidade-suggestions"
                                        value={med.quantidade}
                                        onChange={(e) => {
                                          const next = [...medications];
                                          next[index] = { ...next[index], quantidade: e.target.value };
                                          setMedications(next);
                                        }}
                                        placeholder="CONTÍNUO, 1 CAIXA, 30 COMPRIMIDOS..."
                                        className="h-10 rounded-xl bg-white border-slate-200 text-sm"
                                      />
                                    </div>
                                  </div>

                                  <div className="space-y-1">
                                    <Label className="text-xs text-slate-600">Item (nome + dose):</Label>
                                    <Input
                                      value={med.item}
                                      onChange={(e) => {
                                        const next = [...medications];
                                        next[index] = { ...next[index], item: e.target.value };
                                        setMedications(next);
                                      }}
                                      placeholder="EX: ENALAPRIL 10MG"
                                      className="h-10 rounded-xl bg-white border-slate-200 text-sm"
                                    />
                                  </div>

                                  <div className="space-y-1">
                                    <Label className="text-xs text-slate-600">
                                      Forma de Utilização/Posologia:
                                    </Label>
                                    <Input
                                      value={med.posologia}
                                      onChange={(e) => {
                                        const next = [...medications];
                                        next[index] = { ...next[index], posologia: e.target.value };
                                        setMedications(next);
                                      }}
                                      placeholder="EX: 1.0.1 OU TOMAR 1 COMPRIMIDO DE 12/12H"
                                      className="h-10 rounded-xl bg-white border-slate-200 text-sm"
                                    />
                                    <p className="text-[11px] text-slate-400 pt-0.5">
                                      Enter pula linha · cada linha vira um tópico na receita
                                    </p>
                                  </div>
                                </div>
                              ))}

                              <Button
                                type="button"
                                variant="outline"
                                onClick={() =>
                                  setMedications((prev) => [
                                    ...prev,
                                    {
                                      id: `${Date.now()}`,
                                      via: 'Oral',
                                      quantidade: 'CONTÍNUO',
                                      item: '',
                                      posologia: '',
                                    },
                                  ])
                                }
                                className="rounded-xl text-indigo-600 border-indigo-200 hover:bg-indigo-50/60 text-xs font-semibold"
                              >
                                <Plus className="w-4 h-4 mr-1.5" /> Adicionar medicamento
                              </Button>

                              <p className="text-xs text-slate-400 pt-1">
                                Preencha os campos · a formatação para o PDF é automática
                              </p>
                            </div>
                          )}
                        </div>
                      ) : isDate ? (
                        /* B. Date Field with "DD/MM/AAAA", "Hoje" Quick Button & Calendar Picker (Matching Screenshot) */
                        <div className="relative flex items-center">
                          <Input
                            value={currentVal}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const nextVal = /^\d[\d/]*$/.test(raw) ? maskDateBrInput(raw) : raw;
                              setGroupValue(groupFields, nextVal);
                            }}
                            placeholder="DD/MM/AAAA"
                            className="h-12 rounded-2xl border-slate-200 bg-white pl-4 pr-28 text-sm text-slate-800 placeholder:text-slate-300"
                          />
                          <div className="absolute right-3 flex items-center gap-2">
                            {!isBirthDate && (
                              <button
                                type="button"
                                onClick={() => setGroupValue(groupFields, todayBr())}
                                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200/80 border border-slate-200/80 text-slate-700 text-xs font-semibold transition-colors"
                                title="Preencher com a data de hoje"
                              >
                                Hoje
                              </button>
                            )}
                            <label
                              className="relative p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer flex items-center justify-center"
                              title="Selecionar data no calendário"
                            >
                              <Calendar className="w-4 h-4 pointer-events-none" />
                              <input
                                type="date"
                                value={brDateToIso(currentVal)}
                                onChange={(e) => {
                                  if (e.target.value) {
                                    setGroupValue(groupFields, formatDateBr(e.target.value));
                                  }
                                }}
                                onClick={(e) => {
                                  try {
                                    (e.currentTarget as any).showPicker?.();
                                  } catch {
                                    // fallback to native click
                                  }
                                }}
                                className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                              />
                            </label>
                          </div>
                        </div>
                      ) : isSexoField ? (
                        /* C. Sexo Quick Toggle Buttons (Reference Image 3) */
                        <div className="flex items-center gap-2">
                          {['MASCULINO', 'FEMININO'].map((sx) => (
                            <button
                              key={sx}
                              type="button"
                              onClick={() => setGroupValue(groupFields, sx)}
                              className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-all ${
                                currentVal.toUpperCase() === sx || currentVal.toUpperCase() === sx[0]
                                  ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {sx}
                            </button>
                          ))}
                          <Input
                            value={currentVal}
                            onChange={(e) => setGroupValue(groupFields, e.target.value)}
                            placeholder="Ou digite..."
                            className="h-9 rounded-xl border-slate-200 text-xs flex-1"
                          />
                        </div>
                      ) : field.type === 'checkbox' ? (
                        /* D. Checkbox Field */
                        <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none py-1">
                          <input
                            type="checkbox"
                            checked={currentVal === 'true'}
                            onChange={(e) => setGroupValue(groupFields, e.target.checked ? 'true' : '')}
                            className="w-4 h-4 rounded accent-teal-600"
                          />
                          <span>Marcar opção com "X" no documento</span>
                        </label>
                      ) : isExamList ? (
                        /* E. Requested Exams Field with Shortcut Pills & Clickable Categorized List */
                        <ExamSelectorBlock
                          value={currentVal}
                          onChange={(val) => setGroupValue(groupFields, val)}
                        />
                      ) : field.type === 'textarea' ? (
                        /* F. Multi-line Textarea */
                        <Textarea
                          value={currentVal}
                          onChange={(e) => setGroupValue(groupFields, e.target.value)}
                          placeholder={group.label}
                          className="min-h-[96px] rounded-xl border-slate-200 text-sm"
                        />
                      ) : smartRole === 'cnes_solicitante_nome' || smartRole === 'cnes_solicitante_cod' ? (
                        /* G1. Estabelecimento / CNES Solicitante (DATASUS CNES) */
                        <div className="space-y-1.5">
                          <SusAutocompleteInput
                            kind="cnes"
                            value={currentVal}
                            onChange={(val) => setGroupValue(groupFields, val)}
                            placeholder="Busca por CNES, nome ou município..."
                            onSelectCnes={(item) => {
                              setFieldsByRole({
                                cnes_solicitante_nome: item.nome,
                                cnes_solicitante_cod: item.cnes,
                              });
                              toast(`Estabelecimento preenchido: ${item.nome} (CNES ${item.cnes})`, 'success');
                            }}
                          />
                          {smartRole === 'cnes_solicitante_nome' && (
                            <p className="text-[11px] text-slate-400 pl-2">
                              Selecionar o hospital preenche automaticamente o Nome (1) e o CNES (2).
                            </p>
                          )}
                        </div>
                      ) : smartRole === 'cnes_executante_nome' || smartRole === 'cnes_executante_cod' ? (
                        /* G2. Estabelecimento / CNES Executante (DATASUS CNES + 1-click Copy from Solicitante) */
                        <div className="space-y-1.5">
                          <SusAutocompleteInput
                            kind="cnes"
                            value={currentVal}
                            onChange={(val) => setGroupValue(groupFields, val)}
                            placeholder="Busca por CNES, nome ou município..."
                            onSelectCnes={(item) => {
                              setFieldsByRole({
                                cnes_executante_nome: item.nome,
                                cnes_executante_cod: item.cnes,
                              });
                              toast(`Executante preenchido: ${item.nome} (CNES ${item.cnes})`, 'success');
                            }}
                          />
                          {smartRole === 'cnes_executante_nome' &&
                            (getValueByRole('cnes_solicitante_nome') || getValueByRole('cnes_solicitante_cod')) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFieldsByRole({
                                    cnes_executante_nome: getValueByRole('cnes_solicitante_nome'),
                                    cnes_executante_cod: getValueByRole('cnes_solicitante_cod'),
                                  });
                                  toast('Copiado estabelecimento e CNES do Solicitante!', 'success');
                                }}
                                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-700 hover:text-teal-900 bg-teal-50 hover:bg-teal-100/80 border border-teal-200 px-2.5 py-1 rounded-full transition-colors"
                              >
                                <Copy className="w-3 h-3" />
                                Usar mesmo estabelecimento do Solicitante (1 e 2)
                              </button>
                            )}
                        </div>
                      ) : smartRole === 'municipio' ? (
                        /* G3. Município IBGE -> auto-fills Município (16) + Cód. IBGE (17) + UF (18) */
                        <div className="space-y-1.5">
                          <SusAutocompleteInput
                            kind="municipio"
                            value={currentVal}
                            onChange={(val) => setGroupValue(groupFields, val)}
                            placeholder="Busque o município (ex: Goiânia) ou código IBGE..."
                            onSelectMunicipio={(item) => {
                              setFieldsByRole({
                                municipio: item.nome.toUpperCase(),
                                ibge: item.ibge7,
                                uf: item.uf.toUpperCase(),
                              });
                              toast(`${item.nome}/${item.uf} · IBGE ${item.ibge7} preenchido!`, 'success');
                            }}
                          />
                          <p className="text-[11px] text-slate-400 pl-2">
                            Ao selecionar, preenche automaticamente Município, Código IBGE e UF.
                          </p>
                        </div>
                      ) : smartRole === 'cep' ? (
                        /* G4. CEP with instant ViaCEP lookup */
                        <div className="relative flex items-center">
                          <Input
                            value={currentVal}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
                              const masked =
                                digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
                              setGroupValue(groupFields, masked);
                              if (digits.length === 8) {
                                handleCepLookup(digits);
                              }
                            }}
                            placeholder="00000-000"
                            className="h-11 rounded-full border-slate-200 bg-white pl-4 pr-28 text-sm font-mono tabular-nums"
                          />
                          <button
                            type="button"
                            disabled={isLookingUpCep || currentVal.replace(/\D/g, '').length !== 8}
                            onClick={() => handleCepLookup(currentVal)}
                            className="absolute right-2 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-teal-50 border border-slate-200 text-xs font-semibold text-slate-700 hover:text-teal-800 disabled:opacity-40 transition-colors"
                          >
                            {isLookingUpCep ? 'Buscando...' : 'Buscar CEP'}
                          </button>
                        </div>
                      ) : smartRole === 'cid_principal' ||
                        smartRole === 'cid_secundario' ||
                        smartRole === 'cid_associadas' ? (
                        /* G5. CID-10 Oficial DATASUS (busca por código ou doença) */
                        <div className="space-y-1.5">
                          <SusAutocompleteInput
                            kind="cid10"
                            value={currentVal}
                            onChange={(val) => setGroupValue(groupFields, val)}
                            placeholder="Busca por CID-10 ou diagnóstico..."
                            onSelectCid={(item) => {
                              setGroupValue(groupFields, item.code);
                              if (smartRole === 'cid_principal') {
                                setFieldsByRole(
                                  { diagnostico_inicial: item.description },
                                  { onlyIfEmpty: ['diagnostico_inicial'] }
                                );
                              }
                              toast(`CID-10 ${item.code} — ${item.description}`, 'success');
                            }}
                          />
                          {smartRole === 'cid_principal' && (
                            <p className="text-[11px] text-slate-400 pl-2">
                              Digite o CID (ex: J18.9) ou a doença (ex: pneumonia) — sugere os procedimentos SIGTAP compatíveis abaixo.
                            </p>
                          )}
                        </div>
                      ) : smartRole === 'procedimento_nome' || smartRole === 'procedimento_codigo' ? (
                        /* G6. Procedimento SUS — Tabela Oficial SIGTAP (busca por nome ou código) */
                        <div className="space-y-1.5">
                          <SusAutocompleteInput
                            kind="sigtap"
                            value={currentVal}
                            relatedCidCode={activeCidPrincipal}
                            onChange={(val) => setGroupValue(groupFields, val)}
                            placeholder="Busque pelo nome do procedimento ou código SIGTAP..."
                            onSelectSigtap={(item) => {
                              setFieldsByRole({
                                procedimento_nome: item.name,
                                procedimento_codigo: item.formattedCode,
                              });
                              toast(`SIGTAP ${item.formattedCode} — ${item.name}`, 'success');
                            }}
                          />
                          {smartRole === 'procedimento_nome' && (
                            <p className="text-[11px] text-slate-400 pl-2">
                              Tabela SIGTAP oficial (DATASUS): preenche Descrição (27) e Código nos 10 quadradinhos (28).
                            </p>
                          )}
                        </div>
                      ) : smartRole === 'clinica' || smartRole === 'carater' || smartRole === 'raca_cor' ? (
                        /* G7. Official SUS Selectors (Clínica, Caráter da Internação, Raça/Cor) */
                        <div className="flex flex-col sm:flex-row gap-2">
                          <select
                            value={currentVal}
                            onChange={(e) => setGroupValue(groupFields, e.target.value)}
                            className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-teal-500 flex-1"
                          >
                            <option value="">Selecionar padrão SUS...</option>
                            {(smartRole === 'clinica'
                              ? SUS_CLINICAS
                              : smartRole === 'carater'
                              ? SUS_CARATER_INTERNACAO
                              : SUS_RACA_COR
                            ).map((opt) => (
                              <option key={opt.code} value={opt.label}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <Input
                            value={currentVal}
                            onChange={(e) => setGroupValue(groupFields, e.target.value)}
                            placeholder="Ou digite..."
                            className="h-11 rounded-xl border-slate-200 text-sm sm:w-44"
                          />
                        </div>
                      ) : (
                        /* G. Standard Single-line Input */
                        <Input
                          value={currentVal}
                          onChange={(e) => setGroupValue(groupFields, e.target.value)}
                          placeholder={group.label}
                          className="h-11 rounded-xl border-slate-200 text-sm"
                        />
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* RIGHT COLUMN: Native Browser PDF Viewer */}
        <div
          className={
            isDualCompact
              ? embeddedView === 'fields'
                ? 'hidden'
                : 'space-y-2'
              : 'lg:col-span-6 sticky top-4 space-y-3'
          }
        >
          <div
            className={
              isDualCompact
                ? `rounded-2xl border border-[#E6E3DC] bg-white p-2.5 sm:p-3 shadow-xs flex flex-col ${
                    embeddedView === 'preview'
                      ? 'h-[calc(100vh-205px)] min-h-[600px]'
                      : 'h-[560px]'
                  }`
                : 'rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col h-[calc(100vh-185px)] min-h-[600px]'
            }
          >
            <div className={isDualCompact ? 'flex items-center justify-between gap-2 pb-1.5 flex-wrap' : 'flex items-center justify-between gap-2 pb-2.5 flex-wrap'}>
              <span className="text-[11px] sm:text-xs font-bold tracking-wider uppercase text-slate-600 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-teal-600" />
                {isDualCompact ? 'PRÉVIA DO DOCUMENTO' : 'PRÉVIA DO DOCUMENTO (PDF ORIGINAL + TEXTO)'}
              </span>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={handleCopyAllText}
                  className="px-2 py-1 rounded-lg text-[11px] sm:text-xs font-medium text-slate-600 hover:bg-slate-100 flex items-center gap-1 transition-colors"
                >
                  {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedText ? 'Copiado' : 'Copiar texto'}
                </button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => printTriggerRef.current?.()}
                  disabled={!activeTemplate || (!pdfBytes && !basePdfState)}
                  className="h-7 sm:h-8 text-[11px] sm:text-xs border-teal-200 text-teal-800 hover:bg-teal-50 font-semibold px-2.5"
                  title="Imprimir documento diretamente"
                >
                  <Printer className="w-3.5 h-3.5 mr-1 text-teal-600" />
                  Imprimir
                </Button>
                <Button
                  size="sm"
                  onClick={handleDownloadPdf}
                  disabled={isGeneratingPdf || !activeTemplate}
                  className="h-7 sm:h-8 text-[11px] sm:text-xs bg-teal-600 hover:bg-teal-700 text-white font-semibold px-2.5"
                >
                  {isGeneratingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 mr-1" />
                  )}
                  Baixar PDF
                </Button>
              </div>
            </div>

            {/* Half-Sheet Layout Bar for Receita Simples & Pedido de Exames */}
            {activeTemplate && isHalfSheetSingleViaTemplate(activeTemplate) && (
              <div className={isDualCompact ? 'mb-2 px-2.5 py-1.5 rounded-lg bg-teal-50/70 border border-teal-200/80 flex items-center justify-between gap-2 flex-wrap' : 'mb-2.5 px-3 py-2 rounded-xl bg-teal-50/70 border border-teal-200/80 flex items-center justify-between gap-2 flex-wrap'}>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-teal-900">
                  <Columns2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                  <span>{isDualCompact ? 'Meia Folha:' : 'Impressão em Meia Folha (padrão Controle Especial):'}</span>
                </div>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-white border border-teal-200 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => handleChangeHalfSheetMode('half_blank_form')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                      halfSheetMode === 'half_blank_form'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Imprime na metade esquerda e deixa a outra metade com o formulário em branco (sem preencher)"
                  >
                    {isDualCompact ? 'Molde 2ª' : '2ª metade: Molde em branco'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeHalfSheetMode('half_empty_white')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                      halfSheetMode === 'half_empty_white'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Imprime na metade esquerda e deixa a outra metade da folha toda em branco"
                  >
                    {isDualCompact ? 'Folha limpa' : '2ª metade: Folha limpa'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeHalfSheetMode('full_original')}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors ${
                      halfSheetMode === 'full_original'
                        ? 'bg-teal-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Manter página no tamanho A4 original inteiro"
                  >
                    A4 Inteira
                  </button>
                </div>
              </div>
            )}

            {/* Native-style PDF Viewer Container (never blocked inside iframes) */}
            <div className="flex-1 min-h-0 rounded-xl overflow-hidden bg-slate-800 border border-slate-700 relative">
              <PdfLiveViewer
                pdfBytes={pdfBytes}
                basePdfBytes={basePdfState?.bytes}
                baseCacheKey={basePdfState?.cacheKey}
                pageLayouts={basePdfState?.pageLayouts}
                liveOverlay={
                  activeTemplate
                    ? {
                        template: activeTemplate,
                        values: templateValues,
                        fieldFontSizes,
                        fieldAlignments,
                        halfSheetMode,
                      }
                    : null
                }
                onEnsurePdfBytes={ensureLatestPdfBytes}
                title={`${activeTemplate?.name || 'Documento'}.pdf`}
                onDownload={handleDownloadPdf}
                printTriggerRef={printTriggerRef}
                compact={isDualCompact}
              />
            </div>

            {!isDualCompact && (
              <div className="mt-3 rounded-xl bg-blue-50/90 border border-blue-200/80 px-4 py-2.5 text-xs text-blue-700 flex items-center justify-between gap-2">
                <span>
                  O PDF é gerado em tempo real mantendo o documento original e sobrepondo o texto. Clique em <strong>"Imprimir"</strong> ou <strong>"Baixar PDF"</strong> acima.
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

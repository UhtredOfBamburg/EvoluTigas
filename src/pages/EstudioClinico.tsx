import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input } from '@/components/ui';
import {
  FileText,
  ScanText,
  BookOpenCheck,
  Calculator,
  Maximize2,
  Minimize2,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Sparkles,
  Loader2,
  UserPlus,
  Users,
  CaseUpper,
  Type,
  WrapText,
  ClipboardPlus,
  Link2,
} from 'lucide-react';
import { cn, copyToClipboard } from '@/lib/utils';
import { usePatientTabs } from '@/contexts/PatientTabsContext';
import { useEnfermariaPatients } from '@/hooks/useEnfermariaPatients';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useAiGenerate } from '@/hooks/useAiGenerate';
import { useToast } from '@/hooks/useToast';
import { GoogleDocsConnector } from '@/components/GoogleDocsConnector';
import Formularios from '@/pages/Formularios';
import type { GoogleDocExtracted } from '@/lib/googleDocs';
import { lookupCep } from '@/lib/susData';

const preloadTranscritor = () => import('@/pages/TranscritorExames');
const preloadPrescricoes = () => import('@/pages/Prescricoes');
const preloadCalculadoras = () => import('@/pages/Calculadoras');

const TranscritorExames = lazy(preloadTranscritor);
const Prescricoes = lazy(preloadPrescricoes);
const Calculadoras = lazy(preloadCalculadoras);

type LeftMode = 'anamnese' | 'exames' | 'prescricoes' | 'calculadoras';
type ExpandSide = 'none' | 'left' | 'right';
type MobilePane = 'left' | 'right';

const HDA_SKELETON = `# HISTÓRIA CLÍNICA / EVOLUÇÃO
QP: 
HDA: Paciente refere 
HP / COMORBIDADES: 
MUC: 
ALERGIAS: Nega alergias medicamentosas conhecidas.
EF: BEG, LOTE, normocorado, hidratado, acianótico, anictérico, afebril.
- AR: MV+ bilateralmente, sem RA.
- ACV: RCR 2T, BNF, sem sopros.
- ABD: Plano/globoso, RHA+, indolor, sem visceromegalias ou irritação peritoneal.
HD: 
CD: 
1) `;

export default function EstudioClinico() {
  const {
    activeTab,
    addTab,
    updateActivePatient,
    appendToAnamnese,
  } = usePatientTabs();
  const { patients } = useEnfermariaPatients();
  const [ambulatorioPacientes] = useLocalStorage<any[]>('evolutigas_ambulatorio_pacientes_v1', []);
  const { generate, loading: isAiBusy } = useAiGenerate();
  const { toast } = useToast();

  const [leftMode, setLeftMode] = useState<LeftMode>('anamnese');
  const [expandSide, setExpandSide] = useState<ExpandSide>('none');
  const [mobilePane, setMobilePane] = useState<MobilePane>('left');
  const [showMoreDemographics, setShowMoreDemographics] = useState(false);
  const [showPullPatient, setShowPullPatient] = useState(false);
  const [showGoogleDocs, setShowGoogleDocs] = useState(false);
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState('');
  const [copiedAnamnese, setCopiedAnamnese] = useState(false);
  const [isFetchingCep, setIsFetchingCep] = useState(false);
  const [anamneseDraft, setAnamneseDraft] = useState<string>(activeTab.anamnese || '');

  const anamneseRef = useRef<HTMLTextAreaElement>(null);
  const anamneseSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeTabIdRef = useRef<string>(activeTab.id);

  // Sync draft when switching patient tabs or when external features (Exam Reader / Docs) update anamnese
  useEffect(() => {
    if (anamneseSyncTimerRef.current) {
      clearTimeout(anamneseSyncTimerRef.current);
      anamneseSyncTimerRef.current = null;
    }
    activeTabIdRef.current = activeTab.id;
    setAnamneseDraft(activeTab.anamnese || '');
  }, [activeTab.id, activeTab.anamnese]);

  const handleAnamneseChange = (nextVal: string) => {
    setAnamneseDraft(nextVal);
    if (anamneseSyncTimerRef.current) clearTimeout(anamneseSyncTimerRef.current);
    const targetTabId = activeTab.id;
    anamneseSyncTimerRef.current = setTimeout(() => {
      anamneseSyncTimerRef.current = null;
      if (activeTabIdRef.current === targetTabId) {
        updateActivePatient({ anamnese: nextVal });
      }
    }, 220);
  };

  const flushAnamneseImmediate = (overrideText?: string) => {
    if (anamneseSyncTimerRef.current) {
      clearTimeout(anamneseSyncTimerRef.current);
      anamneseSyncTimerRef.current = null;
    }
    const textToSave = overrideText !== undefined ? overrideText : anamneseDraft;
    if (textToSave !== activeTab.anamnese) {
      updateActivePatient({ anamnese: textToSave });
    }
  };

  const examCount = useMemo(
    () => activeTab.examMessages.filter((m) => m.role === 'assistant').length,
    [activeTab.examMessages]
  );

  const internados = useMemo(
    () => patients.filter((p) => p.status === 'internado'),
    [patients]
  );

  const ambAtivos = useMemo(
    () => (Array.isArray(ambulatorioPacientes) ? ambulatorioPacientes.filter((p) => !p.archived) : []),
    [ambulatorioPacientes]
  );

  const applyTransformToAnamnese = (transformFn: (s: string) => string, successLabel: string) => {
    const el = anamneseRef.current;
    const current = anamneseDraft || '';
    if (!current.trim()) {
      toast('Digite ou cole um texto na anamnese primeiro.', 'info');
      return;
    }

    if (el && typeof el.selectionStart === 'number' && el.selectionStart !== el.selectionEnd) {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const selected = current.slice(start, end);
      const replaced = transformFn(selected);
      const updated = current.slice(0, start) + replaced + current.slice(end);
      setAnamneseDraft(updated);
      flushAnamneseImmediate(updated);
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start, start + replaced.length);
      });
      toast(`${successLabel} aplicado ao trecho selecionado.`, 'success');
      return;
    }

    const updated = transformFn(current);
    setAnamneseDraft(updated);
    flushAnamneseImmediate(updated);
    toast(`${successLabel} aplicado a todo o texto.`, 'success');
  };

  const handleCapsLock = () => {
    applyTransformToAnamnese((s) => s.toUpperCase(), 'CAPS LOCK');
  };

  const handleSentenceCase = () => {
    applyTransformToAnamnese((s) => {
      return s
        .toLowerCase()
        .replace(/(^\s*|[.!?]\s+|\n\s*)([a-zà-öø-ÿ])/g, (_m, prefix, ch) => prefix + ch.toUpperCase());
    }, 'Modo Frase (Aa)');
  };

  const handleCleanLineBreaks = () => {
    applyTransformToAnamnese((s) => {
      return s
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/([a-zà-öø-ÿ0-9,;])\n(?=[a-zà-öø-ÿ])/g, '$1 ')
        .trim();
    }, 'Limpeza de quebras');
  };

  const handleInsertSkeleton = () => {
    const current = anamneseDraft || '';
    const updated = !current.trim() ? HDA_SKELETON : `${current.trimEnd()}\n\n${HDA_SKELETON}`;
    setAnamneseDraft(updated);
    flushAnamneseImmediate(updated);
    toast('Esqueleto HDA/CD inserido na anamnese.', 'success');
  };

  const handleCopyAnamnese = async () => {
    const text = anamneseDraft.trim();
    if (!text) {
      toast('Anamnese vazia.', 'info');
      return;
    }
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedAnamnese(true);
      toast('Evolução/Anamnese copiada!', 'success');
      setTimeout(() => setCopiedAnamnese(false), 1800);
    }
  };

  const handleAiOrganize = async (goal: 'adaptador' | 'revisor') => {
    const raw = anamneseDraft.trim();
    if (!raw) {
      toast('Escreva ou cole suas notas na anamnese primeiro.', 'info');
      return;
    }
    setAiSuggestion('');
    const result =
      goal === 'adaptador'
        ? await generate<string>({
            type: 'adaptador-dados',
            formData: { texto: raw, estilo: 'Anamnese e Conduta Médica Estruturada HCUFG' },
            errorMessage: 'Não foi possível organizar o rascunho com a IA.',
          })
        : await generate<string>({
            type: 'revisor-medico',
            formData: { texto: raw, objetivo: 'Melhorar clareza semiológica e concisão mantendo os dados fiéis' },
            errorMessage: 'Não foi possível revisar o texto com a IA.',
          });
    if (result) {
      setAiSuggestion(result);
    }
  };

  const handleCepLookup = async (rawCep: string) => {
    const digits = rawCep.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setIsFetchingCep(true);
    try {
      const info = await lookupCep(digits);
      if (info) {
        updateActivePatient({
          endereco: [info.logradouro, info.bairro].filter(Boolean).join(', ').toUpperCase() || activeTab.endereco,
          municipio: (info.localidade || '').toUpperCase() || activeTab.municipio,
          ibge: info.ibge || activeTab.ibge,
          uf: (info.uf || '').toUpperCase() || activeTab.uf,
        });
        toast(`CEP localizado: ${info.localidade}/${info.uf}`, 'success');
      } else {
        toast('CEP não encontrado.', 'info');
      }
    } finally {
      setIsFetchingCep(false);
    }
  };

  const handlePullFromEnfermaria = (patientId: string, asNewTab = false) => {
    const chosen = patients.find((p) => p.id === patientId);
    if (!chosen) return;
    const summaryText = `PACIENTE: ${chosen.name.toUpperCase()} (${chosen.age || '?'}a, ${chosen.sex || '-'})\nLEITO: ${chosen.bed || '-'} | HD: ${chosen.diagnosis || '-'}\nCOMORBIDADES: ${chosen.comorbidades || 'Nega'}\nATB/MEDICAÇÕES: ${chosen.antibioticos || '-'}`;

    if (asNewTab) {
      addTab({
        nome: chosen.name,
        prontuario: chosen.prontuario || '',
        sexo: chosen.sex || '',
        anamnese: summaryText,
      });
    } else {
      updateActivePatient({
        nome: chosen.name,
        prontuario: chosen.prontuario || activeTab.prontuario,
        sexo: chosen.sex || activeTab.sexo,
        anamnese: activeTab.anamnese.trim() ? `${activeTab.anamnese.trimEnd()}\n\n${summaryText}` : summaryText,
      });
    }
    setShowPullPatient(false);
    toast(`Dados de ${chosen.name} carregados na aba!`, 'success');
  };

  const handlePullFromAmbulatorio = (id: number, asNewTab = false) => {
    const chosen = ambAtivos.find((p) => p.id === id);
    if (!chosen) return;
    const blocks = [
      chosen.notas,
      chosen.workspace?.hdaOrganizada || chosen.workspace?.hdaBruto,
      chosen.workspace?.condutasBrutas,
    ]
      .filter((x) => typeof x === 'string' && x.trim().length > 0)
      .join('\n\n');

    if (asNewTab) {
      addTab({
        nome: chosen.nome,
        anamnese: blocks || '',
      });
    } else {
      updateActivePatient({
        nome: chosen.nome,
        anamnese: blocks || activeTab.anamnese,
      });
    }
    setShowPullPatient(false);
    toast(`Dados de ${chosen.nome} carregados do Ambulatório!`, 'success');
  };

  const handleGoogleDocImport = (extracted: GoogleDocExtracted) => {
    appendToAnamnese(`GOOGLE DOC (${extracted.title}):\n${extracted.text}`);
    toast(`Texto importado do Google Docs "${extracted.title}"!`, 'success');
  };

  return (
    <div className="max-w-[1680px] mx-auto space-y-3 pb-4">
      {/* Mobile Workspace Switcher (< lg) */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#EFECE5] rounded-xl border border-[#E6E3DC] lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('left')}
          className={cn(
            'py-2 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5',
            mobilePane === 'left'
              ? 'bg-white text-teal-800 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          )}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Anamnese / Prescrições</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('right')}
          className={cn(
            'py-2 px-3 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5',
            mobilePane === 'right'
              ? 'bg-white text-teal-800 shadow-2xs'
              : 'text-slate-600 hover:text-slate-900'
          )}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Formulários ({activeTab.docs.length})</span>
        </button>
      </div>

      {/* Main Dual Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANE: Active Patient Demographics + Anamnese / Exames / Guia */}
        <section
          className={
            expandSide === 'right'
              ? 'hidden'
              : cn(
                  'space-y-3',
                  expandSide === 'left' ? 'lg:col-span-12' : 'lg:col-span-6',
                  mobilePane === 'left' ? 'block' : 'hidden lg:block'
                )
          }
        >
          {/* Patient Demographic Header Card (syncs live with Formulários PDF!) */}
          <div className="rounded-xl border border-[#E6E3DC] bg-white p-3 sm:p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
                  Ficha da Aba
                </span>
                <span className="text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded-md truncate max-w-[200px]">
                  {activeTab.nome.trim() || 'Paciente sem nome'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowPullPatient((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
                    showPullPatient
                      ? 'bg-teal-50 border-teal-300 text-teal-800'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  )}
                  title="Conectar paciente existente da Enfermaria ou Ambulatório"
                >
                  <Users className="w-3.5 h-3.5 text-teal-700" />
                  <span>Puxar Paciente</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMoreDemographics((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  {showMoreDemographics ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  <span>+ Dados SUS</span>
                </button>

                <button
                  type="button"
                  onClick={() => addTab()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-800 transition-colors"
                  title="Abrir nova aba de paciente isolada"
                >
                  <UserPlus className="w-3.5 h-3.5 text-teal-700" />
                </button>

                <button
                  type="button"
                  onClick={() => setExpandSide((cur) => (cur === 'left' ? 'none' : 'left'))}
                  className="hidden lg:inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 hover:bg-slate-50"
                  title={expandSide === 'left' ? 'Restaurar modo Dual' : 'Expandir painel esquerdo'}
                >
                  {expandSide === 'left' ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Primary Always-Visible Identity Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-6">
                <Input
                  value={activeTab.nome}
                  onChange={(e) => updateActivePatient({ nome: e.target.value })}
                  placeholder="Nome completo do paciente (preenche o PDF)..."
                  aria-label="Nome do paciente"
                  className="h-9 text-xs sm:text-sm font-medium border-slate-200 bg-[#F9F8F5] focus:bg-white"
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  value={activeTab.prontuario}
                  onChange={(e) => updateActivePatient({ prontuario: e.target.value })}
                  placeholder="Prontuário"
                  aria-label="Prontuário"
                  className="h-9 text-xs font-mono border-slate-200 bg-[#F9F8F5] focus:bg-white"
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  value={activeTab.nascimento}
                  onChange={(e) => updateActivePatient({ nascimento: e.target.value })}
                  placeholder="Nasc. dd/mm/aaaa"
                  aria-label="Data de nascimento"
                  className="h-9 text-xs font-mono border-slate-200 bg-[#F9F8F5] focus:bg-white"
                />
              </div>
            </div>

            {/* Expandable Extended SUS / AIH Demographics */}
            {showMoreDemographics && (
              <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Input
                  value={activeTab.cns}
                  onChange={(e) => updateActivePatient({ cns: e.target.value })}
                  placeholder="CNS (Cartão SUS)"
                  className="h-8 text-xs font-mono"
                />
                <Input
                  value={activeTab.cpf}
                  onChange={(e) => updateActivePatient({ cpf: e.target.value })}
                  placeholder="CPF"
                  className="h-8 text-xs font-mono"
                />
                <Input
                  value={activeTab.telefone}
                  onChange={(e) => updateActivePatient({ telefone: e.target.value })}
                  placeholder="Telefone"
                  className="h-8 text-xs"
                />
                <select
                  value={activeTab.sexo}
                  onChange={(e) => updateActivePatient({ sexo: e.target.value })}
                  aria-label="Sexo"
                  className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700"
                >
                  <option value="">Sexo...</option>
                  <option value="MASCULINO">Masculino</option>
                  <option value="FEMININO">Feminino</option>
                </select>
                <Input
                  value={activeTab.mae}
                  onChange={(e) => updateActivePatient({ mae: e.target.value })}
                  placeholder="Nome da Mãe"
                  className="h-8 text-xs col-span-2"
                />
                <div className="flex gap-1 col-span-2 sm:col-span-2">
                  <Input
                    value={activeTab.cep}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateActivePatient({ cep: val });
                      if (val.replace(/\D/g, '').length === 8) handleCepLookup(val);
                    }}
                    placeholder="CEP (auto)"
                    className="h-8 text-xs font-mono"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isFetchingCep || activeTab.cep.replace(/\D/g, '').length !== 8}
                    onClick={() => handleCepLookup(activeTab.cep)}
                    className="h-8 text-[11px] px-2 shrink-0"
                  >
                    {isFetchingCep ? '...' : 'CEP'}
                  </Button>
                </div>
                <Input
                  value={activeTab.endereco}
                  onChange={(e) => updateActivePatient({ endereco: e.target.value })}
                  placeholder="Endereço"
                  className="h-8 text-xs col-span-2"
                />
                <Input
                  value={activeTab.municipio}
                  onChange={(e) => updateActivePatient({ municipio: e.target.value })}
                  placeholder="Município"
                  className="h-8 text-xs"
                />
                <div className="flex gap-1">
                  <Input
                    value={activeTab.ibge}
                    onChange={(e) => updateActivePatient({ ibge: e.target.value })}
                    placeholder="IBGE"
                    className="h-8 text-xs font-mono"
                  />
                  <Input
                    value={activeTab.uf}
                    onChange={(e) => updateActivePatient({ uf: e.target.value.toUpperCase() })}
                    placeholder="UF"
                    className="h-8 text-xs w-14 uppercase"
                  />
                </div>
              </div>
            )}

            {/* Optional Enfermaria / Ambulatório Pull Drawer */}
            {showPullPatient && (
              <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Enfermaria ({internados.length})</span>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) handlePullFromEnfermaria(e.target.value, false);
                      e.target.value = '';
                    }}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="">Puxar para esta aba...</option>
                    {internados.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.bed} — {p.name} ({p.diagnosis})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-500">Ambulatório ({ambAtivos.length})</span>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      const numId = Number(e.target.value);
                      if (numId) handlePullFromAmbulatorio(numId, false);
                      e.target.value = '';
                    }}
                    className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-xs"
                  >
                    <option value="">Puxar para esta aba...</option>
                    {ambAtivos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.hora || '--:--'} · {p.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Left Pane Segmented Sub-Tab Switcher Editorial em linha: Anamnese | Leitor Exames | Guia Prescrições | Calculadoras */}
          <div className="flex items-center gap-3.5 border-b border-[#E6E3DC] px-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setLeftMode('anamnese')}
              className={cn(
                'pb-2 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 -mb-[1px] whitespace-nowrap shrink-0',
                leftMode === 'anamnese'
                  ? 'border-teal-700 text-teal-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              )}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Anamnese & Notas</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftMode('exames')}
              onMouseEnter={() => {
                void preloadTranscritor();
              }}
              className={cn(
                'pb-2 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 -mb-[1px] whitespace-nowrap shrink-0',
                leftMode === 'exames'
                  ? 'border-teal-700 text-teal-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              )}
            >
              <ScanText className="w-3.5 h-3.5" />
              <span>Leitor de Exames</span>
              {examCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold">
                  {examCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setLeftMode('prescricoes')}
              onMouseEnter={() => {
                void preloadPrescricoes();
              }}
              className={cn(
                'pb-2 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 -mb-[1px] whitespace-nowrap shrink-0',
                leftMode === 'prescricoes'
                  ? 'border-teal-700 text-teal-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              )}
            >
              <BookOpenCheck className="w-3.5 h-3.5" />
              <span>Guia de Prescrições (62)</span>
            </button>
            <button
              type="button"
              onClick={() => setLeftMode('calculadoras')}
              onMouseEnter={() => {
                void preloadCalculadoras();
              }}
              className={cn(
                'pb-2 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 -mb-[1px] whitespace-nowrap shrink-0',
                leftMode === 'calculadoras'
                  ? 'border-teal-700 text-teal-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              )}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Calculadoras</span>
            </button>
          </div>

          {/* Active Left Pane Workspace */}
          {leftMode === 'anamnese' ? (
            <div className="rounded-xl border border-[#E6E3DC] bg-white overflow-hidden flex flex-col">
              {/* Google Docs-style Formatting Toolbar */}
              <div className="px-3 py-2 border-b border-slate-200 bg-[#F9F8F5] flex items-center justify-between gap-1.5 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCapsLock}
                    title="Converter seleção (ou texto inteiro) para MAIÚSCULAS (padrão prontuário hospitalar)"
                    className="h-7 px-2.5 text-[11px] font-bold tracking-wide bg-white border-slate-300 text-slate-800 hover:bg-teal-50 hover:border-teal-400 hover:text-teal-900"
                  >
                    <CaseUpper className="w-3.5 h-3.5 mr-1 text-teal-700" />
                    AA CAPS LOCK
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSentenceCase}
                    title="Converter seleção ou texto para estilo Frase"
                    className="h-7 px-2 text-[11px] bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                  >
                    <Type className="w-3.5 h-3.5 mr-1" />
                    Aa Frase
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCleanLineBreaks}
                    title="Remover quebras de linha acidentais de PDFs"
                    className="h-7 px-2 text-[11px] bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                  >
                    <WrapText className="w-3.5 h-3.5 mr-1" />
                    Limpar quebras
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleInsertSkeleton}
                    title="Inserir esqueleto semiológico QP/HDA/EF/HD/CD"
                    className="h-7 px-2 text-[11px] bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                  >
                    <ClipboardPlus className="w-3.5 h-3.5 mr-1 text-teal-700" />
                    + Esqueleto
                  </Button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowGoogleDocs((v) => !v)}
                    className={cn(
                      'h-7 px-2 text-[11px]',
                      showGoogleDocs ? 'bg-teal-50 border-teal-300 text-teal-800' : 'bg-white border-slate-200 text-slate-700'
                    )}
                    title="Abrir conexão opcional com Google Docs"
                  >
                    <Link2 className="w-3 h-3 mr-1" />
                    Docs
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAiPanel((v) => !v)}
                    className={cn(
                      'h-7 px-2 text-[11px]',
                      showAiPanel ? 'bg-teal-50 border-teal-300 text-teal-800' : 'bg-white border-slate-200 text-slate-700'
                    )}
                    title="Utilitários de IA 100% opcionais"
                  >
                    <Sparkles className="w-3 h-3 mr-1 text-teal-700" />
                    IA (opcional)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleCopyAnamnese}
                    className="h-7 px-2.5 text-[11px] bg-teal-700 hover:bg-teal-800 text-white font-semibold"
                  >
                    {copiedAnamnese ? <Check className="w-3 h-3 mr-1" /> : <Copy className="w-3 h-3 mr-1" />}
                    {copiedAnamnese ? 'Copiado' : 'Copiar'}
                  </Button>
                </div>
              </div>

              {/* Optional Google Docs Drawer */}
              {showGoogleDocs && (
                <div className="p-3 border-b border-slate-200 bg-slate-50/70">
                  <GoogleDocsConnector
                    mode="ambulatorio"
                    patientName={activeTab.nome || 'Paciente'}
                    onImportText={handleGoogleDocImport}
                    exportText={activeTab.anamnese}
                    exportDefaultTitle={`Evolucao - ${activeTab.nome || 'Paciente'}`}
                  />
                </div>
              )}

              {/* Optional AI Drawer (always hidden until requested) */}
              {showAiPanel && (
                <div className="p-3 border-b border-teal-200 bg-teal-50/40 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-teal-900">
                      Assistente Opcional sobre o Rascunho
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isAiBusy}
                        onClick={() => handleAiOrganize('adaptador')}
                        className="h-7 text-[11px] bg-teal-700 hover:bg-teal-800 text-white"
                      >
                        {isAiBusy ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Sparkles className="w-3 h-3 mr-1" />}
                        Estruturar HDA / Evolução
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isAiBusy}
                        onClick={() => handleAiOrganize('revisor')}
                        className="h-7 text-[11px] bg-white"
                      >
                        Revisar Semiologia
                      </Button>
                    </div>
                  </div>
                  {aiSuggestion && (
                    <div className="rounded-lg border border-teal-200 bg-white p-2.5 space-y-2">
                      <pre className="text-xs whitespace-pre-wrap font-sans text-slate-800 max-h-48 overflow-y-auto">
                        {aiSuggestion}
                      </pre>
                      <div className="flex items-center gap-2 justify-end">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setAiSuggestion('')}
                          className="h-7 text-[11px]"
                        >
                          Descartar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            updateActivePatient({ anamnese: aiSuggestion });
                            setAiSuggestion('');
                            toast('Sugestão aplicada na anamnese!', 'success');
                          }}
                          className="h-7 text-[11px] bg-teal-700 text-white"
                        >
                          Substituir no Editor
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Clinical Writing Canvas */}
              <div className="p-3 bg-white flex-1">
                <textarea
                  ref={anamneseRef}
                  value={anamneseDraft}
                  onChange={(e) => handleAnamneseChange(e.target.value)}
                  onBlur={() => flushAnamneseImmediate()}
                  placeholder={`Escreva livremente aqui a evolução, HDA, exame físico ou notas do paciente...\n\nDica: selecione um trecho e clique em AA CAPS LOCK acima para converter apenas a seleção, ou insira exames transcritos direto da aba "Leitor de Exames".`}
                  className="w-full min-h-[470px] h-[calc(100vh-370px)] resize-y rounded-lg border border-slate-200 bg-[#FDFCF9] p-3.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white font-sans"
                />
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>Salvo automaticamente nesta aba · {anamneseDraft.length} caracteres</span>
                  <span>
                    {examCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => setLeftMode('exames')}
                        className="text-teal-700 font-medium hover:underline"
                      >
                        Ver {examCount} exame(s) transcrito(s) →
                      </button>
                    ) : (
                      'Dados isolados por aba de paciente'
                    )}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="rounded-xl border border-[#E6E3DC] bg-white py-12 flex items-center justify-center text-slate-400 gap-2 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
                  <span>Carregando módulo...</span>
                </div>
              }
            >
              {leftMode === 'exames' ? (
                <TranscritorExames
                  embedded
                  onInsertedToAnamnese={() => setLeftMode('anamnese')}
                />
              ) : leftMode === 'prescricoes' ? (
                <Prescricoes
                  embedded
                  onSentToFormularios={() => setMobilePane('right')}
                />
              ) : (
                <Calculadoras embedded />
              )}
            </Suspense>
          )}
        </section>

        {/* RIGHT PANE: Real Formulários Workspace + Live PDF Preview */}
        <section
          className={
            expandSide === 'left'
              ? 'hidden'
              : cn(
                  'space-y-2',
                  expandSide === 'right' ? 'lg:col-span-12' : 'lg:col-span-6',
                  mobilePane === 'right' ? 'block' : 'hidden lg:block'
                )
          }
        >
          <div className="hidden lg:flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Central de Formulários & PDF ao Vivo · {activeTab.nome.trim() || 'Aba atual'}
            </span>
            <button
              type="button"
              onClick={() => setExpandSide((cur) => (cur === 'right' ? 'none' : 'right'))}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E6E3DC] bg-white text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              title={expandSide === 'right' ? 'Restaurar modo Dual' : 'Expandir Formulários e PDF em tela cheia'}
            >
              {expandSide === 'right' ? (
                <>
                  <Minimize2 className="w-3 h-3" /> Restaurar Estúdio Dual
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" /> Expandir PDF + Campos
                </>
              )}
            </button>
          </div>

          <Formularios embedded isExpanded={expandSide === 'right'} />
        </section>
      </div>
    </div>
  );
}

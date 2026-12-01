import React from 'react';
import { Calendar, RotateCcw } from 'lucide-react';
import { Input, Label, Textarea } from '@/components/ui';
import { SusAutocompleteInput } from '@/components/formularios/SusAutocompleteInput';
import {
  ATESTADO_DIAS_CHIPS,
  ATESTADO_FIELD_IDS,
  ATESTADO_META_KEYS,
  ATESTADO_SITUACOES,
  syncAtestadoValues,
} from '@/lib/atestadoTemplate';
import {
  brDateToIso,
  formatDateBr,
  getDefaultFieldAlignment,
  getDefaultFieldFontSize,
  maskDateBrInput,
  todayBr,
  type VerticalAlignMode,
} from '@/lib/formFieldHelpers';
import type { FormField, FormTemplate } from '@/types/formTemplate';

interface AtestadoEditorPanelProps {
  template: FormTemplate;
  values: Record<string, string>;
  onChangeAllValues: (nextValues: Record<string, string>) => void;
  fieldFontSizes: Record<string, number>;
  fieldAlignments: Record<string, VerticalAlignMode>;
  onAdjustFontSize: (fields: FormField[], delta: number, defaultPt?: number) => void;
  onSetAlignment: (fields: FormField[], align: VerticalAlignMode) => void;
}

function DateBrFieldInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (nextVal: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative flex items-center">
      <Input
        value={value}
        onChange={(e) => {
          const raw = e.target.value;
          const nextVal = /^\d[\d/]*$/.test(raw) ? maskDateBrInput(raw) : raw;
          onChange(nextVal);
        }}
        placeholder={placeholder || 'DD/MM/AAAA'}
        className="h-9 rounded-lg border-[#E6E3DC] bg-[#FDFCF9] focus:bg-white pl-3 pr-20 text-sm text-slate-800 placeholder:text-slate-300"
      />
      <div className="absolute right-1.5 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onChange(todayBr())}
          className="px-2 py-1 rounded bg-[#F4F2EC] hover:bg-[#E6E3DC] text-slate-700 text-[11px] font-semibold transition-colors"
          title="Preencher com a data de hoje"
        >
          Hoje
        </button>
        <label
          className="relative p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-[#F4F2EC] transition-colors cursor-pointer flex items-center justify-center"
          title="Selecionar data no calendário"
        >
          <Calendar className="w-3.5 h-3.5 pointer-events-none" />
          <input
            type="date"
            value={brDateToIso(value)}
            onChange={(e) => {
              if (e.target.value) onChange(formatDateBr(e.target.value));
            }}
            onClick={(e) => {
              try {
                (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
              } catch {
                // fallback
              }
            }}
            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
}

function FieldMicroStyleBar({
  field,
  fieldFontSizes,
  fieldAlignments,
  onAdjustFontSize,
  onSetAlignment,
}: {
  field?: FormField;
  fieldFontSizes: Record<string, number>;
  fieldAlignments: Record<string, VerticalAlignMode>;
  onAdjustFontSize: (fields: FormField[], delta: number, defaultPt?: number) => void;
  onSetAlignment: (fields: FormField[], align: VerticalAlignMode) => void;
}) {
  if (!field) return null;
  const defaultPt = getDefaultFieldFontSize(field);
  const currentPt = fieldFontSizes[field.id] ?? defaultPt;
  const currentAlign = fieldAlignments[field.id] || getDefaultFieldAlignment(field);
  return (
    <div className="flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
      <button
        type="button"
        onClick={() => onAdjustFontSize([field], -0.5, defaultPt)}
        className="px-1.5 py-0.5 rounded hover:bg-[#F4F2EC] hover:text-slate-800 transition-colors font-semibold"
        title="Diminuir fonte"
      >
        −
      </button>
      <span className="font-mono tabular-nums text-slate-600 min-w-[30px] text-center">
        {currentPt}pt
      </span>
      <button
        type="button"
        onClick={() => onAdjustFontSize([field], 0.5, defaultPt)}
        className="px-1.5 py-0.5 rounded hover:bg-[#F4F2EC] hover:text-slate-800 transition-colors font-semibold"
        title="Aumentar fonte"
      >
        +
      </button>
      <span className="text-slate-300 px-0.5">·</span>
      <select
        value={currentAlign}
        onChange={(e) => onSetAlignment([field], e.target.value as VerticalAlignMode)}
        title="Alinhamento vertical na caixa do PDF"
        className="bg-transparent text-[10px] text-slate-500 hover:text-slate-800 focus:outline-none cursor-pointer px-1 py-0.5 rounded hover:bg-[#F4F2EC]"
      >
        <option value="bottom">Base ▼</option>
        <option value="middle">Meio •</option>
        <option value="top">Topo ▲</option>
      </select>
    </div>
  );
}

/**
 * Structured quick-fill panel for HC-UFG Atestado Médico: updates flowing statement
 * text automatically so patient fields replace the underline blanks seamlessly.
 */
export function AtestadoEditorPanel({
  template,
  values,
  onChangeAllValues,
  fieldFontSizes,
  fieldAlignments,
  onAdjustFontSize,
  onSetAlignment,
}: AtestadoEditorPanelProps) {
  const corpoField = template.fields.find((f) => f.id === ATESTADO_FIELD_IDS.corpo);
  const localDataField = template.fields.find((f) => f.id === ATESTADO_FIELD_IDS.localData);
  const medicoField = template.fields.find((f) => f.id === ATESTADO_FIELD_IDS.medico);

  const patchMeta = (patch: Record<string, string>) => {
    onChangeAllValues(syncAtestadoValues({ ...values, ...patch }));
  };

  const paciente = values[ATESTADO_META_KEYS.paciente] || '';
  const cpf = values[ATESTADO_META_KEYS.cpf] || '';
  const omitCpf = values[ATESTADO_META_KEYS.omitCpf] === 'true';
  const situacao = values[ATESTADO_META_KEYS.situacao] || 'FICOU (OU ESTARÁ)';
  const cid = values[ATESTADO_META_KEYS.cid] || '';
  const omitCid = values[ATESTADO_META_KEYS.omitCid] === 'true';
  const dias = values[ATESTADO_META_KEYS.dias] || '';
  const dataInicio = values[ATESTADO_META_KEYS.dataInicio] ?? '';
  const local = values[ATESTADO_META_KEYS.local] ?? 'Goiânia';
  const dataDoc = values[ATESTADO_META_KEYS.dataDoc] ?? '';
  const isCustomBody = values[ATESTADO_META_KEYS.customBody] === 'true';
  const isCustomLocalData = values[ATESTADO_META_KEYS.customLocalData] === 'true';

  const corpoValue = values[ATESTADO_FIELD_IDS.corpo] || '';
  const localDataValue = values[ATESTADO_FIELD_IDS.localData] || '';
  const medicoValue = values[ATESTADO_FIELD_IDS.medico] || '';

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-[#FAF9F6] border border-[#E6E3DC] px-3 py-2 text-[11px] text-slate-600 leading-relaxed">
        Preencha os campos abaixo: o texto do atestado <strong>substitui automaticamente as linhas</strong> e se ajusta ao PDF sem cortes ou sobreposições.
      </div>

      {/* Paciente + CPF */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-7 space-y-1.5">
          <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
            Nome do(a) Paciente
          </Label>
          <Input
            value={paciente}
            onChange={(e) => patchMeta({ [ATESTADO_META_KEYS.paciente]: e.target.value })}
            placeholder="Nome completo do(a) paciente"
            className="h-9 rounded-lg border-[#E6E3DC] bg-[#FDFCF9] focus:bg-white text-sm"
          />
        </div>

        <div className="sm:col-span-5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
              CPF Nº
            </Label>
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={omitCpf}
                onChange={(e) =>
                  patchMeta({ [ATESTADO_META_KEYS.omitCpf]: e.target.checked ? 'true' : '' })
                }
                className="w-3.5 h-3.5 rounded accent-teal-600"
              />
              Omitir CPF
            </label>
          </div>
          <Input
            value={cpf}
            disabled={omitCpf}
            onChange={(e) => patchMeta({ [ATESTADO_META_KEYS.cpf]: e.target.value })}
            placeholder="000.000.000-00"
            className="h-9 rounded-lg border-[#E6E3DC] bg-[#FDFCF9] focus:bg-white text-sm disabled:opacity-50"
          />
        </div>
      </div>

      {/* Situação (tempo verbal) */}
      <div className="space-y-1.5">
        <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
          Situação (Impossibilidade)
        </Label>
        <div className="flex flex-wrap gap-1.5">
          {ATESTADO_SITUACOES.map((opt) => {
            const active = situacao === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => patchMeta({ [ATESTADO_META_KEYS.situacao]: opt })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-teal-700 text-white border-teal-700 shadow-2xs'
                    : 'bg-[#FDFCF9] text-slate-700 border-[#E6E3DC] hover:bg-[#F4F2EC]'
                }`}
              >
                {opt === 'FICOU (OU ESTARÁ)' ? 'Ficou (ou estará)' : opt === 'FICOU' ? 'Ficou' : 'Estará'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Dias + A partir da data */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6 space-y-1.5">
          <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
            Dias de Afastamento
          </Label>
          <Input
            value={dias}
            onChange={(e) => patchMeta({ [ATESTADO_META_KEYS.dias]: e.target.value })}
            placeholder="Ex: 3 ou 03 (três)"
            className="h-9 rounded-lg border-[#E6E3DC] bg-[#FDFCF9] focus:bg-white text-sm"
          />
          <div className="flex flex-wrap gap-1 pt-0.5">
            {ATESTADO_DIAS_CHIPS.map((chip) => {
              const active = dias.trim() === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => patchMeta({ [ATESTADO_META_KEYS.dias]: chip })}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors ${
                    active
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-600 border-[#E6E3DC] hover:bg-[#F4F2EC]'
                  }`}
                >
                  {chip}d
                </button>
              );
            })}
          </div>
        </div>

        <div className="sm:col-span-6 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
              A partir da data
            </Label>
            {dataInicio && (
              <button
                type="button"
                onClick={() => patchMeta({ [ATESTADO_META_KEYS.dataInicio]: '' })}
                className="text-[11px] text-slate-400 hover:text-slate-700"
              >
                Limpar
              </button>
            )}
          </div>
          <DateBrFieldInput
            value={dataInicio}
            onChange={(v) => patchMeta({ [ATESTADO_META_KEYS.dataInicio]: v })}
          />
        </div>
      </div>

      {/* CID-10 */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
            CID-10 (mediante autorização do paciente)
          </Label>
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-500 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={omitCid}
              onChange={(e) =>
                patchMeta({ [ATESTADO_META_KEYS.omitCid]: e.target.checked ? 'true' : '' })
              }
              className="w-3.5 h-3.5 rounded accent-teal-600"
            />
            Omitir CID (sigilo médico)
          </label>
        </div>
        {omitCid ? (
          <div className="h-9 rounded-lg border border-dashed border-[#E6E3DC] bg-[#FAF9F6] px-3 flex items-center text-xs text-slate-500">
            O trecho "(CID: ______)" foi ocultado do atestado (CFM Res. 1.658/2002).
          </div>
        ) : (
          <SusAutocompleteInput
            kind="cid10"
            value={cid}
            onChange={(val) => patchMeta({ [ATESTADO_META_KEYS.cid]: val })}
            placeholder="Digite o CID (ex: J11) ou nome da doença, ou deixe em branco..."
            onSelectCid={(item) => patchMeta({ [ATESTADO_META_KEYS.cid]: item.code })}
          />
        )}
      </div>

      {/* Local e Data por Extenso */}
      <div className="space-y-2 pt-1 border-t border-[#EFECE5]">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
            Local e Data do Documento
          </Label>
          <FieldMicroStyleBar
            field={localDataField}
            fieldFontSizes={fieldFontSizes}
            fieldAlignments={fieldAlignments}
            onAdjustFontSize={onAdjustFontSize}
            onSetAlignment={onSetAlignment}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Input
            value={local}
            onChange={(e) =>
              patchMeta({
                [ATESTADO_META_KEYS.local]: e.target.value,
                [ATESTADO_META_KEYS.customLocalData]: '',
              })
            }
            placeholder="Cidade (ex: Goiânia)"
            className="h-9 rounded-lg border-[#E6E3DC] bg-[#FDFCF9] focus:bg-white text-sm"
          />
          <DateBrFieldInput
            value={dataDoc}
            onChange={(v) =>
              patchMeta({
                [ATESTADO_META_KEYS.dataDoc]: v,
                [ATESTADO_META_KEYS.customLocalData]: '',
              })
            }
          />
        </div>

        <div className="flex items-center gap-1.5">
          <Input
            value={localDataValue}
            onChange={(e) =>
              onChangeAllValues({
                ...values,
                [ATESTADO_META_KEYS.customLocalData]: 'true',
                [ATESTADO_FIELD_IDS.localData]: e.target.value,
              })
            }
            className="h-8 rounded-lg border-[#E6E3DC] bg-white text-xs text-slate-700 font-medium"
          />
          {isCustomLocalData && (
            <button
              type="button"
              onClick={() => patchMeta({ [ATESTADO_META_KEYS.customLocalData]: '' })}
              className="h-8 px-2.5 rounded-lg border border-[#E6E3DC] bg-[#FAF9F6] hover:bg-[#F4F2EC] text-[11px] font-semibold text-teal-800 shrink-0 inline-flex items-center gap-1"
              title="Voltar para local e data automáticos"
            >
              <RotateCcw className="w-3 h-3" /> Auto
            </button>
          )}
        </div>
      </div>

      {/* Texto Final no PDF */}
      <div className="space-y-1.5 pt-1 border-t border-[#EFECE5]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
              Texto Final no PDF (Editável)
            </Label>
            {isCustomBody && (
              <button
                type="button"
                onClick={() => patchMeta({ [ATESTADO_META_KEYS.customBody]: '' })}
                className="px-2 py-0.5 rounded bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-[10px] font-semibold inline-flex items-center gap-1"
                title="Sincronizar novamente com os campos acima"
              >
                <RotateCcw className="w-2.5 h-2.5" /> Restaurar automático
              </button>
            )}
          </div>
          <FieldMicroStyleBar
            field={corpoField}
            fieldFontSizes={fieldFontSizes}
            fieldAlignments={fieldAlignments}
            onAdjustFontSize={onAdjustFontSize}
            onSetAlignment={onSetAlignment}
          />
        </div>
        <Textarea
          value={corpoValue}
          onChange={(e) =>
            onChangeAllValues({
              ...values,
              [ATESTADO_META_KEYS.customBody]: 'true',
              [ATESTADO_FIELD_IDS.corpo]: e.target.value,
            })
          }
          className="min-h-[116px] rounded-lg border-[#E6E3DC] bg-[#FDFCF9] focus:bg-white text-xs leading-relaxed"
        />
      </div>

      {/* Carimbo / Médico opcional */}
      <div className="space-y-1.5 pt-1 border-t border-[#EFECE5]">
        <div className="flex items-center justify-between gap-2">
          <Label className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
            Identificação / CRM acima da assinatura (opcional)
          </Label>
          <FieldMicroStyleBar
            field={medicoField}
            fieldFontSizes={fieldFontSizes}
            fieldAlignments={fieldAlignments}
            onAdjustFontSize={onAdjustFontSize}
            onSetAlignment={onSetAlignment}
          />
        </div>
        <Textarea
          value={medicoValue}
          rows={2}
          onChange={(e) =>
            onChangeAllValues({
              ...values,
              [ATESTADO_FIELD_IDS.medico]: e.target.value,
            })
          }
          placeholder="Deixe vazio para carimbo físico ou preencha Nome + CRM para PDF digital..."
          className="min-h-[54px] rounded-lg border-[#E6E3DC] bg-[#FDFCF9] focus:bg-white text-xs"
        />
      </div>
    </div>
  );
}

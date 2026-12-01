import type { FormField, FormTemplate } from '@/types/formTemplate';
import { formatDateBr, todayBr } from '@/lib/formFieldHelpers';

export const ATESTADO_HCUFG_TEMPLATE_ID = 'tpl_hcufg_atestado_oficial';
export const ATESTADO_HCUFG_TEMPLATE_NAME = 'Atestado Médico HCUFG';

export const ATESTADO_FIELD_IDS = {
  corpo: 'f_atestado_corpo',
  localData: 'f_atestado_local_data',
  medico: 'f_atestado_medico',
} as const;

export const ATESTADO_META_KEYS = {
  paciente: '_at_paciente',
  cpf: '_at_cpf',
  omitCpf: '_at_omit_cpf',
  situacao: '_at_situacao',
  cid: '_at_cid',
  omitCid: '_at_omit_cid',
  dias: '_at_dias',
  dataInicio: '_at_data_inicio',
  local: '_at_local',
  dataDoc: '_at_data_doc',
  customBody: '_at_custom_body',
  customLocalData: '_at_custom_local_data',
} as const;

export const ATESTADO_SITUACOES = ['FICOU (OU ESTARÁ)', 'FICOU', 'ESTARÁ'] as const;
export const ATESTADO_DIAS_CHIPS = ['1', '2', '3', '5', '7', '10', '14', '15'] as const;

const MONTHS_PT_UPPER = [
  'JANEIRO',
  'FEVEREIRO',
  'MARÇO',
  'ABRIL',
  'MAIO',
  'JUNHO',
  'JULHO',
  'AGOSTO',
  'SETEMBRO',
  'OUTUBRO',
  'NOVEMBRO',
  'DEZEMBRO',
] as const;

export const ATESTADO_HCUFG_FIELDS: FormField[] = [
  {
    id: ATESTADO_FIELD_IDS.corpo,
    label: 'Corpo do Atestado',
    type: 'textarea',
    page: 0,
    xNorm: 0.08,
    yNorm: 0.255,
    wNorm: 0.84,
    hNorm: 0.185,
    fontSize: 12.5,
    lineHeight: 1.48,
    textAlign: 'center',
  },
  {
    id: ATESTADO_FIELD_IDS.localData,
    label: 'Local e Data por Extenso',
    type: 'text',
    page: 0,
    xNorm: 0.08,
    yNorm: 0.45,
    wNorm: 0.84,
    hNorm: 0.034,
    fontSize: 11,
    textAlign: 'right',
  },
  {
    id: ATESTADO_FIELD_IDS.medico,
    label: 'Carimbo / Médico e CRM (opcional)',
    type: 'textarea',
    page: 0,
    xNorm: 0.24,
    yNorm: 0.808,
    wNorm: 0.52,
    hNorm: 0.052,
    fontSize: 9.5,
    lineHeight: 1.25,
    textAlign: 'center',
  },
];

export function isHcUfgAtestadoTemplate(template?: FormTemplate | null): boolean {
  if (!template) return false;
  const isKnownId =
    template.id === ATESTADO_HCUFG_TEMPLATE_ID ||
    template.id.startsWith(`${ATESTADO_HCUFG_TEMPLATE_ID}__`) ||
    template.sourceTemplateId === ATESTADO_HCUFG_TEMPLATE_ID;
  if (!isKnownId) return false;
  return (template.fields || []).some((f) => f.id === ATESTADO_FIELD_IDS.corpo);
}

/**
 * Formats city + BR/ISO date into upper-case Portuguese extended form
 * (e.g. "GOIÂNIA, 01 DE DEZEMBRO DE 2026."), preserving clean placeholders if blank.
 */
export function formatAtestadoLocalData(local?: string, dateStr?: string): string {
  const cleanLocal = (local || '').trim().toUpperCase();
  const br = formatDateBr((dateStr || '').trim());
  const match = br.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);

  const cityPart = cleanLocal || '____________';
  if (!match) {
    return `${cityPart}, ___ DE ____________ DE ______.`;
  }

  const dd = match[1].padStart(2, '0');
  const monthIdx = Number(match[2]) - 1;
  const yyyy = match[3];
  const monthName = MONTHS_PT_UPPER[monthIdx];
  if (!monthName) {
    return `${cityPart}, ___ DE ____________ DE ______.`;
  }
  return `${cityPart}, ${dd} DE ${monthName} DE ${yyyy}.`;
}

/**
 * Builds the continuous HC-UFG Atestado statement replacing underline placeholders
 * cleanly with supplied patient data so text reflows naturally without overlaps.
 */
export function buildAtestadoBodyText(values: Record<string, string>): string {
  const pacienteRaw = (values[ATESTADO_META_KEYS.paciente] || '').trim();
  const pacientePart = pacienteRaw ? pacienteRaw.toUpperCase() : '_____________________________';

  const omitCpf = values[ATESTADO_META_KEYS.omitCpf] === 'true';
  const cpfRaw = (values[ATESTADO_META_KEYS.cpf] || '').trim();
  const cpfPart = omitCpf ? '' : `, CPF Nº ${cpfRaw || '___________________'}`;

  const situacaoRaw = (values[ATESTADO_META_KEYS.situacao] || 'FICOU (OU ESTARÁ)').trim().toUpperCase();
  const situacao = situacaoRaw || 'FICOU (OU ESTARÁ)';

  const omitCid = values[ATESTADO_META_KEYS.omitCid] === 'true';
  const cidRaw = (values[ATESTADO_META_KEYS.cid] || '').trim().toUpperCase();
  const cidPart = omitCid ? '' : ` (CID: ${cidRaw || '______'})`;

  const diasRaw = (values[ATESTADO_META_KEYS.dias] || '').trim();
  const diasPart = diasRaw ? diasRaw.toUpperCase() : '____';
  const isSingleDay = /^0*1(?:\b|\s|$)/.test(diasRaw) && !/[2-9]/.test(diasRaw);
  const diasUnit = isSingleDay ? 'DIA' : 'DIAS';

  const dataInicioRaw = (values[ATESTADO_META_KEYS.dataInicio] || '').trim();
  const dataInicioPart = dataInicioRaw ? formatDateBr(dataInicioRaw) : '___/___/______';

  return `A PEDIDO DO(A) PACIENTE ${pacientePart}${cpfPart}, E NA QUALIDADE DE SEU MÉDICO ASSISTENTE, ATESTO QUE O(A) MESMO(A) ${situacao} IMPOSSIBILITADO(A) DE EXERCER SUAS ATIVIDADES POR MOTIVOS DA DOENÇA${cidPart} DURANTE ${diasPart} ${diasUnit} A PARTIR DA DATA ${dataInicioPart}.`;
}

/**
 * Recomputes synced `f_atestado_corpo` and `f_atestado_local_data` fields
 * from `_at_*` inputs unless the user has switched either box into manual free edit.
 */
export function syncAtestadoValues(values: Record<string, string>): Record<string, string> {
  const next = { ...values };
  if (next[ATESTADO_META_KEYS.customBody] !== 'true') {
    next[ATESTADO_FIELD_IDS.corpo] = buildAtestadoBodyText(next);
  }
  if (next[ATESTADO_META_KEYS.customLocalData] !== 'true') {
    next[ATESTADO_FIELD_IDS.localData] = formatAtestadoLocalData(
      next[ATESTADO_META_KEYS.local],
      next[ATESTADO_META_KEYS.dataDoc]
    );
  }
  return next;
}

export function buildInitialAtestadoValues(
  seed?: Partial<{
    paciente: string;
    cpf: string;
    cid: string;
    dias: string;
    dataInicio: string;
    local: string;
    dataDoc: string;
    situacao: string;
  }>
): Record<string, string> {
  const today = todayBr();
  return syncAtestadoValues({
    [ATESTADO_META_KEYS.paciente]: seed?.paciente ?? '',
    [ATESTADO_META_KEYS.cpf]: seed?.cpf ?? '',
    [ATESTADO_META_KEYS.omitCpf]: '',
    [ATESTADO_META_KEYS.situacao]: seed?.situacao ?? 'FICOU (OU ESTARÁ)',
    [ATESTADO_META_KEYS.cid]: seed?.cid ?? '',
    [ATESTADO_META_KEYS.omitCid]: '',
    [ATESTADO_META_KEYS.dias]: seed?.dias ?? '',
    [ATESTADO_META_KEYS.dataInicio]: seed?.dataInicio ?? today,
    [ATESTADO_META_KEYS.local]: seed?.local ?? 'Goiânia',
    [ATESTADO_META_KEYS.dataDoc]: seed?.dataDoc ?? today,
    [ATESTADO_META_KEYS.customBody]: '',
    [ATESTADO_META_KEYS.customLocalData]: '',
  });
}

export function buildOfficialAtestadoTemplate(pdfBase64: string): FormTemplate {
  return {
    id: ATESTADO_HCUFG_TEMPLATE_ID,
    name: ATESTADO_HCUFG_TEMPLATE_NAME,
    ownerId: 'pdrtorres',
    ownerName: 'pdrtorres',
    isOfficial: true,
    isCommunity: true,
    isBuiltIn: true,
    category: 'atestado',
    pdfBase64,
    pages: [{ widthPts: 595.28, heightPts: 841.89 }],
    fields: ATESTADO_HCUFG_FIELDS.map((f) => ({ ...f })),
    createdAt: '2026-12-01T12:00:00.000Z',
  };
}

let cachedBuiltTemplate: FormTemplate | null = null;

export async function loadOfficialAtestadoTemplate(): Promise<FormTemplate> {
  if (cachedBuiltTemplate) return cachedBuiltTemplate;
  const { ATESTADO_HCUFG_PDF_BASE64 } = await import('@/lib/atestadoPdfData');
  cachedBuiltTemplate = buildOfficialAtestadoTemplate(ATESTADO_HCUFG_PDF_BASE64);
  return cachedBuiltTemplate;
}

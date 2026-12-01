import type { FormField, FormTemplate, MedicationItem } from '@/types/formTemplate';
import { isAihTemplate, normalizeAihTemplate } from '@/lib/aihFieldsLayout';

export const CHECKED_VALUES = new Set(['true', 'sim', 'on', '1', 'x', 'yes', 'marcado']);

export type VerticalAlignMode = 'bottom' | 'middle' | 'top';
export type HalfSheetLayoutMode = 'half_blank_form' | 'half_empty_white' | 'full_original';

export interface GeneratePdfOptions {
  fieldFontSizes?: Record<string, number>;
  fieldAlignments?: Record<string, VerticalAlignMode>;
  globalFontSize?: number;
  halfSheetMode?: HalfSheetLayoutMode;
}

export interface BasePageLayout {
  pageIndex: number;
  sourcePageIndex: number;
  pageW: number;
  pageH: number;
  transformPortraitToHalf?: {
    offsetX: number;
    offsetYFromTop: number;
    drawW: number;
    drawH: number;
    srcW: number;
    srcH: number;
    scale: number;
  };
  clipLeftHalfLandscape?: {
    srcW: number;
    srcH: number;
    outHalfW: number;
    outW: number;
    outH: number;
  };
}

export interface CanonicalFieldGroup {
  key: string;
  label: string;
  primaryField: FormField;
  fields: FormField[];
}

export function todayBr(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDateBr(isoOrBrDate: string): string {
  if (!isoOrBrDate) return '';
  const parts = isoOrBrDate.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    const [y, m, d] = parts;
    return `${d}/${m}/${y}`;
  }
  return isoOrBrDate;
}

export function brDateToIso(br: string): string {
  const match = (br || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return '';
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function maskDateBrInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)}`;
}

/** Sanitizes text for WinAnsi (StandardFonts.Helvetica) so pdf-lib and jsPDF never crash or garble unsupported glyphs. */
export function sanitizeWinAnsi(str: string): string {
  return String(str || '')
    .replace(/\t/g, '  ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≠/g, '!=')
    // Remove characters outside Latin-1 / WinAnsi safe range
    .replace(/[^\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

/**
 * Strips "1ª Via", "2ª Via", "(Retenção da Farmácia)", "(Orientação ao Paciente)", "(cópia)", etc.
 * so that corresponding fields on 1st and 2nd copies share the same clean label.
 */
export function cleanViaLabel(rawLabel: string): string {
  const s = (rawLabel || '')
    .replace(
      /\(\s*(?:[^)]*\b(?:1[ªa°]?|2[ªa°]?|3[ªa°]?|primeira|segunda|terceira|via|c[oó]pia|reten[cç][aã]o|orienta[cç][aã]o|farm[aá]cia)\b[^)]*)\)/gi,
      ''
    )
    .replace(
      /\b(?:1[ªa°]?|2[ªa°]?|3[ªa°]?|primeira|segunda|terceira)\s*via\b(?:\s*[-–—:/|]\s*(?:reten[cç][aã]o(?:\s*da\s*farm[aá]cia)?|orienta[cç][aã]o(?:\s*ao\s*paciente)?|farm[aá]cia|paciente|comprador|fornecedor))?/gi,
      ''
    )
    .replace(/\bvia\s*(?:1|2|3|i|ii|iii|da\s*farm[aá]cia|do\s*paciente|farm[aá]cia|paciente)\b/gi, '')
    .replace(/\b(?:reten[cç][aã]o\s*da\s*farm[aá]cia|orienta[cç][aã]o\s*ao\s*paciente)\b/gi, '')
    .replace(/(?:\s*[-–—#]\s*[12]|\s*\(\s*[12]\s*\))$/g, '')
    .replace(/^[\s\-–—:/|]+|[\s\-–—:/|]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return s || (rawLabel || '').trim();
}

export function isPrescriptionField(field: FormField, template?: FormTemplate | null): boolean {
  if (field.type === 'prescription') return true;
  const lower = (field.label || '').toLowerCase();
  if (lower.includes('prescri')) return true;
  if (
    template?.category === 'receita' &&
    field.type === 'textarea' &&
    !lower.includes('emitente') &&
    !lower.includes('endere') &&
    !lower.includes('comprador') &&
    !lower.includes('fornecedor')
  ) {
    return true;
  }
  return false;
}

export function isRequestedExamsField(field: FormField, template?: FormTemplate | null): boolean {
  if (field.type === 'checkbox' || field.type === 'date' || field.type === 'prescription') return false;
  const lower = (field.label || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    lower === 'exames' ||
    lower === 'exame' ||
    lower.includes('exames solicitados') ||
    lower.includes('exame solicitado') ||
    lower.includes('solicitacao de exames') ||
    lower.includes('relacao de exames') ||
    lower.includes('lista de exames') ||
    lower.includes('procedimentos solicitados')
  ) {
    return true;
  }

  const tplNameLower = (template?.name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const isExamForm =
    template?.category === 'exames' ||
    template?.id === 'pedido_exames' ||
    tplNameLower.includes('exame') ||
    tplNameLower.includes('sadts') ||
    tplNameLower.includes('sadt');

  if (isExamForm) {
    if (lower.includes('exame') && !lower.includes('data')) {
      return true;
    }
    if (
      field.type === 'textarea' &&
      !lower.includes('indica') &&
      !lower.includes('justificativa') &&
      !lower.includes('hipotese') &&
      !lower.includes('diagnostico') &&
      !lower.includes('motivo') &&
      !lower.includes('sintoma') &&
      !lower.includes('observa') &&
      !lower.includes('historia') &&
      !lower.includes('resumo') &&
      !lower.includes('emitente') &&
      !lower.includes('endere')
    ) {
      return true;
    }
  }

  return false;
}

export function isDateField(field: FormField): boolean {
  if (field.type === 'date') return true;
  const lower = (field.label || '').toLowerCase();
  return (
    lower === 'data' ||
    lower.includes('data d') ||
    lower.includes('data solic') ||
    lower.includes('data emiss') ||
    lower.includes('nascimento')
  );
}

export function isRequestDateField(field: FormField): boolean {
  if (!isDateField(field)) return false;
  const lower = (field.label || '').toLowerCase();
  return (
    !lower.includes('nascimento') &&
    !lower.includes('fornecedor') &&
    !lower.includes('comprador') &&
    !lower.includes('dispensa') &&
    !lower.includes('entrega')
  );
}

export function getDefaultFieldFontSize(field: FormField, fallback = 10): number {
  if (field.fontSize !== undefined) return field.fontSize;
  return isRequestDateField(field) ? 12.06 : fallback;
}

export function getDefaultFieldAlignment(field: FormField): VerticalAlignMode {
  return field.slashDateSlots || field.combCells || field.combCellX ? 'middle' : 'bottom';
}

export function isReceitaTemplate(template?: FormTemplate | null): boolean {
  if (!template) return false;
  if (template.category === 'receita') return true;
  const nameLower = (template.name || '').toLowerCase();
  if (nameLower.includes('receit') || nameLower.includes('prescri')) return true;
  return (template.fields || []).some(
    (f) => f.type === 'prescription' || (f.label || '').toLowerCase().includes('prescri')
  );
}

export function isControleEspecialTemplate(template?: FormTemplate | null): boolean {
  if (!template) return false;
  const norm = `${template.id || ''} ${template.name || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    norm.includes('controle') ||
    norm.includes('especial') ||
    norm.includes('notifica') ||
    norm.includes('azul') ||
    norm.includes('amarela') ||
    norm.includes('duas vias') ||
    norm.includes('2 vias') ||
    norm.includes('antimicrobiano') ||
    norm.includes('psicotrop') ||
    norm.includes('retencao')
  ) {
    return true;
  }

  if (norm.includes('simples') || norm.includes('exame')) {
    return false;
  }

  const firstPage = template.pages?.[0];
  const isLandscape = firstPage ? firstPage.widthPts > firstPage.heightPts : false;
  if (isReceitaTemplate(template) && isLandscape) {
    const hasLeftField = (template.fields || []).some((f) => f.xNorm < 0.48);
    const hasRightField = (template.fields || []).some((f) => f.xNorm >= 0.48);
    if (hasLeftField && hasRightField) {
      return true;
    }
  }

  return false;
}

export function isExamFormTemplate(template?: FormTemplate | null): boolean {
  if (!template) return false;
  if (template.category === 'exames' || template.id === 'pedido_exames') return true;
  const norm = `${template.id || ''} ${template.name || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (norm.includes('exame') || norm.includes('sadt') || norm.includes('laborat')) {
    return true;
  }
  return (template.fields || []).some((f) => isRequestedExamsField(f, template));
}

export function isHalfSheetSingleViaTemplate(template?: FormTemplate | null): boolean {
  if (!template) return false;
  if (isControleEspecialTemplate(template)) return false;
  return isReceitaTemplate(template) || isExamFormTemplate(template);
}

export function ensureReceitaDateField(template: FormTemplate): FormTemplate {
  if (!isReceitaTemplate(template)) return template;

  const hasRequestDate = (template.fields || []).some(
    (f) => isDateField(f) && !(f.label || '').toLowerCase().includes('nascimento')
  );
  if (hasRequestDate) return template;

  const prescFields = (template.fields || []).filter((f) => isPrescriptionField(f, template));
  const extraDateFields: FormField[] = [];

  if (prescFields.length > 0) {
    prescFields.forEach((pf, idx) => {
      const suggestedY = Math.min(0.92, Math.max(0.84, pf.yNorm + pf.hNorm + 0.035));
      extraDateFields.push({
        id: idx === 0 ? 'f_data_solicitacao' : `f_data_solicitacao_${idx + 1}`,
        label: 'Data de Solicitação',
        type: 'date',
        page: pf.page || 0,
        xNorm: Math.min(0.8, pf.xNorm + 0.12),
        yNorm: suggestedY,
        wNorm: Math.min(0.24, pf.wNorm * 0.45),
        hNorm: 0.026,
        fontSize: 12.06,
      });
    });
  } else {
    extraDateFields.push({
      id: 'f_data_solicitacao',
      label: 'Data de Solicitação',
      type: 'date',
      page: 0,
      xNorm: 0.21,
      yNorm: 0.915,
      wNorm: 0.24,
      hNorm: 0.026,
      fontSize: 12.06,
    });
  }

  return {
    ...template,
    fields: [...template.fields, ...extraDateFields],
  };
}

export function getCanonicalFieldInfo(
  field: FormField,
  template?: FormTemplate | null
): { key: string; label: string } {
  if (isAihTemplate(template)) {
    return { key: field.id, label: field.label };
  }
  if (isPrescriptionField(field, template)) {
    return { key: '__prescription__', label: 'Prescrição' };
  }
  if (isRequestedExamsField(field, template)) {
    return { key: '__requested_exams__', label: cleanViaLabel(field.label) || 'Exames Solicitados' };
  }

  const cleaned = cleanViaLabel(field.label);
  let norm = cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(do|da|de|dos|das|o|a|no|na)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (norm === 'paciente' || norm === 'nome paciente' || norm === 'paciente nome completo') {
    norm = 'nome paciente';
  } else if (norm === 'endereco' || norm === 'endereco paciente') {
    norm = 'endereco paciente';
  } else if (
    norm === 'emitente' ||
    norm === 'identificacao emitente' ||
    norm === 'identificacao emitente medico'
  ) {
    norm = 'identificacao emitente';
  } else if (
    (field.type === 'date' || isDateField(field)) &&
    (norm === 'data' ||
      norm === 'data pedido' ||
      norm === 'data receita' ||
      norm === 'data emissao' ||
      norm === 'data solicitacao' ||
      norm === 'data atendimento')
  ) {
    return {
      key: 'date::data_solicitacao',
      label: 'Data de Solicitação',
    };
  }

  return {
    key: `${field.type}::${norm || field.id}`,
    label: cleaned,
  };
}

export function groupMirroredFields(
  fields: FormField[],
  template?: FormTemplate | null
): CanonicalFieldGroup[] {
  const groups: CanonicalFieldGroup[] = [];
  const map = new Map<string, CanonicalFieldGroup>();

  for (const field of fields) {
    const { key, label } = getCanonicalFieldInfo(field, template);
    const existing = map.get(key);
    if (existing) {
      existing.fields.push(field);
    } else {
      const group: CanonicalFieldGroup = {
        key,
        label,
        primaryField: field,
        fields: [field],
      };
      map.set(key, group);
      groups.push(group);
    }
  }

  return groups;
}

export function resolveMirroredFormData(
  rawTemplate: FormTemplate,
  values: Record<string, string>,
  opts?: GeneratePdfOptions
) {
  const template = normalizeAihTemplate(ensureReceitaDateField(rawTemplate));
  const halfSheetMode: HalfSheetLayoutMode = opts?.halfSheetMode || 'half_blank_form';
  const useHalfSheet =
    isHalfSheetSingleViaTemplate(template) && halfSheetMode !== 'full_original';

  const mirroredValues: Record<string, string> = { ...values };
  const mirroredFontSizes: Record<string, number> = { ...(opts?.fieldFontSizes || {}) };
  const mirroredAlignments: Record<string, VerticalAlignMode> = { ...(opts?.fieldAlignments || {}) };
  const groups = groupMirroredFields(template.fields, template);

  for (const group of groups) {
    if (group.fields.length <= 1) continue;
    const populatedField = group.fields.find(
      (f) => mirroredValues[f.id] !== undefined && mirroredValues[f.id] !== ''
    );
    if (populatedField) {
      const val = mirroredValues[populatedField.id];
      for (const f of group.fields) {
        if (!mirroredValues[f.id]) {
          mirroredValues[f.id] = val;
        }
      }
    }
    const primarySize = mirroredFontSizes[group.primaryField.id];
    if (primarySize !== undefined) {
      for (const f of group.fields) {
        if (mirroredFontSizes[f.id] === undefined) {
          mirroredFontSizes[f.id] = primarySize;
        }
      }
    }
    const primaryAlign = mirroredAlignments[group.primaryField.id];
    if (primaryAlign !== undefined) {
      for (const f of group.fields) {
        if (mirroredAlignments[f.id] === undefined) {
          mirroredAlignments[f.id] = primaryAlign;
        }
      }
    }
  }

  return {
    template,
    halfSheetMode,
    useHalfSheet,
    mirroredValues,
    mirroredFontSizes,
    mirroredAlignments,
  };
}

/** Formats structured MedicationItem[] into the standardized Brazilian prescription text block. */
export function formatMedicationsToText(medications: MedicationItem[]): string {
  const valid = medications.filter((m) => m.item.trim() || m.posologia.trim());
  if (valid.length === 0) return '';

  let text = '';
  const vias = Array.from(new Set<string>(valid.map((m) => (m.via || 'Oral').trim())));
  let globalIdx = 1;

  vias.forEach((via) => {
    text += `USO ${via.toUpperCase()}\n\n`;
    valid
      .filter((m) => (m.via || 'Oral').trim() === via)
      .forEach((med) => {
        const itemTitle = med.item.trim() || 'Medicamento';
        const qtd = (med.quantidade || '').trim();
        let line = `${globalIdx}) ${itemTitle} `;
        if (qtd) {
          let dashes = 72 - line.length - qtd.length;
          if (dashes < 5) dashes = 5;
          line += '-'.repeat(dashes) + ' ' + qtd;
        }
        text += line + '\n';
        if (med.posologia.trim()) {
          text += `   ${med.posologia.trim()}\n`;
        }
        text += '\n';
        globalIdx++;
      });
  });

  return text.trim();
}

export function parseSlashDateParts(cleanVal: string): [string, string, string] | null {
  const slashMatch = cleanVal.match(/^(\d{1,2})[/\-.\s]+(\d{1,2})[/\-.\s]+(\d{2,4})$/);
  if (slashMatch) {
    return [slashMatch[1].padStart(2, '0'), slashMatch[2].padStart(2, '0'), slashMatch[3]];
  }
  const digitsOnly = cleanVal.replace(/\D/g, '');
  if (digitsOnly.length >= 6) {
    return [digitsOnly.slice(0, 2), digitsOnly.slice(2, 4), digitsOnly.slice(4, 8)];
  }
  return null;
}

export function getCombCellBoundsNorm(field: FormField): number[] | null {
  if (field.combCellX && field.combCellX.length >= 2) {
    return field.combCellX;
  }
  if (field.combCells && field.combCells > 0) {
    const total = field.combCells;
    return Array.from({ length: total + 1 }, (_, idx) => field.xNorm + (field.wNorm * idx) / total);
  }
  return null;
}

export function parseRequestedExamItems(rawText: string): string[] {
  return String(rawText)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:\d+\s*[.)\-–—:]\s*|[-•*]\s*)/, '').trim())
    .filter(Boolean);
}

export function computeRequestedExamArea(
  field: FormField,
  template: FormTemplate,
  refW: number,
  refH: number
): { effectiveWNorm: number; effectiveHNorm: number } {
  const isLandscapePage = refW > refH;
  const safeRightXNorm = isLandscapePage ? (field.xNorm < 0.48 ? 0.476 : 0.976) : 0.94;
  const maxAvailableWNorm = Math.max(0.08, safeRightXNorm - field.xNorm);
  const effectiveWNorm =
    field.wNorm < maxAvailableWNorm * 0.65
      ? maxAvailableWNorm
      : Math.min(field.wNorm, maxAvailableWNorm);

  const fieldsBelow = template.fields.filter(
    (other) =>
      other.page === field.page &&
      other.id !== field.id &&
      other.yNorm > field.yNorm + 0.02 &&
      Math.abs(other.xNorm - field.xNorm) < 0.38
  );
  const nearestBelowYNorm =
    fieldsBelow.length > 0 ? Math.min(...fieldsBelow.map((o) => o.yNorm)) : 0.87;
  const effectiveHNorm = Math.max(field.hNorm, nearestBelowYNorm - 0.015 - field.yNorm);

  return { effectiveWNorm, effectiveHNorm };
}

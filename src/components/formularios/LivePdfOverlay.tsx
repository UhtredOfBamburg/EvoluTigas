import React, { useMemo } from 'react';
import type { FormField, FormTemplate } from '@/types/formTemplate';
import {
  CHECKED_VALUES,
  formatDateBr,
  isDateField,
  isRequestedExamsField,
  resolveMirroredFormData,
  sanitizeWinAnsi,
  type BasePageLayout,
  type HalfSheetLayoutMode,
  type VerticalAlignMode,
} from '@/lib/generateFilledPdf';

export interface LiveOverlayPayload {
  template: FormTemplate;
  values: Record<string, string>;
  fieldFontSizes?: Record<string, number>;
  fieldAlignments?: Record<string, VerticalAlignMode>;
  halfSheetMode?: HalfSheetLayoutMode;
}

interface LivePdfOverlayProps {
  pageNumber: number;
  pageWidthPts: number;
  pageHeightPts: number;
  baseLayout?: BasePageLayout;
  overlay: LiveOverlayPayload;
}

function parseSlashDateParts(cleanVal: string): [string, string, string] | null {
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

export const LivePdfOverlay = React.memo(function LivePdfOverlay({
  pageNumber,
  pageWidthPts,
  pageHeightPts,
  baseLayout,
  overlay,
}: LivePdfOverlayProps) {
  const sourcePageIdx = baseLayout ? baseLayout.sourcePageIndex : pageNumber - 1;
  const pageW = baseLayout?.pageW || pageWidthPts;
  const pageH = baseLayout?.pageH || pageHeightPts;

  const resolved = useMemo(
    () =>
      resolveMirroredFormData(overlay.template, overlay.values, {
        fieldFontSizes: overlay.fieldFontSizes,
        fieldAlignments: overlay.fieldAlignments,
        halfSheetMode: overlay.halfSheetMode,
      }),
    [
      overlay.template,
      overlay.values,
      overlay.fieldFontSizes,
      overlay.fieldAlignments,
      overlay.halfSheetMode,
    ]
  );

  const { template, useHalfSheet, mirroredValues, mirroredFontSizes, mirroredAlignments } = resolved;

  const pageFields = useMemo(
    () => template.fields.filter((f) => f.page === sourcePageIdx),
    [template.fields, sourcePageIdx]
  );

  const portraitHalf = baseLayout?.transformPortraitToHalf;
  const clipHalf = baseLayout?.clipLeftHalfLandscape;

  // Determine the bounding coordinate box (either full final sheet or scaled 1st half for portrait templates)
  const regionLeftPct = portraitHalf ? (portraitHalf.offsetX / pageW) * 100 : 0;
  const regionTopPct = portraitHalf ? (portraitHalf.offsetYFromTop / pageH) * 100 : 0;
  const regionWidthPct = portraitHalf ? (portraitHalf.drawW / pageW) * 100 : 100;
  const regionHeightPct = portraitHalf ? (portraitHalf.drawH / pageH) * 100 : 100;

  const coordScale = portraitHalf ? portraitHalf.scale : 1;
  const refW = portraitHalf ? portraitHalf.srcW : pageW;
  const refH = portraitHalf ? portraitHalf.srcH : pageH;

  const ptToCqw = (pt: number) => `${((pt * coordScale) / pageW) * 100}cqw`;

  const renderField = (field: FormField) => {
    const raw = mirroredValues[field.id];
    if (raw === undefined || raw === null || raw === '') return null;

    if ((useHalfSheet || clipHalf) && refW > refH && field.xNorm >= 0.5 && !portraitHalf) {
      return null;
    }

    const defaultPt =
      isDateField(field) && !(field.label || '').toLowerCase().includes('nascimento') ? 12.06 : 10;
    const fontSize = Number(mirroredFontSizes[field.id] ?? field.fontSize ?? defaultPt);

    const alignMode: VerticalAlignMode =
      mirroredAlignments[field.id] ||
      (field.slashDateSlots || field.combCells || field.combCellX ? 'middle' : 'bottom');

    const alignItemsClass =
      alignMode === 'top'
        ? 'items-start'
        : alignMode === 'middle'
        ? 'items-center'
        : 'items-end';

    // Convert normalized coords relative to the region container
    const leftPct = clipHalf ? field.xNorm * (clipHalf.outHalfW / (clipHalf.srcW / 2)) * (clipHalf.srcW / clipHalf.outW) * 100 : field.xNorm * 100;
    const widthPct = clipHalf ? field.wNorm * (clipHalf.outHalfW / (clipHalf.srcW / 2)) * (clipHalf.srcW / clipHalf.outW) * 100 : field.wNorm * 100;
    const topPct = field.yNorm * 100;
    const heightPct = field.hNorm * 100;

    // 1. Checkbox
    if (field.type === 'checkbox') {
      if (!CHECKED_VALUES.has(String(raw).toLowerCase().trim())) return null;
      const boxHPts = field.hNorm * refH;
      const markPt = Math.max(6.5, Math.min(fontSize + 0.5, boxHPts * 0.92));
      return (
        <div
          key={field.id}
          style={{
            left: `${leftPct}%`,
            top: `${topPct}%`,
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            fontSize: ptToCqw(markPt),
            lineHeight: 1,
          }}
          className="absolute flex items-center justify-center font-bold text-black select-none"
        >
          X
        </div>
      );
    }

    const value = field.type === 'date' ? formatDateBr(raw) : raw;

    // 2. Slash date slots (DD / MM / AAAA)
    if (field.slashDateSlots && field.slashDateSlots.length === 6) {
      const cleanVal = sanitizeWinAnsi(String(value)).trim();
      const parts = parseSlashDateParts(cleanVal);
      if (parts) {
        const [dL, dR, mL, mR, yL, yR] = field.slashDateSlots;
        const boxHPts = field.hNorm * refH;
        const effSize = Math.min(fontSize, Math.max(6.5, boxHPts * 0.82));
        const slots: Array<[number, number, string]> = [
          [dL, dR, parts[0]],
          [mL, mR, parts[1]],
          [yL, yR, parts[2]],
        ];
        return (
          <React.Fragment key={field.id}>
            {slots.map(([sL, sR, textPart], idx) => (
              <div
                key={`${field.id}_slot_${idx}`}
                style={{
                  left: `${sL * 100}%`,
                  top: `${topPct}%`,
                  width: `${Math.max(0.5, (sR - sL) * 100)}%`,
                  height: `${heightPct}%`,
                  fontSize: ptToCqw(effSize),
                  color: '#0A0A14',
                }}
                className={`absolute flex justify-center whitespace-nowrap overflow-hidden ${alignItemsClass}`}
              >
                {textPart}
              </div>
            ))}
          </React.Fragment>
        );
      }
    }

    // 3. Comb cells (AIH / CNES / CNS / CPF / SIGTAP / CEP / Tel)
    if ((field.combCellX && field.combCellX.length >= 2) || (field.combCells && field.combCells > 0)) {
      const cellBoundsNorm: number[] =
        field.combCellX && field.combCellX.length >= 2
          ? field.combCellX
          : Array.from(
              { length: (field.combCells || 1) + 1 },
              (_, idx) => field.xNorm + (field.wNorm * idx) / (field.combCells || 1)
            );
      const cellCount = cellBoundsNorm.length - 1;
      const digitsOnly = field.combDigitsOnly !== false;
      const cleanedComb = digitsOnly
        ? sanitizeWinAnsi(String(value)).replace(/[^0-9]/g, '')
        : sanitizeWinAnsi(String(value)).replace(/\s+/g, '').toUpperCase();

      if (cleanedComb.length > 0 && cellCount > 0) {
        const boxHPts = field.hNorm * refH;
        const minCellWPts = Math.min(
          ...Array.from({ length: cellCount }, (_, i) =>
            Math.max(4, (cellBoundsNorm[i + 1] - cellBoundsNorm[i]) * refW)
          )
        );
        const effSize = Math.min(
          fontSize,
          Math.max(6.5, minCellWPts * 1.1),
          Math.max(6.5, boxHPts * 0.85)
        );
        const chars = cleanedComb.slice(0, cellCount).split('');

        return (
          <React.Fragment key={field.id}>
            {chars.map((ch, idx) => {
              const cL = cellBoundsNorm[idx] * 100;
              const cW = (cellBoundsNorm[idx + 1] - cellBoundsNorm[idx]) * 100;
              return (
                <div
                  key={`${field.id}_comb_${idx}`}
                  style={{
                    left: `${cL}%`,
                    top: `${topPct}%`,
                    width: `${cW}%`,
                    height: `${heightPct}%`,
                    fontSize: ptToCqw(effSize),
                    color: '#0A0A14',
                  }}
                  className={`absolute flex justify-center leading-none ${alignItemsClass}`}
                >
                  {ch}
                </div>
              );
            })}
          </React.Fragment>
        );
      }
    }

    // 4. Requested Exams (2-column numbered list matching generateFilledPdf.ts)
    if (isRequestedExamsField(field, template)) {
      const rawItems = String(value)
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:\d+\s*[.)\-–—:]\s*|[-•*]\s*)/, '').trim())
        .filter(Boolean);
      if (rawItems.length === 0) return null;

      const isLandscapePage = refW > refH;
      const safeRightXNorm = isLandscapePage
        ? field.xNorm < 0.48
          ? 0.476
          : 0.976
        : 0.94;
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

      const splitIdx = Math.ceil(rawItems.length / 2);
      const col1Items = rawItems.slice(0, splitIdx);
      const col2Items = rawItems.slice(splitIdx);

      return (
        <div
          key={field.id}
          style={{
            left: `${leftPct}%`,
            top: `${topPct}%`,
            width: `${effectiveWNorm * 100}%`,
            height: `${effectiveHNorm * 100}%`,
            fontSize: ptToCqw(fontSize),
            lineHeight: 1.24,
            color: '#0A0A14',
            paddingLeft: ptToCqw(4),
            paddingRight: ptToCqw(4),
            columnGap: ptToCqw(12),
          }}
          className="absolute grid grid-cols-2 items-start overflow-hidden"
        >
          <div className="min-w-0 space-y-0">
            {col1Items.map((item, i) => (
              <div key={i} className="break-words">
                {i + 1}. {sanitizeWinAnsi(item)}
              </div>
            ))}
          </div>
          <div className="min-w-0 space-y-0">
            {col2Items.map((item, i) => (
              <div key={i} className="break-words">
                {splitIdx + i + 1}. {sanitizeWinAnsi(item)}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // 5. Standard Single-line (text/date) or Multi-line (textarea/prescription)
    const isSingleLine = field.type === 'text' || field.type === 'date';
    const safeText = sanitizeWinAnsi(String(value));

    if (isSingleLine) {
      return (
        <div
          key={field.id}
          style={{
            left: `${leftPct}%`,
            top: `${topPct}%`,
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            fontSize: ptToCqw(fontSize),
            lineHeight: 1.05,
            color: '#0A0A14',
            paddingLeft: ptToCqw(2),
            paddingRight: ptToCqw(2),
            paddingBottom: alignMode === 'bottom' ? ptToCqw(1.5) : undefined,
            paddingTop: alignMode === 'top' ? ptToCqw(1) : undefined,
          }}
          className={`absolute flex ${alignItemsClass} whitespace-nowrap overflow-hidden`}
        >
          <span className="truncate">{safeText}</span>
        </div>
      );
    }

    return (
      <div
        key={field.id}
        style={{
          left: `${leftPct}%`,
          top: `${topPct}%`,
          width: `${widthPct}%`,
          height: `${heightPct}%`,
          fontSize: ptToCqw(fontSize),
          lineHeight: 1.22,
          color: '#0A0A14',
          paddingLeft: ptToCqw(2),
          paddingRight: ptToCqw(2),
          paddingTop: ptToCqw(1),
          whiteSpace: 'pre-wrap',
          overflowWrap: 'break-word',
          wordBreak: 'break-word',
        }}
        className="absolute overflow-hidden"
      >
        {safeText}
      </div>
    );
  };

  return (
    <div
      style={{
        left: `${regionLeftPct}%`,
        top: `${regionTopPct}%`,
        width: `${regionWidthPct}%`,
        height: `${regionHeightPct}%`,
        fontFamily: 'Helvetica, Arial, sans-serif',
      }}
      className="pointer-events-none absolute overflow-hidden"
    >
      {pageFields.map(renderField)}
    </div>
  );
});

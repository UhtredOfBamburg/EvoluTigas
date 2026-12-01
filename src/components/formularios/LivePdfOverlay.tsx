import React, { useMemo } from 'react';
import type { FormField, FormTemplate } from '@/types/formTemplate';
import {
  CHECKED_VALUES,
  computeRequestedExamArea,
  formatDateBr,
  getCombCellBoundsNorm,
  getDefaultFieldAlignment,
  getDefaultFieldFontSize,
  isRequestedExamsField,
  parseRequestedExamItems,
  parseSlashDateParts,
  resolveMirroredFormData,
  sanitizeWinAnsi,
  type BasePageLayout,
  type HalfSheetLayoutMode,
  type VerticalAlignMode,
} from '@/lib/formFieldHelpers';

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

interface PrecomputedFieldGeometry {
  combBoundsNorm: number[] | null;
  combCount: number;
  combMinCellWPts: number;
  examArea: { effectiveWNorm: number; effectiveHNorm: number } | null;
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

  const regionLeftPct = portraitHalf ? (portraitHalf.offsetX / pageW) * 100 : 0;
  const regionTopPct = portraitHalf ? (portraitHalf.offsetYFromTop / pageH) * 100 : 0;
  const regionWidthPct = portraitHalf ? (portraitHalf.drawW / pageW) * 100 : 100;
  const regionHeightPct = portraitHalf ? (portraitHalf.drawH / pageH) * 100 : 100;

  const coordScale = portraitHalf ? portraitHalf.scale : 1;
  const refW = portraitHalf ? portraitHalf.srcW : pageW;
  const refH = portraitHalf ? portraitHalf.srcH : pageH;

  // Precompute static comb cell bounds & exam box bounds once per template/page size instead of per keystroke
  const fieldGeometryMap = useMemo(() => {
    const map = new Map<string, PrecomputedFieldGeometry>();
    for (const f of pageFields) {
      const combBoundsNorm = getCombCellBoundsNorm(f);
      let combCount = 0;
      let combMinCellWPts = 0;
      if (combBoundsNorm && combBoundsNorm.length >= 2) {
        combCount = combBoundsNorm.length - 1;
        combMinCellWPts = combBoundsNorm.slice(0, combCount).reduce(
          (minW, startX, idx) => Math.min(minW, Math.max(4, (combBoundsNorm[idx + 1] - startX) * refW)),
          Infinity
        );
      }
      const examArea = isRequestedExamsField(f, template)
        ? computeRequestedExamArea(f, template, refW, refH)
        : null;
      map.set(f.id, { combBoundsNorm, combCount, combMinCellWPts, examArea });
    }
    return map;
  }, [pageFields, template, refW, refH]);

  const ptToCqw = (pt: number) => `${((pt * coordScale) / pageW) * 100}cqw`;

  const renderField = (field: FormField) => {
    const raw = mirroredValues[field.id];
    if (raw === undefined || raw === null || raw === '') return null;

    if ((useHalfSheet || clipHalf) && refW > refH && field.xNorm >= 0.5 && !portraitHalf) {
      return null;
    }

    const fontSize = Number(mirroredFontSizes[field.id] ?? getDefaultFieldFontSize(field));
    const alignMode: VerticalAlignMode =
      mirroredAlignments[field.id] || getDefaultFieldAlignment(field);

    const alignItemsClass =
      alignMode === 'top'
        ? 'items-start'
        : alignMode === 'middle'
        ? 'items-center'
        : 'items-end';

    const leftPct = clipHalf
      ? field.xNorm * (clipHalf.outHalfW / (clipHalf.srcW / 2)) * (clipHalf.srcW / clipHalf.outW) * 100
      : field.xNorm * 100;
    const widthPct = clipHalf
      ? field.wNorm * (clipHalf.outHalfW / (clipHalf.srcW / 2)) * (clipHalf.srcW / clipHalf.outW) * 100
      : field.wNorm * 100;
    const topPct = field.yNorm * 100;
    const heightPct = field.hNorm * 100;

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

    const geom = fieldGeometryMap.get(field.id);

    if (geom?.combBoundsNorm && geom.combCount > 0) {
      const digitsOnly = field.combDigitsOnly !== false;
      const cleanedComb = digitsOnly
        ? sanitizeWinAnsi(String(value)).replace(/[^0-9]/g, '')
        : sanitizeWinAnsi(String(value)).replace(/\s+/g, '').toUpperCase();

      if (cleanedComb.length > 0) {
        const boxHPts = field.hNorm * refH;
        const effSize = Math.min(
          fontSize,
          Math.max(6.5, geom.combMinCellWPts * 1.1),
          Math.max(6.5, boxHPts * 0.85)
        );
        const chars = cleanedComb.slice(0, geom.combCount).split('');

        return (
          <React.Fragment key={field.id}>
            {chars.map((ch, idx) => {
              const cL = geom.combBoundsNorm![idx] * 100;
              const cW = (geom.combBoundsNorm![idx + 1] - geom.combBoundsNorm![idx]) * 100;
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

    if (geom?.examArea) {
      const rawItems = parseRequestedExamItems(value);
      if (rawItems.length === 0) return null;

      const splitIdx = Math.ceil(rawItems.length / 2);
      const col1Items = rawItems.slice(0, splitIdx);
      const col2Items = rawItems.slice(splitIdx);

      return (
        <div
          key={field.id}
          style={{
            left: `${leftPct}%`,
            top: `${topPct}%`,
            width: `${geom.examArea.effectiveWNorm * 100}%`,
            height: `${geom.examArea.effectiveHNorm * 100}%`,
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

    const isSingleLine = field.type === 'text' || field.type === 'date';
    const safeText = sanitizeWinAnsi(String(value));
    const hAlign = field.textAlign || 'left';
    const justifyClass =
      hAlign === 'center' ? 'justify-center' : hAlign === 'right' ? 'justify-end' : 'justify-start';
    const coverBgStyle = field.coverBackground ? { backgroundColor: '#FFFFFF' } : {};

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
            textAlign: hAlign,
            ...coverBgStyle,
          }}
          className={`absolute flex ${alignItemsClass} ${justifyClass} whitespace-nowrap overflow-hidden`}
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
          lineHeight: field.lineHeight ?? 1.22,
          color: '#0A0A14',
          paddingLeft: ptToCqw(2),
          paddingRight: ptToCqw(2),
          paddingTop: ptToCqw(1),
          whiteSpace: 'pre-wrap',
          overflowWrap: 'break-word',
          wordBreak: 'break-word',
          textAlign: hAlign,
          ...coverBgStyle,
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

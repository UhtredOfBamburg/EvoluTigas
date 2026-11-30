import {
  ageInDays,
  calculateAll,
  classifyAll,
  correctedAgeInDays,
  formatAge,
  loadTable,
  lookupLms,
  type AgeResult,
  type ChartSet,
  type ClassificationSeverity,
  type GmfcsLevel,
  type Indicator,
  type LmsRow,
  type Sex,
  type ZScoreResult,
} from '@pedi-growth/core';

export type PedzSex = 'M' | 'F';
export type PedzReference = 'OMS' | 'ZEMEL' | 'BROOKS';
export type PedzCurveMode = 'zscore' | 'percentile';
export type PedzAgeBand = '0-2' | '0-5' | '5-10' | '6-18' | '5-19' | '2-20';
export type PedzHeightPosture = 'padrao' | 'em_pe_menor2' | 'deitada_maior2';

export interface GrowthCurvePoint {
  x: number;
  zNeg3?: number;
  zNeg2?: number;
  zNeg1?: number;
  z0?: number;
  zPos1?: number;
  zPos2?: number;
  zPos3?: number;
  p3?: number;
  p15?: number;
  p50?: number;
  p85?: number;
  p97?: number;
}

export interface PedzChartSpec {
  id: string;
  indicator: Indicator;
  title: string;
  subtitle: string;
  xAxisLabel: string;
  yAxisLabel: string;
  unit: string;
  xUnitSuffix: string;
  xTicks?: number[];
  data: GrowthCurvePoint[];
  patientPoint: {
    x: number;
    value: number;
    zScore?: number;
    percentile?: number;
  } | null;
}

export interface PedzClassificationPt {
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
}

export interface PedzIndicatorSummary {
  indicator: Indicator;
  title: string;
  valueDisplay: string;
  unit: string;
  zScore: number;
  percentile: number;
  classification: PedzClassificationPt;
}

export interface PedzAssessmentBundle {
  sex: PedzSex;
  reference: PedzReference;
  gmfcsLevel?: GmfcsLevel;
  age: AgeResult;
  effectiveDays: number;
  effectiveMonths: number;
  effectiveYears: number;
  chronologicalLabelPt: string;
  correctedLabelPt?: string;
  weightKg: number | null;
  heightRawCm: number | null;
  heightAdjustedCm: number | null;
  postureNote?: string;
  headCircumferenceCm: number | null;
  bmi: number | null;
  indicators: PedzIndicatorSummary[];
}

export const DAYS_PER_MONTH = 30.4375;
export const DAYS_PER_YEAR = 365.25;
const MS_PER_DAY = 86_400_000;

const Z_FOR_PERCENTILE = {
  p3: -1.8807936,
  p15: -1.0364334,
  p50: 0,
  p85: 1.0364334,
  p97: 1.8807936,
} as const;

export const GMFCS_OPTIONS: Array<{ value: GmfcsLevel; label: string }> = [
  { value: 1, label: 'GMFCS I — Anda sem limitações' },
  { value: 2, label: 'GMFCS II — Anda com limitações' },
  { value: 3, label: 'GMFCS III — Anda com dispositivo auxiliar' },
  { value: 4, label: 'GMFCS IV — Mobilidade com cadeira/suporte' },
  { value: '5-oral', label: 'GMFCS V — Dependente (via oral)' },
  { value: '5-tube', label: 'GMFCS V — Dependente (sonda/GTT)' },
];

export const AGE_BAND_OPTIONS_BY_REF: Record<PedzReference, Array<{ id: PedzAgeBand; label: string }>> = {
  OMS: [
    { id: '0-2', label: '0 a 2 anos' },
    { id: '0-5', label: '0 a 5 anos' },
    { id: '5-10', label: '5 a 10 anos' },
    { id: '6-18', label: '6 a 18 anos' },
    { id: '5-19', label: '5 a 19 anos' },
  ],
  ZEMEL: [
    { id: '0-5', label: '0 a 5 anos' },
    { id: '6-18', label: '6 a 18 anos' },
    { id: '2-20', label: '0 a 18 anos' },
  ],
  BROOKS: [
    { id: '0-5', label: '2 a 5 anos' },
    { id: '6-18', label: '6 a 18 anos' },
    { id: '2-20', label: '2 a 20 anos' },
  ],
};

const PT_AGE_STRINGS = {
  years: (n: number) => (n === 1 ? '1 ano' : `${n} anos`),
  months: (n: number) => (n === 1 ? '1 mês' : `${n} meses`),
  days: (n: number) => (n === 1 ? '1 dia' : `${n} dias`),
  and: 'e',
};

export function parsePtNumber(raw: string): number | undefined {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function formatZScorePt(z: number): string {
  const rounded = Math.round(z * 100) / 100 || 0;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(2).replace('.', ',')}`;
}

export function formatNumberPt(val: number, decimals = 1): string {
  return val.toFixed(decimals).replace('.', ',');
}

export function referenceToChartSet(ref: PedzReference): ChartSet {
  if (ref === 'ZEMEL') return 'down-syndrome';
  if (ref === 'BROOKS') return 'cerebral-palsy';
  return 'who-standard';
}

export function suggestDefaultAgeBand(ref: PedzReference, effectiveMonths: number): PedzAgeBand {
  if (ref === 'OMS') {
    if (effectiveMonths <= 24) return '0-2';
    if (effectiveMonths <= 60) return '0-5';
    if (effectiveMonths <= 120) return '6-18';
    return effectiveMonths <= 216 ? '6-18' : '5-19';
  }
  if (ref === 'ZEMEL') {
    return effectiveMonths <= 60 ? '0-5' : '6-18';
  }
  if (effectiveMonths <= 60) return '0-5';
  return effectiveMonths <= 216 ? '6-18' : '2-20';
}

/**
 * Exact inverse Box-Cox LMS value for a given Z-score.
 * Matches WHO methodology (including |Z| > 3 linear tail if ever queried).
 */
export function lmsValueAtZ(lms: LmsRow, z: number): number {
  const { L, M, S } = lms;
  if (M <= 0 || S <= 0) return NaN;

  const coreValue = (zVal: number) => {
    if (Math.abs(L) < 1e-10) {
      return M * Math.exp(S * zVal);
    }
    const inner = 1 + L * S * zVal;
    return inner > 0 ? M * Math.pow(inner, 1 / L) : NaN;
  };

  if (Math.abs(z) <= 3) {
    return coreValue(z);
  }

  const sd3 = coreValue(z > 0 ? 3 : -3);
  const sd2 = coreValue(z > 0 ? 2 : -2);
  const span = Math.abs(sd3 - sd2);
  return z > 0 ? sd3 + (z - 3) * span : sd3 - (Math.abs(z) - 3) * span;
}

function buildCurvePoint(x: number, lms: LmsRow): GrowthCurvePoint | null {
  const zNeg3 = lmsValueAtZ(lms, -3);
  const zNeg2 = lmsValueAtZ(lms, -2);
  const zNeg1 = lmsValueAtZ(lms, -1);
  const z0 = lmsValueAtZ(lms, 0);
  const zPos1 = lmsValueAtZ(lms, 1);
  const zPos2 = lmsValueAtZ(lms, 2);
  const zPos3 = lmsValueAtZ(lms, 3);
  const p3 = lmsValueAtZ(lms, Z_FOR_PERCENTILE.p3);
  const p15 = lmsValueAtZ(lms, Z_FOR_PERCENTILE.p15);
  const p50 = lmsValueAtZ(lms, Z_FOR_PERCENTILE.p50);
  const p85 = lmsValueAtZ(lms, Z_FOR_PERCENTILE.p85);
  const p97 = lmsValueAtZ(lms, Z_FOR_PERCENTILE.p97);

  if (!Number.isFinite(z0) || !Number.isFinite(zNeg2) || !Number.isFinite(zPos2)) {
    return null;
  }

  return {
    x,
    zNeg3,
    zNeg2,
    zNeg1,
    z0,
    zPos1,
    zPos2,
    zPos3,
    p3,
    p15,
    p50,
    p85,
    p97,
  };
}

export function classifyIndicatorPt(
  result: ZScoreResult,
  effectiveDays: number,
  reference: PedzReference,
  gmfcsLevel?: GmfcsLevel
): PedzClassificationPt {
  const chartSet = referenceToChartSet(reference);

  if (reference === 'BROOKS' && gmfcsLevel != null) {
    if (result.indicator === 'weight-for-age') {
      const [cls] = classifyAll([result], effectiveDays, chartSet, gmfcsLevel);
      if (!cls) return { label: 'Avaliado (Brooks 2011)', tone: 'slate' };
      const limit = gmfcsLevel === 1 || gmfcsLevel === 2 ? 'P5/P10' : 'P10/P20';
      if (cls.severity === 'very-low') {
        return { label: `Baixo peso (risco nutricional · Brooks ${limit})`, tone: 'rose' };
      }
      if (cls.severity === 'low') {
        return { label: `Peso limítrofe (Brooks ${limit})`, tone: 'amber' };
      }
      return { label: `Peso adequado (Brooks GMFCS ${gmfcsLevel})`, tone: 'emerald' };
    }
    if (result.zScore < -2) {
      return {
        label: result.indicator === 'length-height-for-age' ? 'Baixa estatura (Brooks)' : 'Abaixo do esperado (Brooks)',
        tone: 'amber',
      };
    }
    if (result.zScore > 2) {
      return {
        label: result.indicator === 'length-height-for-age' ? 'Estatura elevada (Brooks)' : 'Acima do esperado (Brooks)',
        tone: 'amber',
      };
    }
    return {
      label: result.indicator === 'length-height-for-age' ? 'Estatura adequada (Brooks)' : 'Adequado (Brooks)',
      tone: 'emerald',
    };
  }

  const z = result.zScore;

  switch (result.indicator) {
    case 'weight-for-age': {
      if (z < -3) return { label: 'Muito baixo peso para a idade', tone: 'rose' };
      if (z < -2) return { label: 'Baixo peso para a idade', tone: 'amber' };
      if (z <= 2) return { label: 'Peso adequado para a idade', tone: 'emerald' };
      return { label: 'Peso elevado para a idade', tone: 'amber' };
    }
    case 'length-height-for-age': {
      if (z < -3) return { label: 'Muito baixa estatura para a idade', tone: 'rose' };
      if (z < -2) return { label: 'Baixa estatura para a idade', tone: 'amber' };
      return { label: 'Estatura adequada para a idade', tone: 'emerald' };
    }
    case 'head-circumference-for-age': {
      if (z < -2) return { label: 'Abaixo do esperado (Z < -2)', tone: 'rose' };
      if (z <= 2) return { label: 'Perímetro cefálico adequado', tone: 'emerald' };
      return { label: 'Acima do esperado (Z > +2)', tone: 'amber' };
    }
    case 'bmi-for-age': {
      const isUnder5 = effectiveDays < 1857;
      if (z < -3) return { label: 'Magreza acentuada', tone: 'rose' };
      if (z < -2) return { label: 'Magreza', tone: 'amber' };
      if (z <= 1) return { label: 'Eutrofia', tone: 'emerald' };
      if (isUnder5) {
        if (z <= 2) return { label: 'Risco de sobrepeso', tone: 'amber' };
        if (z <= 3) return { label: 'Sobrepeso', tone: 'amber' };
        return { label: 'Obesidade', tone: 'rose' };
      }
      if (z <= 2) return { label: 'Sobrepeso', tone: 'amber' };
      if (z <= 3) return { label: 'Obesidade', tone: 'rose' };
      return { label: 'Obesidade grave', tone: 'rose' };
    }
    case 'weight-for-length':
    case 'weight-for-height': {
      if (z < -3) return { label: 'Magreza acentuada', tone: 'rose' };
      if (z < -2) return { label: 'Magreza', tone: 'amber' };
      if (z <= 1) return { label: 'Eutrofia', tone: 'emerald' };
      if (z <= 2) return { label: 'Risco de sobrepeso', tone: 'amber' };
      if (z <= 3) return { label: 'Sobrepeso', tone: 'amber' };
      return { label: 'Obesidade', tone: 'rose' };
    }
    default: {
      const _sev: ClassificationSeverity = 'adequate';
      void _sev;
      return { label: 'Avaliado', tone: 'slate' };
    }
  }
}

export function indicatorTitlePt(indicator: Indicator, effectiveDays: number): string {
  switch (indicator) {
    case 'length-height-for-age':
      return effectiveDays < 731 ? 'Comprimento por Idade' : 'Estatura por Idade';
    case 'weight-for-age':
      return 'Peso por Idade';
    case 'bmi-for-age':
      return 'IMC por Idade';
    case 'head-circumference-for-age':
      return 'Perímetro Cefálico por Idade';
    case 'weight-for-length':
      return 'Peso por Comprimento';
    case 'weight-for-height':
      return 'Peso por Estatura';
  }
}

export function parseIsoDateToLocal(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(year, month, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month || dt.getDate() !== day) {
    return null;
  }
  return dt;
}

export function toIsoDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function runPediatricAssessment(params: {
  sex: PedzSex;
  reference: PedzReference;
  gmfcsLevel?: GmfcsLevel;
  ageMode: 'dates' | 'manual';
  birthDateIso?: string;
  measureDateIso?: string;
  years?: number;
  months?: number;
  days?: number;
  gestationalWeeks?: number;
  gestationalDays?: number;
  weightKg?: number;
  heightCm?: number;
  posture?: PedzHeightPosture;
  headCircumferenceCm?: number;
}): Promise<PedzAssessmentBundle> {
  const coreSex: Sex = params.sex === 'M' ? 'male' : 'female';
  const chartSet = referenceToChartSet(params.reference);

  let dob: Date;
  let measureDate: Date;

  if (params.ageMode === 'dates') {
    const parsedDob = parseIsoDateToLocal(params.birthDateIso || '');
    const parsedMeas = parseIsoDateToLocal(params.measureDateIso || '');
    if (!parsedDob || !parsedMeas) {
      throw new Error('Informe datas válidas de nascimento e medição.');
    }
    if (ageInDays(parsedDob, parsedMeas) < 0) {
      throw new Error('A data da medição não pode ser anterior à data de nascimento.');
    }
    dob = parsedDob;
    measureDate = parsedMeas;
  } else {
    const exactDays = Math.max(
      0,
      Math.floor(
        (params.years || 0) * DAYS_PER_YEAR +
          (params.months || 0) * DAYS_PER_MONTH +
          (params.days || 0) +
          1e-6
      )
    );
    // Construct UTC-exact synthetic dates so calculateAll computes exact ageInDays === exactDays
    measureDate = new Date(Date.UTC(2026, 0, 1));
    dob = new Date(measureDate.getTime() - exactDays * MS_PER_DAY);
  }

  const rawDays = ageInDays(dob, measureDate);
  const correctedPreview = correctedAgeInDays(rawDays, params.gestationalWeeks, params.gestationalDays);

  let heightAdjustedCm = params.heightCm;
  let postureNote: string | undefined;
  if (params.heightCm != null) {
    if (params.posture === 'em_pe_menor2' && correctedPreview < 731) {
      heightAdjustedCm = Math.round((params.heightCm + 0.7) * 10) / 10;
      postureNote = `Comprimento corrigido +0,7 cm (medido em pé < 2 anos → ${formatNumberPt(heightAdjustedCm, 1)} cm)`;
    } else if (params.posture === 'deitada_maior2' && correctedPreview >= 731) {
      heightAdjustedCm = Math.round((params.heightCm - 0.7) * 10) / 10;
      postureNote = `Estatura corrigida −0,7 cm (medida deitada ≥ 2 anos → ${formatNumberPt(heightAdjustedCm, 1)} cm)`;
    }
  }

  const assessment = await calculateAll({
    sex: coreSex,
    dateOfBirth: dob,
    dateOfMeasurement: measureDate,
    weight: params.weightKg,
    lengthHeight: heightAdjustedCm,
    headCircumference: params.headCircumferenceCm,
    gestationalAgeWeeks: params.gestationalWeeks,
    gestationalAgeDays: params.gestationalDays,
    chartSet,
    gmfcsLevel: params.reference === 'BROOKS' ? params.gmfcsLevel ?? 1 : undefined,
  });

  const effectiveDays = assessment.age.correctedDays;
  const effectiveMonths = effectiveDays / DAYS_PER_MONTH;
  const effectiveYears = effectiveDays / DAYS_PER_YEAR;
  const bmi =
    params.weightKg != null && heightAdjustedCm != null && heightAdjustedCm > 0
      ? Math.round((params.weightKg / Math.pow(heightAdjustedCm / 100, 2)) * 10) / 10
      : null;

  const order: Indicator[] = [
    'length-height-for-age',
    'weight-for-age',
    'bmi-for-age',
    'head-circumference-for-age',
    'weight-for-length',
    'weight-for-height',
  ];

  const sortedResults = [...assessment.results].sort(
    (a, b) => order.indexOf(a.indicator) - order.indexOf(b.indicator)
  );

  const indicators: PedzIndicatorSummary[] = sortedResults.map((res) => {
    let valueDisplay = '-';
    let unit = '';
    if (res.indicator === 'length-height-for-age' && heightAdjustedCm != null) {
      valueDisplay = formatNumberPt(heightAdjustedCm, 1);
      unit = 'cm';
    } else if (
      (res.indicator === 'weight-for-age' ||
        res.indicator === 'weight-for-length' ||
        res.indicator === 'weight-for-height') &&
      params.weightKg != null
    ) {
      valueDisplay = formatNumberPt(params.weightKg, 2);
      unit = 'kg';
    } else if (res.indicator === 'bmi-for-age' && bmi != null) {
      valueDisplay = formatNumberPt(bmi, 1);
      unit = 'kg/m²';
    } else if (res.indicator === 'head-circumference-for-age' && params.headCircumferenceCm != null) {
      valueDisplay = formatNumberPt(params.headCircumferenceCm, 1);
      unit = 'cm';
    }

    return {
      indicator: res.indicator,
      title: indicatorTitlePt(res.indicator, effectiveDays),
      valueDisplay,
      unit,
      zScore: res.zScore,
      percentile: res.percentile,
      classification: classifyIndicatorPt(
        res,
        effectiveDays,
        params.reference,
        params.reference === 'BROOKS' ? params.gmfcsLevel ?? 1 : undefined
      ),
    };
  });

  let chronologicalLabelPt = formatAge(assessment.age.chronologicalDays, PT_AGE_STRINGS);
  if (params.ageMode === 'manual') {
    const parts: string[] = [];
    const y = params.years || 0;
    const m = params.months || 0;
    const d = params.days || 0;
    if (y > 0) parts.push(`${Number.isInteger(y) ? y : formatNumberPt(y, 1)} ${y === 1 ? 'ano' : 'anos'}`);
    if (m > 0) parts.push(`${Number.isInteger(m) ? m : formatNumberPt(m, 1)} ${m === 1 ? 'mês' : 'meses'}`);
    if (d > 0 || parts.length === 0) {
      parts.push(`${Number.isInteger(d) ? d : formatNumberPt(d, 0)} ${d === 1 ? 'dia' : 'dias'}`);
    }
    chronologicalLabelPt = parts.join(' e ');
  }

  return {
    sex: params.sex,
    reference: params.reference,
    gmfcsLevel: params.reference === 'BROOKS' ? params.gmfcsLevel ?? 1 : undefined,
    age: assessment.age,
    effectiveDays,
    effectiveMonths,
    effectiveYears,
    chronologicalLabelPt,
    correctedLabelPt: assessment.age.isCorrected
      ? formatAge(assessment.age.correctedDays, PT_AGE_STRINGS)
      : undefined,
    weightKg: params.weightKg ?? null,
    heightRawCm: params.heightCm ?? null,
    heightAdjustedCm: heightAdjustedCm ?? null,
    postureNote,
    headCircumferenceCm: params.headCircumferenceCm ?? null,
    bmi,
    indicators,
  };
}

function makeRangeTicks(min: number, max: number, step: number): number[] {
  const ticks: number[] = [];
  for (let v = min; v <= max + 1e-9; v += step) {
    ticks.push(Math.round(v * 100) / 100);
  }
  return ticks;
}

const GMFCS_PREFIX_MAP: Record<GmfcsLevel, string> = {
  1: 'cp1',
  2: 'cp2',
  3: 'cp3',
  4: 'cp4',
  '5-oral': 'cp5nt',
  '5-tube': 'cp5tf',
};

type TableName = Parameters<typeof loadTable>[0];

function sampleMonthsCurve(
  monthsList: number[],
  inYearsAxis: boolean,
  getTableAndIndex: (month: number) => { table: LmsRow[]; index: number } | null
): GrowthCurvePoint[] {
  const points: GrowthCurvePoint[] = [];
  for (const m of monthsList) {
    const resolved = getTableAndIndex(m);
    if (!resolved) continue;
    const lms = lookupLms(resolved.table, resolved.index);
    if (!lms) continue;
    const x = inYearsAxis ? Math.round((m / 12) * 100) / 100 : m;
    const pt = buildCurvePoint(x, lms);
    if (pt) points.push(pt);
  }
  return points;
}

function sampleLengthCurve(table: LmsRow[], minCm: number, maxCm: number, stepCm = 2): GrowthCurvePoint[] {
  const points: GrowthCurvePoint[] = [];
  for (let cm = minCm; cm <= maxCm + 1e-9; cm += stepCm) {
    const roundedCm = Math.round(cm * 10) / 10;
    const lms = lookupLms(table, roundedCm);
    if (!lms) continue;
    const pt = buildCurvePoint(roundedCm, lms);
    if (pt) points.push(pt);
  }
  return points;
}

export async function buildGrowthChartsForAssessment(
  bundle: PedzAssessmentBundle,
  ageBand: PedzAgeBand
): Promise<PedzChartSpec[]> {
  const sexKey = bundle.sex === 'M' ? 'boys' : 'girls';
  const resultMap = new Map(bundle.indicators.map((ind) => [ind.indicator, ind]));

  const makeAgePatientPoint = (indicator: Indicator, value: number | null, xInYears: boolean, minX: number, maxX: number) => {
    if (value == null) return null;
    const x = xInYears
      ? Math.round(bundle.effectiveYears * 100) / 100
      : Math.round(bundle.effectiveMonths * 10) / 10;
    if (x < minX - 0.5 || x > maxX + 0.5) return null;
    const match = resultMap.get(indicator);
    return {
      x,
      value,
      zScore: match?.zScore,
      percentile: match?.percentile,
    };
  };

  if (bundle.reference === 'OMS') {
    if (ageBand === '0-2' || ageBand === '0-5') {
      const maxM = ageBand === '0-2' ? 24 : 60;
      const months = makeRangeTicks(0, maxM, ageBand === '0-2' ? 1 : 2);
      const xTicks = ageBand === '0-2' ? [0, 3, 6, 9, 12, 15, 18, 21, 24] : [0, 12, 24, 36, 48, 60];
      const wflName: TableName = ageBand === '0-2' ? `wfl-${sexKey}` : `wfh-${sexKey}`;

      const [lhfaTbl, wfaTbl, bfaTbl, hcfaTbl, wflhTbl] = await Promise.all([
        loadTable(`lhfa-${sexKey}-0-5` as TableName),
        loadTable(`wfa-${sexKey}-0-5` as TableName),
        loadTable(`bfa-${sexKey}-0-5` as TableName),
        loadTable(`hcfa-${sexKey}-0-5` as TableName),
        loadTable(wflName),
      ]);

      const toDays = (m: number) => Math.min(1856, Math.round(m * DAYS_PER_MONTH));

      const charts: PedzChartSpec[] = [
        {
          id: 'who-lhfa',
          indicator: 'length-height-for-age',
          title: ageBand === '0-2' ? 'Comprimento por Idade (0–2 anos)' : 'Estatura por Idade (0–5 anos)',
          subtitle: 'Referência OMS 2006',
          xAxisLabel: 'Idade (meses)',
          yAxisLabel: 'cm',
          unit: 'cm',
          xUnitSuffix: 'meses',
          xTicks,
          data: sampleMonthsCurve(months, false, (m) => ({ table: lhfaTbl, index: toDays(m) })),
          patientPoint: makeAgePatientPoint('length-height-for-age', bundle.heightAdjustedCm, false, 0, maxM),
        },
        {
          id: 'who-wfa',
          indicator: 'weight-for-age',
          title: ageBand === '0-2' ? 'Peso por Idade (0–2 anos)' : 'Peso por Idade (0–5 anos)',
          subtitle: 'Referência OMS 2006',
          xAxisLabel: 'Idade (meses)',
          yAxisLabel: 'kg',
          unit: 'kg',
          xUnitSuffix: 'meses',
          xTicks,
          data: sampleMonthsCurve(months, false, (m) => ({ table: wfaTbl, index: toDays(m) })),
          patientPoint: makeAgePatientPoint('weight-for-age', bundle.weightKg, false, 0, maxM),
        },
        {
          id: 'who-bfa',
          indicator: 'bmi-for-age',
          title: ageBand === '0-2' ? 'IMC por Idade (0–2 anos)' : 'IMC por Idade (0–5 anos)',
          subtitle: 'Referência OMS 2006',
          xAxisLabel: 'Idade (meses)',
          yAxisLabel: 'kg/m²',
          unit: 'kg/m²',
          xUnitSuffix: 'meses',
          xTicks,
          data: sampleMonthsCurve(months, false, (m) => ({ table: bfaTbl, index: toDays(m) })),
          patientPoint: makeAgePatientPoint('bmi-for-age', bundle.bmi, false, 0, maxM),
        },
        {
          id: 'who-hcfa',
          indicator: 'head-circumference-for-age',
          title: ageBand === '0-2' ? 'Perímetro Cefálico (0–2 anos)' : 'Perímetro Cefálico (0–5 anos)',
          subtitle: 'Referência OMS 2007',
          xAxisLabel: 'Idade (meses)',
          yAxisLabel: 'cm',
          unit: 'cm',
          xUnitSuffix: 'meses',
          xTicks,
          data: sampleMonthsCurve(months, false, (m) => ({ table: hcfaTbl, index: toDays(m) })),
          patientPoint: makeAgePatientPoint('head-circumference-for-age', bundle.headCircumferenceCm, false, 0, maxM),
        },
      ];

      const minCm = ageBand === '0-2' ? 45 : 65;
      const maxCm = ageBand === '0-2' ? 110 : 120;
      const wflhInd: Indicator = ageBand === '0-2' ? 'weight-for-length' : 'weight-for-height';
      const wflhMatch = resultMap.get(wflhInd);
      const heightForRatio =
        bundle.heightAdjustedCm != null &&
        bundle.heightAdjustedCm >= minCm &&
        bundle.heightAdjustedCm <= maxCm
          ? bundle.heightAdjustedCm
          : null;

      charts.push({
        id: `who-${wflhInd}`,
        indicator: wflhInd,
        title: ageBand === '0-2' ? 'Peso por Comprimento (45–110 cm)' : 'Peso por Estatura (65–120 cm)',
        subtitle: 'Referência OMS 2006',
        xAxisLabel: ageBand === '0-2' ? 'Comprimento (cm)' : 'Estatura (cm)',
        yAxisLabel: 'kg',
        unit: 'kg',
        xUnitSuffix: 'cm',
        data: sampleLengthCurve(wflhTbl, minCm, maxCm, 2),
        patientPoint:
          heightForRatio != null && bundle.weightKg != null
            ? {
                x: heightForRatio,
                value: bundle.weightKg,
                zScore: wflhMatch?.zScore,
                percentile: wflhMatch?.percentile,
              }
            : null,
      });

      return charts;
    }

    // 5-10, 6-18, or 5-19 years (WHO 2007)
    const minM = ageBand === '6-18' ? 72 : 60;
    const maxM = ageBand === '5-10' ? 120 : ageBand === '6-18' ? 216 : 228;
    const minY = minM / 12;
    const maxY = maxM / 12;
    const months = makeRangeTicks(minM, maxM, 3);
    const xTicks =
      ageBand === '5-10'
        ? [5, 6, 7, 8, 9, 10]
        : ageBand === '6-18'
          ? [6, 8, 10, 12, 14, 16, 18]
          : [5, 7, 9, 11, 13, 15, 17, 19];

    const [lhfa05, bfa05, wfa05, hfa519, bfa519, wfa510] = await Promise.all([
      loadTable(`lhfa-${sexKey}-0-5` as TableName),
      loadTable(`bfa-${sexKey}-0-5` as TableName),
      loadTable(`wfa-${sexKey}-0-5` as TableName),
      loadTable(`hfa-${sexKey}-5-19` as TableName),
      loadTable(`bfa-${sexKey}-5-19` as TableName),
      loadTable(`wfa-${sexKey}-5-10` as TableName),
    ]);

    const charts: PedzChartSpec[] = [
      {
        id: 'who-hfa-older',
        indicator: 'length-height-for-age',
        title: `Estatura por Idade (${minY}–${maxY} anos)`,
        subtitle: 'Referência OMS 2007',
        xAxisLabel: 'Idade (anos)',
        yAxisLabel: 'cm',
        unit: 'cm',
        xUnitSuffix: 'anos',
        xTicks,
        data: sampleMonthsCurve(months, true, (m) =>
          m <= 60 ? { table: lhfa05, index: Math.round(m * DAYS_PER_MONTH) } : { table: hfa519, index: m }
        ),
        patientPoint: makeAgePatientPoint('length-height-for-age', bundle.heightAdjustedCm, true, minY, maxY),
      },
      {
        id: 'who-bfa-older',
        indicator: 'bmi-for-age',
        title: `IMC por Idade (${minY}–${maxY} anos)`,
        subtitle: 'Referência OMS 2007',
        xAxisLabel: 'Idade (anos)',
        yAxisLabel: 'kg/m²',
        unit: 'kg/m²',
        xUnitSuffix: 'anos',
        xTicks,
        data: sampleMonthsCurve(months, true, (m) =>
          m <= 60 ? { table: bfa05, index: Math.round(m * DAYS_PER_MONTH) } : { table: bfa519, index: m }
        ),
        patientPoint: makeAgePatientPoint('bmi-for-age', bundle.bmi, true, minY, maxY),
      },
    ];

    if (ageBand === '5-10' || bundle.effectiveMonths <= 120) {
      const wfaMinM = minM;
      const wfaMaxM = 120;
      const wfaMinY = wfaMinM / 12;
      charts.push({
        id: 'who-wfa-5-10',
        indicator: 'weight-for-age',
        title: `Peso por Idade (${wfaMinY}–10 anos)`,
        subtitle: 'OMS encerra Peso/Idade aos 10 anos',
        xAxisLabel: 'Idade (anos)',
        yAxisLabel: 'kg',
        unit: 'kg',
        xUnitSuffix: 'anos',
        xTicks: wfaMinY >= 6 ? [6, 7, 8, 9, 10] : [5, 6, 7, 8, 9, 10],
        data: sampleMonthsCurve(makeRangeTicks(wfaMinM, wfaMaxM, 2), true, (m) =>
          m <= 60 ? { table: wfa05, index: Math.round(m * DAYS_PER_MONTH) } : { table: wfa510, index: m }
        ),
        patientPoint: makeAgePatientPoint('weight-for-age', bundle.weightKg, true, wfaMinY, 10),
      });
    }

    return charts;
  }

  if (bundle.reference === 'ZEMEL') {
    const [dsLhfa, dsWfa, dsBfa, dsHcfa] = await Promise.all([
      loadTable(`ds-lhfa-${sexKey}-0-18` as TableName),
      loadTable(`ds-wfa-${sexKey}-0-18` as TableName),
      loadTable(`ds-bfa-${sexKey}-0-18` as TableName),
      loadTable(`ds-hcfa-${sexKey}-0-18` as TableName),
    ]);

    const inYears = ageBand !== '0-5';
    const minM = ageBand === '6-18' ? 72 : 0;
    const maxM = ageBand === '0-5' ? 60 : 216;
    const minX = inYears ? minM / 12 : minM;
    const maxX = inYears ? maxM / 12 : maxM;
    const months = makeRangeTicks(minM, maxM, ageBand === '0-5' ? 2 : 3);
    const xTicks =
      ageBand === '0-5'
        ? [0, 12, 24, 36, 48, 60]
        : ageBand === '6-18'
          ? [6, 8, 10, 12, 14, 16, 18]
          : [0, 3, 6, 9, 12, 15, 18];
    const xLabel = inYears ? 'Idade (anos)' : 'Idade (meses)';
    const xSuffix = inYears ? 'anos' : 'meses';
    const bandLabel = ageBand === '0-5' ? '0–5 anos' : ageBand === '6-18' ? '6–18 anos' : '0–18 anos';

    const sampleDs = (tbl: LmsRow[]) =>
      sampleMonthsCurve(months, inYears, (m) => ({
        table: tbl,
        index: Math.min(tbl[tbl.length - 1].age, Math.round(m * DAYS_PER_MONTH)),
      }));

    return [
      {
        id: 'ds-lhfa',
        indicator: 'length-height-for-age',
        title: `Estatura — Síndrome de Down (${bandLabel})`,
        subtitle: 'Curvas Zemel 2015',
        xAxisLabel: xLabel,
        yAxisLabel: 'cm',
        unit: 'cm',
        xUnitSuffix: xSuffix,
        xTicks,
        data: sampleDs(dsLhfa),
        patientPoint: makeAgePatientPoint('length-height-for-age', bundle.heightAdjustedCm, inYears, minX, maxX),
      },
      {
        id: 'ds-wfa',
        indicator: 'weight-for-age',
        title: `Peso — Síndrome de Down (${bandLabel})`,
        subtitle: 'Curvas Zemel 2015',
        xAxisLabel: xLabel,
        yAxisLabel: 'kg',
        unit: 'kg',
        xUnitSuffix: xSuffix,
        xTicks,
        data: sampleDs(dsWfa),
        patientPoint: makeAgePatientPoint('weight-for-age', bundle.weightKg, inYears, minX, maxX),
      },
      {
        id: 'ds-bfa',
        indicator: 'bmi-for-age',
        title: `IMC — Síndrome de Down (${ageBand === '0-5' ? '2–5 anos' : bandLabel})`,
        subtitle: 'Curvas Zemel 2015 (≥ 2 anos)',
        xAxisLabel: xLabel,
        yAxisLabel: 'kg/m²',
        unit: 'kg/m²',
        xUnitSuffix: xSuffix,
        xTicks,
        data: sampleDs(dsBfa),
        patientPoint: makeAgePatientPoint('bmi-for-age', bundle.bmi, inYears, inYears ? Math.max(2, minX) : 24, maxX),
      },
      {
        id: 'ds-hcfa',
        indicator: 'head-circumference-for-age',
        title: `Perímetro Cefálico — Down (${bandLabel})`,
        subtitle: 'Curvas Zemel 2015',
        xAxisLabel: xLabel,
        yAxisLabel: 'cm',
        unit: 'cm',
        xUnitSuffix: xSuffix,
        xTicks,
        data: sampleDs(dsHcfa),
        patientPoint: makeAgePatientPoint('head-circumference-for-age', bundle.headCircumferenceCm, inYears, minX, maxX),
      },
    ];
  }

  // BROOKS (Cerebral Palsy 2–20y)
  const gmfcs = bundle.gmfcsLevel ?? 1;
  const prefix = GMFCS_PREFIX_MAP[gmfcs];
  const [cpHfa, cpWfa, cpBfa] = await Promise.all([
    loadTable(`${prefix}-hfa-${sexKey}` as TableName),
    loadTable(`${prefix}-wfa-${sexKey}` as TableName),
    loadTable(`${prefix}-bfa-${sexKey}` as TableName),
  ]);

  const minM = ageBand === '6-18' ? 72 : 24;
  const maxM = ageBand === '0-5' ? 60 : ageBand === '6-18' ? 216 : 240;
  const minY = minM / 12;
  const maxY = maxM / 12;
  const months = makeRangeTicks(minM, maxM, 6);
  const xTicks =
    ageBand === '0-5' ? [2, 3, 4, 5] : ageBand === '6-18' ? [6, 8, 10, 12, 14, 16, 18] : [2, 5, 8, 11, 14, 17, 20];
  const bandLabel = `${minY}–${maxY} anos`;

  const sampleCp = (tbl: LmsRow[]) =>
    sampleMonthsCurve(months, true, (m) => ({
      table: tbl,
      index: Math.max(731, Math.min(7305, Math.round(m * DAYS_PER_MONTH))),
    }));

  return [
    {
      id: 'cp-hfa',
      indicator: 'length-height-for-age',
      title: `Estatura — PC GMFCS ${gmfcs} (${bandLabel})`,
      subtitle: 'Curvas Brooks 2011',
      xAxisLabel: 'Idade (anos)',
      yAxisLabel: 'cm',
      unit: 'cm',
      xUnitSuffix: 'anos',
      xTicks,
      data: sampleCp(cpHfa),
      patientPoint: makeAgePatientPoint('length-height-for-age', bundle.heightAdjustedCm, true, minY, maxY),
    },
    {
      id: 'cp-wfa',
      indicator: 'weight-for-age',
      title: `Peso — PC GMFCS ${gmfcs} (${bandLabel})`,
      subtitle: 'Curvas Brooks 2011',
      xAxisLabel: 'Idade (anos)',
      yAxisLabel: 'kg',
      unit: 'kg',
      xUnitSuffix: 'anos',
      xTicks,
      data: sampleCp(cpWfa),
      patientPoint: makeAgePatientPoint('weight-for-age', bundle.weightKg, true, minY, maxY),
    },
    {
      id: 'cp-bfa',
      indicator: 'bmi-for-age',
      title: `IMC — PC GMFCS ${gmfcs} (${bandLabel})`,
      subtitle: 'Curvas Brooks 2011',
      xAxisLabel: 'Idade (anos)',
      yAxisLabel: 'kg/m²',
      unit: 'kg/m²',
      xUnitSuffix: 'anos',
      xTicks,
      data: sampleCp(cpBfa),
      patientPoint: makeAgePatientPoint('bmi-for-age', bundle.bmi, true, minY, maxY),
    },
  ];
}

export function formatPedzClinicalSummary(bundle: PedzAssessmentBundle): string {
  const refLabel =
    bundle.reference === 'ZEMEL'
      ? 'Síndrome de Down (Zemel)'
      : bundle.reference === 'BROOKS'
        ? `Paralisia Cerebral · Brooks GMFCS ${bundle.gmfcsLevel}`
        : 'OMS';

  const agePart = bundle.correctedLabelPt
    ? `Idade cronológica: ${bundle.chronologicalLabelPt} (Idade corrigida: ${bundle.correctedLabelPt})`
    : `Idade: ${bundle.chronologicalLabelPt}`;

  const measures: string[] = [];
  if (bundle.weightKg != null) measures.push(`Peso ${formatNumberPt(bundle.weightKg, 2)} kg`);
  if (bundle.heightAdjustedCm != null) measures.push(`Estatura ${formatNumberPt(bundle.heightAdjustedCm, 1)} cm`);
  if (bundle.bmi != null) measures.push(`IMC ${formatNumberPt(bundle.bmi, 1)} kg/m²`);
  if (bundle.headCircumferenceCm != null) measures.push(`PC ${formatNumberPt(bundle.headCircumferenceCm, 1)} cm`);

  const lines = bundle.indicators.map(
    (ind) =>
      `- ${ind.title}: ${ind.valueDisplay} ${ind.unit} (Z ${formatZScorePt(ind.zScore)} · P${formatNumberPt(ind.percentile, 1)} — ${ind.classification.label})`
  );

  return [
    `ANTROPOMETRIA PEDIÁTRICA (${refLabel} · ${bundle.sex === 'M' ? 'Masculino' : 'Feminino'}):`,
    `${agePart}${measures.length > 0 ? ` | ${measures.join(' · ')}` : ''}`,
    ...lines,
  ].join('\n');
}

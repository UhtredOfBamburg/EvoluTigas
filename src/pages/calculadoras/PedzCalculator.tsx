import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, Button, Input, Label } from '@/components/ui';
import { Baby, Check, Copy, Loader2, RotateCcw } from 'lucide-react';
import type { GmfcsLevel } from '@pedi-growth/core';
import { GrowthChart } from '@/components/GrowthChart';
import { ToggleButtons } from '@/components/FormControls';
import { useToast } from '@/hooks/useToast';
import { copyToClipboard } from '@/lib/utils';
import {
  AGE_BAND_OPTIONS_BY_REF,
  GMFCS_OPTIONS,
  buildGrowthChartsForAssessment,
  formatNumberPt,
  formatPedzClinicalSummary,
  formatZScorePt,
  parsePtNumber,
  runPediatricAssessment,
  suggestDefaultAgeBand,
  toIsoDateInput,
  type PedzAgeBand,
  type PedzAssessmentBundle,
  type PedzChartSpec,
  type PedzCurveMode,
  type PedzHeightPosture,
  type PedzReference,
  type PedzSex,
} from '@/lib/pediatricGrowth';

const TONE_BADGE: Record<'emerald' | 'amber' | 'rose' | 'slate', string> = {
  emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  rose: 'bg-rose-50 text-rose-800 border-rose-200',
  slate: 'bg-slate-50 text-slate-700 border-slate-200',
};

const REFERENCE_LABELS: Array<{ id: PedzReference; label: string }> = [
  { id: 'OMS', label: 'OMS (Padrão)' },
  { id: 'ZEMEL', label: 'Down (Zemel)' },
  { id: 'BROOKS', label: 'PC (Brooks)' },
];

export function PedzCalculator() {
  const { toast } = useToast();

  const [sexo, setSexo] = useState<PedzSex | null>(null);
  const [reference, setReference] = useState<PedzReference>('OMS');
  const [gmfcsLevel, setGmfcsLevel] = useState<GmfcsLevel>(1);

  const [ageMode, setAgeMode] = useState<'manual' | 'dates'>('manual');
  const [birthDateIso, setBirthDateIso] = useState('');
  const [measureDateIso, setMeasureDateIso] = useState(() => toIsoDateInput(new Date()));
  const [anosStr, setAnosStr] = useState('');
  const [mesesStr, setMesesStr] = useState('');
  const [diasStr, setDiasStr] = useState('');

  const [isPremature, setIsPremature] = useState(false);
  const [igWeeksStr, setIgWeeksStr] = useState('');
  const [igDaysStr, setIgDaysStr] = useState('');

  const [estaturaStr, setEstaturaStr] = useState('');
  const [posture, setPosture] = useState<PedzHeightPosture>('padrao');
  const [pesoStr, setPesoStr] = useState('');
  const [pesoUnidade, setPesoUnidade] = useState<'kg' | 'g'>('kg');
  const [pcStr, setPcStr] = useState('');

  const [isCalculating, setIsCalculating] = useState(false);
  const [bundle, setBundle] = useState<PedzAssessmentBundle | null>(null);
  const [ageBand, setAgeBand] = useState<PedzAgeBand>('0-5');
  const [curveMode, setCurveMode] = useState<PedzCurveMode>('zscore');
  const [charts, setCharts] = useState<PedzChartSpec[]>([]);
  const [loadingCharts, setLoadingCharts] = useState(false);
  const [copied, setCopied] = useState(false);

  const resetPedz = () => {
    setSexo(null);
    setReference('OMS');
    setGmfcsLevel(1);
    setAgeMode('manual');
    setBirthDateIso('');
    setMeasureDateIso(toIsoDateInput(new Date()));
    setAnosStr('');
    setMesesStr('');
    setDiasStr('');
    setIsPremature(false);
    setIgWeeksStr('');
    setIgDaysStr('');
    setEstaturaStr('');
    setPosture('padrao');
    setPesoStr('');
    setPesoUnidade('kg');
    setPcStr('');
    setBundle(null);
    setCharts([]);
    setCopied(false);
  };

  useEffect(() => {
    if (!bundle) {
      setCharts([]);
      return;
    }
    let cancelled = false;
    setLoadingCharts(true);
    buildGrowthChartsForAssessment(bundle, ageBand)
      .then((nextCharts) => {
        if (!cancelled) setCharts(nextCharts);
      })
      .catch((err) => {
        console.error('Erro ao gerar curvas de crescimento:', err);
        if (!cancelled) setCharts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCharts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bundle, ageBand]);

  const handleCalculate = async () => {
    if (!sexo) {
      toast('Selecione o sexo biológico do paciente.', 'error');
      return;
    }

    const years = parsePtNumber(anosStr) ?? 0;
    const months = parsePtNumber(mesesStr) ?? 0;
    const days = parsePtNumber(diasStr) ?? 0;

    if (ageMode === 'manual') {
      if (!anosStr.trim() && !mesesStr.trim() && !diasStr.trim()) {
        toast('Informe a idade em anos, meses ou dias.', 'error');
        return;
      }
      if (years < 0 || months < 0 || days < 0) {
        toast('Os valores de idade não podem ser negativos.', 'error');
        return;
      }
    } else if (!birthDateIso || !measureDateIso) {
      toast('Informe a data de nascimento e a data da medição.', 'error');
      return;
    }

    const rawWeight = parsePtNumber(pesoStr);
    const weightKg = rawWeight != null ? (pesoUnidade === 'g' ? rawWeight / 1000 : rawWeight) : undefined;
    const heightCm = parsePtNumber(estaturaStr);
    const headCircumferenceCm = parsePtNumber(pcStr);

    if (weightKg == null && heightCm == null && headCircumferenceCm == null) {
      toast('Informe pelo menos uma medida: estatura, peso ou perímetro cefálico.', 'error');
      return;
    }

    let gestationalWeeks: number | undefined;
    let gestationalDays: number | undefined;
    if (isPremature) {
      const w = parsePtNumber(igWeeksStr);
      const d = parsePtNumber(igDaysStr) ?? 0;
      if (w == null || w < 22 || w >= 37) {
        toast('Para correção de prematuridade, informe idade gestacional entre 22 e 36 semanas.', 'error');
        return;
      }
      gestationalWeeks = Math.floor(w);
      gestationalDays = Math.min(6, Math.max(0, Math.floor(d)));
    }

    setIsCalculating(true);
    try {
      const nextBundle = await runPediatricAssessment({
        sex: sexo,
        reference,
        gmfcsLevel,
        ageMode,
        birthDateIso,
        measureDateIso,
        years,
        months,
        days,
        gestationalWeeks,
        gestationalDays,
        weightKg,
        heightCm,
        posture,
        headCircumferenceCm,
      });

      const defaultBand = suggestDefaultAgeBand(reference, nextBundle.effectiveMonths);
      setAgeBand(defaultBand);
      setBundle(nextBundle);

      if (nextBundle.indicators.length === 0) {
        toast('Idade ou medidas fora da faixa coberta por este referencial.', 'info');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao calcular escores Z pediátricos.';
      toast(msg, 'error');
    } finally {
      setIsCalculating(false);
    }
  };

  const handleCopySummary = async () => {
    if (!bundle) return;
    const text = formatPedzClinicalSummary(bundle);
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(true);
      toast('Resumo antropométrico copiado!', 'success');
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const ageBandOptions = useMemo(() => AGE_BAND_OPTIONS_BY_REF[bundle?.reference || reference], [bundle?.reference, reference]);

  return (
    <Card className="border-slate-200 shadow-sm w-full">
      <CardHeader className="pb-4 border-b border-slate-100 flex flex-row items-center justify-between gap-2 flex-wrap">
        <div>
          <CardTitle className="text-lg sm:text-xl text-slate-900 flex items-center gap-2">
            <Baby className="w-5 h-5 text-teal-700" />
            Z-Escore Pediátrico e Curvas Oficiais
          </CardTitle>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Cálculo e curvas gerados diretamente das tabelas LMS oficiais (OMS 0–5 e 5–19 anos, Down Zemel e PC Brooks)
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={resetPedz} className="text-slate-500 hover:text-slate-700 h-8">
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
          Limpar
        </Button>
      </CardHeader>

      <CardContent className="pt-5 space-y-5">
        {/* Top selection row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">Sexo Biológico</Label>
            <ToggleButtons options={['M', 'F']} value={sexo} onChange={setSexo} />
          </div>

          <div className="space-y-1.5 sm:col-span-2 lg:col-span-2">
            <Label className="text-xs font-semibold text-slate-700">Referencial</Label>
            <div className="flex flex-wrap gap-1.5">
              {REFERENCE_LABELS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setReference(item.id);
                    setBundle(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                    reference === item.id
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {reference === 'BROOKS' && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Nível GMFCS (2–20 anos)</Label>
              <select
                value={String(gmfcsLevel)}
                onChange={(e) => {
                  const val = e.target.value;
                  setGmfcsLevel(val === '5-oral' || val === '5-tube' ? val : (Number(val) as 1 | 2 | 3 | 4));
                }}
                className="w-full h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-800 focus:outline-none focus:border-teal-600"
              >
                {GMFCS_OPTIONS.map((opt) => (
                  <option key={String(opt.value)} value={String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Age & Measurements */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div className="space-y-2 lg:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-semibold text-slate-700">Idade</Label>
              <div className="inline-flex rounded-md border border-slate-200 p-0.5 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setAgeMode('manual')}
                  className={`px-2 py-0.5 text-[11px] rounded font-medium ${
                    ageMode === 'manual' ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  Anos / Meses / Dias
                </button>
                <button
                  type="button"
                  onClick={() => setAgeMode('dates')}
                  className={`px-2 py-0.5 text-[11px] rounded font-medium ${
                    ageMode === 'dates' ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-500'
                  }`}
                >
                  Data de Nasc.
                </button>
              </div>
            </div>

            {ageMode === 'manual' ? (
              <div className="grid grid-cols-3 gap-2">
                <Input
                  type="text"
                  inputMode="decimal"
                  placeholder="Anos"
                  value={anosStr}
                  onChange={(e) => setAnosStr(e.target.value)}
                />
                <Input
                  type="text"
                  inputMode="decimal"
                  placeholder="Meses"
                  value={mesesStr}
                  onChange={(e) => setMesesStr(e.target.value)}
                />
                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder="Dias"
                  value={diasStr}
                  onChange={(e) => setDiasStr(e.target.value)}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <span className="text-[11px] text-slate-500">Nascimento</span>
                  <Input type="date" value={birthDateIso} onChange={(e) => setBirthDateIso(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] text-slate-500">Data da medida</span>
                  <Input type="date" value={measureDateIso} onChange={(e) => setMeasureDateIso(e.target.value)} />
                </div>
              </div>
            )}

            <div className="pt-1 flex items-center gap-3 flex-wrap">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isPremature}
                  onChange={(e) => setIsPremature(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                Prematuro (&lt; 37 sem) — corrigir até 2 anos
              </label>
              {isPremature && (
                <div className="flex items-center gap-1.5">
                  <Input
                    type="text"
                    inputMode="numeric"
                    placeholder="IG (sem)"
                    value={igWeeksStr}
                    onChange={(e) => setIgWeeksStr(e.target.value)}
                    className="w-24 h-8 text-xs"
                  />
                  <Input
                    type="text"
                    inputMode="numeric"
                    placeholder="+ dias (0-6)"
                    value={igDaysStr}
                    onChange={(e) => setIgDaysStr(e.target.value)}
                    className="w-24 h-8 text-xs"
                  />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold text-slate-700">Estatura / Comprimento (cm)</Label>
            <Input
              type="text"
              inputMode="decimal"
              placeholder="Ex: 110,5"
              value={estaturaStr}
              onChange={(e) => setEstaturaStr(e.target.value)}
            />
            {reference === 'OMS' && (
              <select
                value={posture}
                onChange={(e) => setPosture(e.target.value as PedzHeightPosture)}
                className="w-full h-8 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600 focus:outline-none focus:border-teal-600"
              >
                <option value="padrao">Posição padrão OMS (&lt;2a deitado / ≥2a em pé)</option>
                <option value="em_pe_menor2">&lt; 2 anos medido em pé (+0,7 cm)</option>
                <option value="deitada_maior2">≥ 2 anos medido deitado (−0,7 cm)</option>
              </select>
            )}
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold text-slate-700">Peso e Perímetro Cefálico</Label>
            <div className="flex gap-1.5">
              <Input
                type="text"
                inputMode="decimal"
                placeholder={pesoUnidade === 'g' ? 'Ex: 3250' : 'Ex: 18,5'}
                value={pesoStr}
                onChange={(e) => setPesoStr(e.target.value)}
              />
              <select
                className="border border-slate-200 bg-white rounded-md text-xs w-16 px-1.5 text-slate-700"
                value={pesoUnidade}
                onChange={(e) => setPesoUnidade(e.target.value as 'kg' | 'g')}
              >
                <option value="kg">kg</option>
                <option value="g">g</option>
              </select>
            </div>
            <Input
              type="text"
              inputMode="decimal"
              placeholder="PC (cm) — ex: 45,2"
              value={pcStr}
              onChange={(e) => setPcStr(e.target.value)}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-[11px] text-slate-500">
            {reference === 'OMS'
              ? 'OMS: Comprimento/Estatura e IMC (0–19a) · Peso/Idade (0–10a) · PC (0–5a) · Peso/Estatura (< 5a).'
              : reference === 'ZEMEL'
                ? 'Zemel 2015: Peso/Estatura (0–18a), IMC (2–18a) e PC (0–18/20a).'
                : 'Brooks 2011: Peso, Estatura e IMC estratificados por GMFCS (2–20 anos).'}
          </p>
          <Button
            className="bg-teal-600 hover:bg-teal-700 text-white px-5"
            onClick={handleCalculate}
            disabled={isCalculating}
          >
            {isCalculating && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Calcular Escores e Curvas
          </Button>
        </div>

        {/* Results */}
        {bundle && (
          <div className="mt-6 space-y-6 border-t border-slate-100 pt-5">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="space-y-1">
                <h3 className="font-bold text-slate-900 text-base sm:text-lg">
                  Resultados · {bundle.reference === 'OMS' ? 'OMS' : bundle.reference === 'ZEMEL' ? 'Síndrome de Down (Zemel)' : `Paralisia Cerebral (Brooks GMFCS ${bundle.gmfcsLevel})`}
                </h3>
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    <strong>Idade cronológica:</strong> {bundle.chronologicalLabelPt} ({bundle.age.chronologicalDays} dias)
                  </span>
                  {bundle.correctedLabelPt && (
                    <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-medium">
                      Idade corrigida aplicada: {bundle.correctedLabelPt}
                    </span>
                  )}
                  {bundle.bmi != null && (
                    <span>
                      <strong>IMC:</strong> {formatNumberPt(bundle.bmi, 1)} kg/m²
                    </span>
                  )}
                </div>
                {bundle.postureNote && <p className="text-[11px] text-amber-700">{bundle.postureNote}</p>}
              </div>

              <Button variant="outline" size="sm" onClick={handleCopySummary} className="text-xs gap-1.5 h-8">
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copiado' : 'Copiar para evolução'}
              </Button>
            </div>

            {bundle.indicators.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {bundle.indicators.map((ind) => (
                  <div key={ind.indicator} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">{ind.title}</span>
                      <span className="text-xs font-medium text-slate-500">
                        {ind.valueDisplay} {ind.unit}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="text-2xl font-bold text-slate-900">
                        {formatZScorePt(ind.zScore)}{' '}
                        <span className="text-xs font-normal text-slate-500">Z</span>
                      </div>
                      <span className="text-xs font-medium text-slate-600">
                        Percentil {formatNumberPt(ind.percentile, 1)}
                      </span>
                    </div>
                    <div
                      className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-md border ${TONE_BADGE[ind.classification.tone]}`}
                    >
                      {ind.classification.label}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Charts Section */}
            <div className="space-y-4 border-t border-slate-100 pt-5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h3 className="font-semibold text-slate-900 text-base">
                    Curvas de Crescimento ({bundle.sex === 'M' ? 'Meninos' : 'Meninas'})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Escolha a faixa etária específica (0–5 anos, 6–18 anos, etc.) e o modo Escore-Z ou Percentis
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                    {ageBandOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAgeBand(opt.id)}
                        className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                          ageBand === opt.id
                            ? 'bg-white text-teal-800 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setCurveMode('zscore')}
                      className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                        curveMode === 'zscore'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Escores-Z
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurveMode('percentile')}
                      className={`px-2.5 py-1 text-xs rounded-md font-medium transition-colors ${
                        curveMode === 'percentile'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Percentis
                    </button>
                  </div>
                </div>
              </div>

              {/* Legend */}
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#059669] inline-block" />
                  {curveMode === 'zscore' ? 'Z 0 (Mediana)' : 'P50 (Mediana)'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#f59e0b] inline-block" />
                  {curveMode === 'zscore' ? 'Z −1 e +1' : 'P15 e P85'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-[#ef4444] inline-block" />
                  {curveMode === 'zscore' ? 'Z −2 e +2' : 'P3 e P97'}
                </span>
                {curveMode === 'zscore' && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-0.5 border-t border-dashed border-[#dc2626] inline-block" />
                    Z −3 e +3
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 font-medium text-teal-800">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0f766e] inline-block" />
                  Paciente
                </span>
              </div>

              {loadingCharts ? (
                <div className="py-8 flex items-center justify-center text-xs text-slate-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                  Gerando curvas oficiais LMS...
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {charts.map((chart) => (
                    <GrowthChart key={chart.id} chart={chart} curveMode={curveMode} />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ==========================================================================
   복지급여플랜 WelfarePlan — engine.js
   2027년 기초생활보장(생계·의료·주거·교육급여) 수급자격·급여액 판정 엔진
   의존성 없음 · 브라우저와 Node 양쪽에서 동작

   근거(2027-01-01 시행)
   - 보건복지부고시 제2026-157호: 기준 중위소득, 생계·의료급여 선정기준 및 최저보장수준
   - 국토교통부고시 제2026-455호: 2027년 주거급여 선정기준 및 최저보장수준(기준임대료)
   - 교육부고시 제2026-21호: 2027년 교육급여의 선정기준 및 최저보장수준
   - 보건복지부고시 제2025-204호: 자동차의 재산가액 산정기준과 기본재산액·부채(2026-01-01 시행)
   ========================================================================== */
(function (root) {
  'use strict';

  var VERSION = '2027.01';
  var AS_OF = '2026-12-16';

  /* ── 기준 중위소득(원/월) ───────────────────────────────────────────── */
  var MEDIAN = {
    2026: [null, 2564238, 4199292, 5359036, 6494738, 7556719, 8555952, 9515150],
    2027: [null, 2736042, 4480645, 5718091, 6929885, 8063019, 9129201, 10152665]
  };

  /* ── 급여별 선정기준 비율 ──────────────────────────────────────────── */
  var RATES = { basic: 0.32, medical: 0.40, housing: 0.48, education: 0.50 };

  /* ── 재산 소득환산율(월) ───────────────────────────────────────────── */
  var ASSET_RATE = {
    housing: 0.0104,   // 주거용재산 1.04%
    general: 0.0417,   // 일반재산 4.17%
    financial: 0.0626, // 금융재산 6.26%
    carFull: 1.00,     // 자동차 원칙 100%
    carReduced: 0.0417 // 완화 대상 자동차 4.17%
  };

  var FINANCIAL_RESERVE = 5000000; // 금융재산 생활준비금 공제(가구당 500만 원)

  /* ── 지역 → 급지 + 기본재산액 ──────────────────────────────────────── */
  var REGIONS = [
    { key: 'seoul', label: '서울', grade: 1, baseAsset: 99000000,
      note: '1급지 · 기본재산액 9,900만 원' },
    { key: 'gyeonggi', label: '경기', grade: 2, baseAsset: 80000000,
      note: '2급지 · 기본재산액 8,000만 원' },
    { key: 'incheon', label: '인천', grade: 2, baseAsset: 77000000,
      note: '2급지 · 기본재산액 7,700만 원(광역시)' },
    { key: 'metro', label: '부산·대구·광주·대전·울산, 세종, 창원', grade: 3, baseAsset: 77000000,
      note: '3급지 · 기본재산액 7,700만 원' },
    { key: 'special', label: '수도권 밖 특례시(수원·고양·용인 등)', grade: 3, baseAsset: 53000000,
      note: '3급지 · 기본재산액 5,300만 원' },
    { key: 'other', label: '그 밖의 시·군', grade: 4, baseAsset: 53000000,
      note: '4급지 · 기본재산액 5,300만 원' }
  ];

  /* ── 기준임대료(원/월) : 국토교통부고시 제2026-455호 ─────────────────── */
  /* 가구원 1~6인. 7인은 6인과 동액, 8~9인은 6인 +10%, 이후 2인마다 +10% 가산 */
  var RENT_STANDARD = {
    1: [381000, 431000, 514000, 596000, 618000, 731000],
    2: [313000, 352000, 422000, 488000, 505000, 599000],
    3: [259000, 291000, 347000, 403000, 418000, 492000],
    4: [234000, 265000, 318000, 369000, 382000, 452000]
  };

  /* ── 교육활동지원비(연, 2027-03-01 시행) ───────────────────────────── */
  var EDU_SUPPORT = { elementary: 513000, middle: 714000, high: 945000 };

  /* ── 가구특성(근로·사업소득 추가공제) ──────────────────────────────── */
  var TRAITS = [
    { key: 'none',   label: '해당 없음',                        extra: 0,       rate: 0.30 },
    { key: 'youth',  label: '청년(34세 이하)·대학생',            extra: 600000,  rate: 0.30 },
    { key: 'senior', label: '65세 이상·등록장애인·북한이탈주민', extra: 200000,  rate: 0.30 },
    { key: 'other30', label: '임신 중·분만 후 6개월 미만, 사회복무요원·상근예비역', extra: 0, rate: 0.30 }
  ];

  /* ── 자동차 유형 ──────────────────────────────────────────────────── */
  var CAR_TYPES = [
    { key: 'none',    label: '자동차 없음', rate: 0 },
    { key: 'exempt',  label: '생업용·중증장애인용 1대 (재산에 넣지 않음)', rate: 0 },
    { key: 'reduced', label: '2,000cc 미만 + 연식 10년 이상 또는 차량가액 500만 원 미만', rate: ASSET_RATE.carReduced },
    { key: 'full',    label: '그 밖의 자동차 (월 100% 환산)', rate: ASSET_RATE.carFull }
  ];

  var KIND_LABEL = { basic: '생계급여', medical: '의료급여', housing: '주거급여', education: '교육급여' };
  var KIND_ORDER = ['basic', 'medical', 'housing', 'education'];

  /* ── 도우미 ───────────────────────────────────────────────────────── */
  function num(v) {
    if (v === null || v === undefined || v === '') return 0;
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function ceilUnit(v, unit) {
    if (!unit || unit <= 0) return Math.ceil(v);
    return Math.ceil(v / unit) * unit;
  }
  function medianOf(n, year) {
    var y = MEDIAN[String(year)] || MEDIAN[2027];
    var size = Math.max(1, Math.min(20, Math.round(num(n) || 1)));
    if (size <= 7) return y[size];
    return y[7] + (y[7] - y[6]) * (size - 7); // 8인 이상: 7인 + (7인−6인)×초과 인원
  }
  function thresholdOf(n, kind, year) {
    var rate = RATES[kind];
    if (!rate) return 0;
    return Math.round(medianOf(n, year) * rate);
  }
  function rentStandardOf(grade, n) {
    var g = Math.max(1, Math.min(4, Math.round(num(grade) || 4)));
    var row = RENT_STANDARD[g];
    var size = Math.max(1, Math.min(20, Math.round(num(n) || 1)));
    if (size <= 6) return row[size - 1];
    if (size === 7) return row[5];                       // 7인 = 6인 동액
    var step = Math.floor((size - 8) / 2) + 1;           // 8~9인 +10%, 10~11인 +20% …
    return row[5] + Math.round(row[5] * 0.1 * step);
  }
  function regionOf(key) {
    for (var i = 0; i < REGIONS.length; i++) if (REGIONS[i].key === key) return REGIONS[i];
    return REGIONS[REGIONS.length - 1];
  }
  function traitOf(key) {
    for (var i = 0; i < TRAITS.length; i++) if (TRAITS[i].key === key) return TRAITS[i];
    return TRAITS[0];
  }
  function carTypeOf(key) {
    for (var i = 0; i < CAR_TYPES.length; i++) if (CAR_TYPES[i].key === key) return CAR_TYPES[i];
    return CAR_TYPES[0];
  }

  /* 근로·사업소득 공제액
     - 생계·주거·교육: 근로·사업소득 30% 기본 공제 + 특성별 추가공제(더 유리한 하나)
     - 의료: 기본 30% 없음. 다만 특성별 공제(청년 60만+30%, 노인 20만+30%, 30%)는 적용 */
  function earnedDeduction(earned, kind, traitKey) {
    var t = traitOf(traitKey);
    if (!(earned > 0)) return 0;
    var base = kind === 'medical' ? 0 : earned * 0.30;
    var special = 0;
    if (t.extra > 0) {
      var rest = Math.max(0, earned - t.extra);
      special = Math.min(earned, t.extra) + rest * t.rate;
    } else if (t.rate > 0 && (t.key === 'other30')) {
      special = earned * t.rate;
    }
    return Math.max(base, special);
  }

  /* ── 재산의 소득환산액 ────────────────────────────────────────────────
     기본재산액은 주거용 → 일반 → 금융 순으로 차감(유리한 환산율부터),
     부채도 같은 순서로 차감. 금융재산은 생활준비금 500만 원 추가 공제.
     자동차는 기본재산액·부채 공제 대상이 아니다. */
  function assetIncome(input) {
    var reg = regionOf(input.region);
    var base = reg.baseAsset;
    var housing = Math.max(0, num(input.assets && input.assets.housing));
    var general = Math.max(0, num(input.assets && input.assets.general));
    var financial = Math.max(0, num(input.assets && input.assets.financial));
    var carValue = Math.max(0, num(input.assets && input.assets.carValue));
    var carType = carTypeOf(input.assets && input.assets.carType);
    var debt = Math.max(0, num(input.debt));

    // 1) 기본재산액 차감
    var baseLeft = base;
    var hAfterBase = Math.max(0, housing - baseLeft);
    baseLeft = Math.max(0, baseLeft - housing);
    var gAfterBase = Math.max(0, general - baseLeft);
    baseLeft = Math.max(0, baseLeft - general);
    var fAfterBase = Math.max(0, financial - baseLeft);
    baseLeft = Math.max(0, baseLeft - financial);

    // 2) 부채 차감 (주거용 → 일반 → 금융)
    var debtLeft = debt;
    var hNet = Math.max(0, hAfterBase - debtLeft);
    debtLeft = Math.max(0, debtLeft - hAfterBase);
    var gNet = Math.max(0, gAfterBase - debtLeft);
    debtLeft = Math.max(0, debtLeft - gAfterBase);
    var fNet = Math.max(0, fAfterBase - debtLeft);
    debtLeft = Math.max(0, debtLeft - fAfterBase);

    // 3) 금융재산 생활준비금
    var fReserve = Math.min(fNet, FINANCIAL_RESERVE);
    var fTaxable = Math.max(0, fNet - fReserve);

    var housingIncome = hNet * ASSET_RATE.housing;
    var generalIncome = gNet * ASSET_RATE.general;
    var financialIncome = fTaxable * ASSET_RATE.financial;
    var carIncome = carValue * carType.rate;

    var total = housingIncome + generalIncome + financialIncome + carIncome;

    return {
      base: base,
      baseLeft: baseLeft,
      housing: { value: housing, afterBase: hAfterBase, net: hNet, rate: ASSET_RATE.housing, income: housingIncome },
      general: { value: general, afterBase: gAfterBase, net: gNet, rate: ASSET_RATE.general, income: generalIncome },
      financial: { value: financial, afterBase: fAfterBase, net: fNet, reserve: fReserve, taxable: fTaxable, rate: ASSET_RATE.financial, income: financialIncome },
      car: { value: carValue, type: carType.key, label: carType.label, rate: carType.rate, income: carIncome },
      debt: { value: debt, left: debtLeft },
      total: Math.round(total)
    };
  }

  /* ── 주거급여 임차급여 ──────────────────────────────────────────────
     지급액 = min(기준임대료, 실제임차료) − 자기부담분
     자기부담분 = (소득인정액 − 생계급여 선정기준) × 30%  (초과할 때만)
     10원 단위 올림 · 1만 원 미만이면 1만 원 · 실제임차료가 기준임대료의 5배를 넘으면 1만 원 */
  function housingBenefit(input, siBasic, basicThreshold) {
    var reg = regionOf(input.region);
    var n = input.household;
    var standard = rentStandardOf(reg.grade, n);
    var monthly = Math.max(0, num(input.rent && input.rent.monthly));
    var deposit = Math.max(0, num(input.rent && input.rent.deposit));
    var depositIncome = ceilUnit(deposit * 0.04 / 12, 10);
    var actual = monthly + depositIncome;   // 실제임차료
    var excess = Math.max(0, siBasic - basicThreshold);
    var selfBurden = ceilUnit(excess * 0.30, 10);
    var base = Math.min(standard, actual);
    var raw = base - selfBurden;
    var notes = [];
    var amount;

    if (actual > standard * 5) {
      amount = 10000;
      notes.push('실제임차료가 기준임대료의 5배를 넘어 1만 원으로 계산했습니다.');
    } else if (raw < 10000) {
      amount = 10000;
      notes.push('산정액이 1만 원 미만이라 1만 원으로 계산했습니다(최저 지급액).');
    } else {
      amount = ceilUnit(raw, 10);
    }

    return {
      grade: reg.grade,
      standard: standard,
      monthly: monthly,
      deposit: deposit,
      depositIncome: depositIncome,
      actual: actual,
      excess: excess,
      selfBurdenRate: 0.30,
      selfBurden: selfBurden,
      base: base,
      amount: amount,
      notes: notes
    };
  }

  /* ── 메인 계산 ─────────────────────────────────────────────────────── */
  function compute(input) {
    var n = Math.max(1, Math.min(20, Math.round(num(input.household) || 1)));
    var region = regionOf(input.region);
    var trait = traitOf(input.trait);

    var wage = Math.max(0, num(input.earned && input.earned.wage));
    var business = Math.max(0, num(input.earned && input.earned.business));
    var earned = wage + business;
    var transfer = Math.max(0, num(input.transfer));
    var expenses = Math.max(0, num(input.expenses));

    var dedBasic = earnedDeduction(earned, 'basic', trait.key);
    var dedMedical = earnedDeduction(earned, 'medical', trait.key);

    var evaluationBasic = Math.max(0, earned - dedBasic + transfer - expenses);
    var evaluationMedical = Math.max(0, earned - dedMedical + transfer - expenses);

    var property = assetIncome(input);
    var siBasic = Math.round(evaluationBasic + property.total);   // 생계·주거·교육급여 판정
    var siMedical = Math.round(evaluationMedical + property.total); // 의료급여 판정

    var t2027 = {
      basic: thresholdOf(n, 'basic', 2027),
      medical: thresholdOf(n, 'medical', 2027),
      housing: thresholdOf(n, 'housing', 2027),
      education: thresholdOf(n, 'education', 2027)
    };
    var t2026 = {
      basic: thresholdOf(n, 'basic', 2026),
      medical: thresholdOf(n, 'medical', 2026),
      housing: thresholdOf(n, 'housing', 2026),
      education: thresholdOf(n, 'education', 2026)
    };

    var verdicts = KIND_ORDER.map(function (kind) {
      var si = kind === 'medical' ? siMedical : siBasic;
      var limit = t2027[kind];
      var eligible = si <= limit;
      return {
        kind: kind,
        label: KIND_LABEL[kind],
        threshold: limit,
        recognized: si,
        eligible: eligible,
        gap: eligible ? limit - si : si - limit,   // 남은 금액 또는 초과 금액
        gapLabel: eligible ? '선정기준까지 남은 금액' : '선정기준 초과 금액'
      };
    });

    var basicVerdict = verdicts[0];
    var basicBenefit = basicVerdict.eligible ? Math.max(0, basicVerdict.threshold - basicVerdict.recognized) : 0;

    var housingVerdict = verdicts[2];
    var housing = housingBenefit(input, siBasic, t2027.basic);
    if (!housingVerdict.eligible) housing.amount = 0;
    housing.eligible = housingVerdict.eligible;

    // 2026년 기준 비교(자격 판정만 — 2026년 기준임대료 표는 반영하지 않는다)
    var compare = KIND_ORDER.map(function (kind) {
      var si = kind === 'medical' ? siMedical : siBasic;
      var was = si <= t2026[kind];
      var now = si <= t2027[kind];
      return {
        kind: kind,
        label: KIND_LABEL[kind],
        eligible2026: was,
        eligible2027: now,
        changed: was !== now,
        gained: !was && now,
        lost: was && !now,
        threshold2026: t2026[kind],
        threshold2027: t2027[kind],
        delta: t2027[kind] - t2026[kind]
      };
    });
    var basic2026 = basicVerdict.recognized <= t2026.basic
      ? Math.max(0, t2026.basic - basicVerdict.recognized) : 0;

    return {
      version: VERSION,
      asOf: AS_OF,
      household: n,
      region: region,
      trait: trait,
      median: { y2026: medianOf(n, 2026), y2027: medianOf(n, 2027) },
      income: {
        wage: wage,
        business: business,
        earned: earned,
        transfer: transfer,
        expenses: expenses,
        deductionBasic: Math.round(dedBasic),
        deductionMedical: Math.round(dedMedical),
        evaluationBasic: Math.round(evaluationBasic),
        evaluationMedical: Math.round(evaluationMedical)
      },
      property: property,
      recognized: { basic: siBasic, medical: siMedical },
      thresholds: { y2027: t2027, y2026: t2026 },
      verdicts: verdicts,
      basic: { eligible: basicVerdict.eligible, amount: basicBenefit, threshold: t2027.basic, amount2026: basic2026 },
      housing: housing,
      compare: compare,
      eduSupport: EDU_SUPPORT
    };
  }

  var api = {
    VERSION: VERSION,
    AS_OF: AS_OF,
    MEDIAN: MEDIAN,
    RATES: RATES,
    ASSET_RATE: ASSET_RATE,
    FINANCIAL_RESERVE: FINANCIAL_RESERVE,
    REGIONS: REGIONS,
    RENT_STANDARD: RENT_STANDARD,
    EDU_SUPPORT: EDU_SUPPORT,
    TRAITS: TRAITS,
    CAR_TYPES: CAR_TYPES,
    KIND_LABEL: KIND_LABEL,
    KIND_ORDER: KIND_ORDER,
    medianOf: medianOf,
    thresholdOf: thresholdOf,
    rentStandardOf: rentStandardOf,
    regionOf: regionOf,
    traitOf: traitOf,
    carTypeOf: carTypeOf,
    earnedDeduction: earnedDeduction,
    assetIncome: assetIncome,
    housingBenefit: housingBenefit,
    compute: compute
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  root.WelfarePlan = api;
  if (typeof globalThis !== 'undefined') globalThis.WelfarePlan = api;
})(typeof self !== 'undefined' ? self : this);

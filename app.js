/* ==========================================================================
   복지급여플랜 WelfarePlan — app.js
   입력·표시·공유·결과 이미지
   ========================================================================== */
(function () {
  'use strict';

  var E = (typeof WelfarePlan !== 'undefined') ? WelfarePlan
    : (typeof window !== 'undefined' ? window.WelfarePlan : null);
  if (!E) return;

  var FIELDS = ['household', 'region', 'trait', 'wage', 'business', 'transfer', 'expenses',
    'asset-housing', 'asset-general', 'asset-financial', 'car-type', 'car-value',
    'debt', 'rent-monthly', 'rent-deposit', 'dependents'];

  function $(id) {
    return document.getElementById(id);
  }
  function val(id) {
    var el = $(id);
    return el ? (el.value || '') : '';
  }
  function setText(id, s) {
    var el = $(id);
    if (el) el.textContent = s;
  }
  function setHTML(id, s) {
    var el = $(id);
    if (el) el.innerHTML = s;
  }
  function setClass(id, cls) {
    var el = $(id);
    if (el) el.className = cls;
  }
  function show(id, on) {
    var el = $(id);
    if (el) el.hidden = !on;
  }

  /* ── 숫자 표기 ─────────────────────────────────────────────────── */
  function comma(v) {
    var s = String(Math.round(Math.abs(Number(v) || 0)));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function won(v) { return comma(v) + '원'; }
  function manwon(v) {
    var n = Math.round(Number(v) || 0);
    if (Math.abs(n) >= 100000000) {
      var eok = Math.floor(n / 100000000);
      var rest = n - eok * 100000000;
      return eok + '억' + (rest >= 10000 ? ' ' + comma(Math.round(rest / 10000)) + '만' : '') + '원';
    }
    return comma(Math.round(n / 10000)) + '만 원';
  }
  function num(id) {
    var raw = String(val(id)).replace(/[^0-9]/g, '');
    return raw ? parseInt(raw, 10) : 0;
  }

  /* ── 입력 읽기 ─────────────────────────────────────────────────── */
  function readInput() {
    return {
      household: parseInt(val('household'), 10) || 1,
      region: val('region') || 'other',
      trait: val('trait') || 'none',
      earned: { wage: num('wage'), business: num('business') },
      transfer: num('transfer'),
      expenses: num('expenses'),
      assets: {
        housing: num('asset-housing'),
        general: num('asset-general'),
        financial: num('asset-financial'),
        carValue: num('car-value'),
        carType: val('car-type') || 'none'
      },
      debt: num('debt'),
      rent: { monthly: num('rent-monthly'), deposit: num('rent-deposit') },
      dependents: val('dependents') || 'none'
    };
  }

  /* ── 공유 링크 ─────────────────────────────────────────────────── */
  var PARAM = {
    household: 'hh', region: 'rg', trait: 'tr', wage: 'w', business: 'b', transfer: 't',
    expenses: 'x', 'asset-housing': 'ah', 'asset-general': 'ag', 'asset-financial': 'af',
    'car-type': 'ct', 'car-value': 'cv', debt: 'd', 'rent-monthly': 'rm', 'rent-deposit': 'rd'
  };
  function buildQuery() {
    var parts = [];
    for (var k in PARAM) {
      var v = val(k);
      if (v === '' || v == null) continue;
      if (/^(household|region|trait|car-type)$/.test(k) === false && v === '0') continue;
      parts.push(PARAM[k] + '=' + encodeURIComponent(v));
    }
    return parts.join('&');
  }
  function restoreFromUrl() {
    if (typeof location === 'undefined' || !location.search) return;
    var q = location.search.replace(/^\?/, '');
    if (!q) return;
    var map = {};
    q.split('&').forEach(function (kv) {
      var p = kv.split('=');
      map[p[0]] = decodeURIComponent(p[1] || '');
    });
    for (var k in PARAM) {
      if (map[PARAM[k]] !== undefined && $(k)) $(k).value = map[PARAM[k]];
    }
  }
  function syncUrl() {
    if (typeof history === 'undefined' || !history.replaceState) return;
    try {
      history.replaceState(null, '', location.pathname + '?' + buildQuery());
    } catch (e) { /* 무시 */ }
  }

  /* ── 정적 표 ───────────────────────────────────────────────────── */
  function renderMedianTable() {
    var rows = [];
    for (var n = 1; n <= 7; n++) {
      var a = E.medianOf(n, 2026);
      var b = E.medianOf(n, 2027);
      rows.push('<tr><td>' + n + '인</td>' +
        '<td class="num">' + comma(a) + '</td>' +
        '<td class="num">' + comma(b) + '</td>' +
        '<td class="num">+' + comma(b - a) + '</td>' +
        '<td class="num">' + comma(E.thresholdOf(n, 'basic', 2027)) + '</td>' +
        '<td class="num">' + comma(E.thresholdOf(n, 'medical', 2027)) + '</td>' +
        '<td class="num">' + comma(E.thresholdOf(n, 'housing', 2027)) + '</td>' +
        '<td class="num">' + comma(E.thresholdOf(n, 'education', 2027)) + '</td></tr>');
    }
    setHTML('median-body', rows.join(''));
  }

  function renderRentTable() {
    var rows = [];
    for (var n = 1; n <= 7; n++) {
      rows.push('<tr><td>' + n + '인' + (n === 7 ? ' <small>(6인 동액)</small>' : '') + '</td>' +
        '<td class="num">' + comma(E.rentStandardOf(1, n)) + '</td>' +
        '<td class="num">' + comma(E.rentStandardOf(2, n)) + '</td>' +
        '<td class="num">' + comma(E.rentStandardOf(3, n)) + '</td>' +
        '<td class="num">' + comma(E.rentStandardOf(4, n)) + '</td></tr>');
    }
    setHTML('rent-body', rows.join(''));
  }

  /* ── 결과 표시 ─────────────────────────────────────────────────── */
  var KIND_COLOR = { basic: 'ok', medical: 'ok', housing: 'ok', education: 'ok' };

  function renderVerdicts(r) {
    r.verdicts.forEach(function (v) {
      var card = $('verdict-' + v.kind);
      if (card) card.className = 'verdict ' + (v.eligible ? 'pass' : 'fail');
      setText('v-th-' + v.kind, won(v.threshold));
      setText('v-si-' + v.kind, won(v.recognized));
      setText('v-gap-' + v.kind, v.eligible
        ? '선정기준까지 ' + won(v.gap) + ' 여유'
        : '선정기준을 ' + won(v.gap) + ' 초과');
      var status = $('vs-' + v.kind);
      if (status) {
        status.textContent = v.eligible ? '대상' : '탈락';
        status.className = 'v-status ' + (v.eligible ? 'pass' : 'fail');
      }
    });
  }

  function renderCompare(r) {
    var rows = r.compare.map(function (c) {
      var change = c.gained ? '<b class="up">새로 편입</b>'
        : c.lost ? '<b class="down">대상에서 제외</b>' : '변동 없음';
      return '<tr><td>' + c.label + '</td>' +
        '<td class="num">' + comma(c.threshold2026) + '</td>' +
        '<td class="num">' + comma(c.threshold2027) + '</td>' +
        '<td class="num">+' + comma(c.delta) + '</td>' +
        '<td>' + (c.eligible2026 ? '대상' : '탈락') + '</td>' +
        '<td>' + (c.eligible2027 ? '대상' : '탈락') + '</td>' +
        '<td>' + change + '</td></tr>';
    });
    setHTML('cmp-body', rows.join(''));
  }

  function renderWarnings(r, input) {
    var out = [];
    if (input.dependents === 'capable') {
      out.push('<div class="warn high"><b>부양의무자 기준 확인이 필요합니다</b><p>생계·의료급여는 부양의무자(1촌 직계혈족 및 그 배우자)의 소득·재산도 함께 봅니다. 부양의무자의 연소득이 1.3억 원을 넘거나 일반재산이 12억 원을 넘으면 소득·재산이 기준 이하여도 탈락할 수 있습니다. 이 계산기의 판정은 소득·재산만 반영했습니다.</p></div>');
    }
    if (input.assets.carType === 'full' && input.assets.carValue > 0) {
      out.push('<div class="warn"><b>자동차는 차량가액의 100%를 월 소득으로 봅니다</b><p>차량가액 ' + won(input.assets.carValue) + '이 그대로 월 소득환산액에 들어갑니다. 2,000cc 미만이면서 연식 10년 이상이거나 차량가액 500만 원 미만이면 일반재산 환산율(4.17%)을 적용받을 수 있으니 유형을 다시 확인해 보세요.</p></div>');
    }
    if (r.property.debt.left > 0) {
      out.push('<div class="warn low"><b>부채가 재산을 모두 덮었습니다</b><p>부채 ' + won(r.property.debt.value) + ' 중 ' + won(r.property.debt.left) + '은 차감할 재산이 없어 반영되지 않았습니다(자동차에는 부채 공제가 적용되지 않습니다).</p></div>');
    }
    if (r.housing.eligible && r.housing.notes.length) {
      out.push('<div class="warn low"><b>주거급여 최저 지급액이 적용되었습니다</b><p>' + r.housing.notes.join(' ') + '</p></div>');
    }
    if (r.housing.eligible && r.housing.selfBurden > 0) {
      out.push('<div class="warn low"><b>주거급여 자기부담분 ' + won(r.housing.selfBurden) + '</b><p>소득인정액이 생계급여 선정기준을 ' + won(r.housing.excess) + ' 초과해, 초과분의 30%를 임차급여에서 뺐습니다.</p></div>');
    }
    if (!r.verdicts[3].eligible && r.verdicts[2].eligible) {
      out.push('<div class="warn low"><b>교육급여는 별도 기준입니다</b><p>교육급여 선정기준은 중위소득 50%(' + won(r.thresholds.y2027.education) + ')로, 주거급여(48%)보다 조금 높습니다. 초·중·고 재학생이 있는 가구는 교육급여를 따로 신청하세요.</p></div>');
    }
    if (r.verdicts.some ? r.verdicts.some(function (v) { return v.eligible; }) : true) {
      out.push('<div class="warn low"><b>2027-01-01 이후 신청·조사분부터 적용됩니다</b><p>2026년 12월 31일까지 신청하면 2026년 기준으로 심사합니다. 생계·의료는 복지부, 주거는 국토부, 교육은 교육부 고시로 소관이 다르고, 실제 지급은 지자체 조사·확정 결과에 따릅니다.</p></div>');
    }
    setHTML('warn-list', out.join(''));
  }

  function renderSummary(r) {
    var names = r.verdicts.filter(function (v) { return v.eligible; }).map(function (v) { return v.label; });
    var rec = $('rec');
    if (!names.length) {
      var nearest = r.verdicts.slice().sort(function (a, b) { return a.gap - b.gap; })[0];
      if (rec) rec.className = 'rec alert';
      setText('rec-tag', '4종 모두 탈락');
      setText('rec-title', '2027년 기준으로도 선정기준을 넘습니다');
      setText('rec-text', '가장 가까운 급여는 ' + nearest.label + '이고, 선정기준까지 ' + won(nearest.gap) + '이 모자랍니다.');
      setText('rec-foot', '소득·재산이 줄거나 가구원이 늘면 결과가 달라집니다. 조건 링크로 저장해 두고 다시 확인해 보세요.');
    } else {
      if (rec) rec.className = 'rec';
      setText('rec-tag', names.length + '종 대상');
      setText('rec-title', names.join(' · ') + ' 수급 가능성이 있습니다');
      var extra = [];
      if (r.basic && r.basic.eligible) extra.push('생계급여 ' + won(r.basic.amount));
      if (r.housing.eligible) extra.push('임차급여 ' + won(r.housing.amount));
      setText('rec-text', extra.length ? '예상 금액: ' + extra.join(' · ') : '급여 종류별 선정기준과 소득인정액을 아래에서 확인하세요.');
      setText('rec-foot', '2026년 기준 생계급여액은 ' + won(r.basic.amount2026) + '이었습니다(선정기준만 바꾼 비교).');
    }
  }

  function render() {
    var input = readInput();
    var r = E.compute(input);

    setText('kpi-si-basic', won(r.recognized.basic));
    setText('kpi-si-medical', won(r.recognized.medical));
    setText('kpi-basic-amount', r.basic.eligible ? won(r.basic.amount) : '대상 아님');
    setText('kpi-basic-foot', r.basic.eligible
      ? '선정기준 ' + won(r.basic.threshold) + ' − 소득인정액'
      : '선정기준 ' + won(r.basic.threshold) + ' 초과');
    setText('kpi-housing-amount', r.housing.eligible ? won(r.housing.amount) : '대상 아님');
    setText('kpi-housing-foot', r.housing.eligible
      ? '기준임대료 ' + won(r.housing.standard)
      : '주거급여 선정기준 ' + won(r.thresholds.y2027.housing) + ' 초과');

    renderVerdicts(r);
    renderSummary(r);
    renderCompare(r);

    setText('bd-earned', won(r.income.earned));
    setText('bd-ded-basic', '− ' + won(r.income.deductionBasic));
    setText('bd-ded-medical', '− ' + won(r.income.deductionMedical));
    setText('bd-transfer', won(r.income.transfer));
    setText('bd-expense', '− ' + won(r.income.expenses));
    setText('bd-eval-basic', won(r.income.evaluationBasic));
    setText('bd-eval-medical', won(r.income.evaluationMedical));
    setText('bd-prop', won(r.property.total));
    setText('bd-si-basic', won(r.recognized.basic));
    setText('bd-si-medical', won(r.recognized.medical));

    setText('pr-housing-value', r.property.housing.value ? won(r.property.housing.value) : '—');
    setText('pr-housing-net', won(r.property.housing.net));
    setText('pr-housing-income', won(r.property.housing.income));
    setText('pr-general-value', r.property.general.value ? won(r.property.general.value) : '—');
    setText('pr-general-net', won(r.property.general.net));
    setText('pr-general-income', won(r.property.general.income));
    setText('pr-financial-value', r.property.financial.value ? won(r.property.financial.value) : '—');
    setText('pr-financial-net', won(r.property.financial.taxable) + (r.property.financial.reserve ? ' (준비금 ' + won(r.property.financial.reserve) + ' 공제)' : ''));
    setText('pr-financial-income', won(r.property.financial.income));
    setText('pr-car-value', r.property.car.value ? won(r.property.car.value) : '—');
    setText('pr-car-net', r.property.car.type === 'exempt' ? '재산 미포함' : won(r.property.car.value));
    setText('pr-car-rate', r.property.car.rate ? (r.property.car.rate * 100).toFixed(2).replace(/\.?0+$/, '') + '%' : '0%');
    setText('pr-car-income', won(r.property.car.income));
    setText('pr-total', won(r.property.total));
    setText('pr-base', won(r.property.base));

    setText('basic-line', r.basic.eligible
      ? '생계급여 예상액 ' + won(r.basic.amount) + ' (선정기준 ' + won(r.basic.threshold) + ' − 소득인정액 ' + won(r.recognized.basic) + ')'
      : '생계급여 선정기준 ' + won(r.basic.threshold) + '을 소득인정액이 ' + won(r.recognized.basic - r.basic.threshold) + ' 초과해 대상이 아닙니다.');

    setText('hb-grade', r.housing.grade + '급지');
    setText('hb-standard', won(r.housing.standard));
    setText('hb-deposit-income', won(r.housing.depositIncome));
    setText('hb-actual', r.housing.actual ? won(r.housing.actual) : '—');
    setText('hb-base', won(r.housing.base));
    setText('hb-self', r.housing.selfBurden ? '− ' + won(r.housing.selfBurden) : '0원');
    setText('hb-amount', r.housing.eligible ? won(r.housing.amount) : '대상 아님');
    var hbNote;
    if (!r.housing.eligible) {
      hbNote = '주거급여 선정기준(' + won(r.thresholds.y2027.housing) + ')을 넘어 임차급여 대상이 아닙니다.';
    } else if (r.housing.notes.length) {
      hbNote = r.housing.notes.join(' ');
    } else if (r.housing.selfBurden > 0) {
      hbNote = '소득인정액이 생계급여 선정기준을 ' + won(r.housing.excess) + ' 넘어, 초과분의 30%인 ' +
        won(r.housing.selfBurden) + '을 자기부담분으로 뺐습니다.';
    } else {
      hbNote = '소득인정액이 생계급여 선정기준 이하라 자기부담분이 없습니다.';
    }
    setText('hb-note', hbNote);

    renderWarnings(r, input);
    show('input-error', false);
    syncUrl();
    window.__last = r;
    return r;
  }

  /* ── 요약 텍스트 ───────────────────────────────────────────────── */
  function summaryText(r) {
    var lines = [];
    lines.push('[복지급여플랜] 2027년 기초생활보장 판정');
    lines.push('· 가구: ' + r.household + '인 · ' + r.region.label + ' (' + r.region.note + ')');
    lines.push('· 2027 기준 중위소득: ' + won(r.median.y2027));
    lines.push('· 소득인정액(생계·주거·교육): ' + won(r.recognized.basic));
    lines.push('· 소득인정액(의료급여): ' + won(r.recognized.medical));
    r.verdicts.forEach(function (v) {
      lines.push('· ' + v.label + ': ' + (v.eligible ? '대상 (선정기준까지 ' + won(v.gap) + ' 여유)' : '탈락 (선정기준 ' + won(v.gap) + ' 초과)') + ' / 기준 ' + won(v.threshold));
    });
    lines.push('· 생계급여 예상액: ' + (r.basic.eligible ? won(r.basic.amount) : '대상 아님'));
    lines.push('· 주거급여 임차급여: ' + (r.housing.eligible ? won(r.housing.amount) + ' (기준임대료 ' + won(r.housing.standard) + ', 자기부담 ' + won(r.housing.selfBurden) + ')' : '대상 아님'));
    lines.push('· 2026년 기준 생계급여액: ' + won(r.basic.amount2026));
    lines.push('· 근거: 복지부고시 2026-157호 · 국토부고시 2026-455호 · 교육부고시 2026-21호 (2027-01-01 시행)');
    lines.push('· 실제 수급 여부는 지자체 조사·확정 결과에 따릅니다.');
    lines.push('https://jkjh4214-art.github.io/welfare-plan/');
    return lines.join('\n');
  }

  function copyText(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
    }
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select && ta.select();
      var ok = document.execCommand ? document.execCommand('copy') : false;
      document.body.removeChild(ta);
      return ok ? true : false;
    } catch (e) { return false; }
  }

  /* ── 결과 이미지 (1080×1350) ───────────────────────────────────── */
  function exportCard() {
    var r = window.__last || render();
    var canvas = document.createElement('canvas');
    if (!canvas || !canvas.getContext) return false;
    var W = 1080, H = 1350;
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    if (!ctx) return false;

    var bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#f2f7f4');
    bg.addColorStop(1, '#e3efe9');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#1e5b4f';
    ctx.fillRect(0, 0, W, 14);

    ctx.fillStyle = '#1e5b4f';
    ctx.font = '700 34px system-ui, -apple-system, "Malgun Gothic", sans-serif';
    ctx.fillText('복지급여플랜 WelfarePlan', 70, 110);
    ctx.fillStyle = '#64717f';
    ctx.font = '500 26px system-ui, -apple-system, "Malgun Gothic", sans-serif';
    ctx.fillText('2027년 기초생활보장 수급자격 판정', 70, 152);

    ctx.fillStyle = '#141b24';
    ctx.font = '800 62px system-ui, -apple-system, "Malgun Gothic", sans-serif';
    var names = r.verdicts.filter(function (v) { return v.eligible; }).map(function (v) { return v.label; });
    ctx.fillText(names.length ? names.join(' · ') + ' 대상' : '4종 모두 탈락', 70, 240);

    ctx.fillStyle = '#35414f';
    ctx.font = '600 30px system-ui, -apple-system, "Malgun Gothic", sans-serif';
    ctx.fillText(r.household + '인 가구 · ' + r.region.label + ' (' + r.region.grade + '급지)', 70, 292);

    // KPI 카드 2×2
    var cards = [
      ['소득인정액 (생계·주거·교육)', won(r.recognized.basic)],
      ['소득인정액 (의료급여)', won(r.recognized.medical)],
      ['생계급여 예상액', r.basic.eligible ? won(r.basic.amount) : '대상 아님'],
      ['주거급여 임차급여', r.housing.eligible ? won(r.housing.amount) : '대상 아님']
    ];
    var cw = (W - 70 * 2 - 24) / 2, ch = 150;
    cards.forEach(function (c, i) {
      var x = 70 + (i % 2) * (cw + 24);
      var y = 340 + Math.floor(i / 2) * (ch + 20);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#d6e4dd';
      ctx.lineWidth = 2;
      roundRect(ctx, x, y, cw, ch, 20);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#64717f';
      ctx.font = '600 24px system-ui, -apple-system, "Malgun Gothic", sans-serif';
      ctx.fillText(c[0], x + 26, y + 52);
      ctx.fillStyle = '#1e5b4f';
      ctx.font = '800 40px system-ui, -apple-system, "Malgun Gothic", sans-serif';
      ctx.fillText(c[1], x + 26, y + 108);
    });

    // 판정 4줄
    var y0 = 700;
    r.verdicts.forEach(function (v, i) {
      var y = y0 + i * 88;
      ctx.fillStyle = v.eligible ? '#1e5b4f' : '#9a3412';
      ctx.beginPath();
      ctx.arc(84, y - 10, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#141b24';
      ctx.font = '700 34px system-ui, -apple-system, "Malgun Gothic", sans-serif';
      ctx.fillText(v.label, 120, y);
      ctx.fillStyle = v.eligible ? '#1e5b4f' : '#9a3412';
      ctx.font = '700 32px system-ui, -apple-system, "Malgun Gothic", sans-serif';
      ctx.fillText(v.eligible ? '대상' : '탈락', 330, y);
      ctx.fillStyle = '#64717f';
      ctx.font = '500 28px system-ui, -apple-system, "Malgun Gothic", sans-serif';
      ctx.fillText((v.eligible ? '여유 ' : '초과 ') + won(v.gap), 470, y);
    });

    // 비교
    var gained = r.compare.filter(function (c) { return c.gained; }).map(function (c) { return c.label; });
    ctx.fillStyle = '#1e5b4f';
    ctx.font = '700 30px system-ui, -apple-system, "Malgun Gothic", sans-serif';
    ctx.fillText(gained.length ? ('2026년엔 탈락 → 2027년 새로 편입: ' + gained.join(', ')) : '2026년 대비 새로 편입된 급여 없음', 70, 1080);

    ctx.fillStyle = '#64717f';
    ctx.font = '500 24px system-ui, -apple-system, "Malgun Gothic", sans-serif';
    ctx.fillText('근거: 복지부고시 2026-157호 · 국토부고시 2026-455호 · 교육부고시 2026-21호', 70, 1180);
    ctx.fillText('실제 수급 여부·급여액은 지자체 조사·확정 결과에 따릅니다.', 70, 1216);
    ctx.fillStyle = '#1e5b4f';
    ctx.font = '700 26px system-ui, -apple-system, "Malgun Gothic", sans-serif';
    ctx.fillText('jkjh4214-art.github.io/welfare-plan/', 70, 1290);

    try {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (!blob) return;
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'welfare-plan-' + r.household + 'in-' + r.recognized.basic + '.png';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        }, 'image/png');
      } else if (canvas.toDataURL) {
        var a2 = document.createElement('a');
        a2.href = canvas.toDataURL('image/png');
        a2.download = 'welfare-plan.png';
        document.body.appendChild(a2);
        a2.click();
        document.body.removeChild(a2);
      }
      return true;
    } catch (e) { return false; }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /* ── 초기화 ───────────────────────────────────────────────────── */
  function init() {
    restoreFromUrl();
    renderMedianTable();
    renderRentTable();

    FIELDS.forEach(function (id) {
      var el = $(id);
      if (!el || !el.addEventListener) return;
      el.addEventListener('input', render);
      el.addEventListener('change', render);
    });

    var btnCopy = $('btn-copy');
    if (btnCopy && btnCopy.addEventListener) {
      btnCopy.addEventListener('click', function () {
        var r = window.__last || render();
        var ok = copyText(summaryText(r));
        setText('share-msg', ok === false ? '복사가 막혀 있습니다. 화면의 값을 직접 선택해 복사해 주세요.' : '요약을 복사했습니다. 카카오톡·메시지에 붙여 넣으세요.');
      });
    }
    var btnLink = $('btn-link');
    if (btnLink && btnLink.addEventListener) {
      btnLink.addEventListener('click', function () {
        var url = location.origin + location.pathname + '?' + buildQuery();
        var ok = copyText(url);
        setText('share-msg', ok === false ? '복사가 막혀 있습니다.' : '조건 링크를 복사했습니다.');
      });
    }
    var btnCard = $('btn-card');
    if (btnCard && btnCard.addEventListener) {
      btnCard.addEventListener('click', function () {
        var ok = exportCard();
        setText('share-msg', ok ? '결과 이미지를 저장했습니다(1080×1350).' : '이 브라우저에서는 이미지 저장을 지원하지 않습니다.');
      });
    }

    setText('share-msg', '결과 이미지는 1080×1350 크기로 저장됩니다. 이름·주소는 담기지 않습니다.');
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading' && document.addEventListener) {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  // 테스트·디버그용
  if (typeof window !== 'undefined') {
    window.WelfarePlanApp = { render: render, summaryText: summaryText, exportCard: exportCard, readInput: readInput };
  }
})();

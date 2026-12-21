/*
 * 实验台「循环顺序」（_includes/loop-order-lab.html 引入）
 *   上半：n = 8 的访存示意。三种写法的循环顺序与 cpp-matmul-performance 的 results/src/blocking.cpp 一致：
 *         ijk：i → j → k；ikj：i → k → j；分块：ii → jj → kk → i → k → j（块内 ikj）。
 *         每一步是一次乘加 C[i][j] += A[i][k] * B[k][j]，脚本只按循环顺序推出读到的下标，不涉及任何硬件结论。
 *   下半：实测。数字来自页面里的 JSON（_data/loop_lab.yml，逐条照抄原始 CSV），脚本只排版、算比值，不改值。
 */
(function () {
  'use strict';

  var N = 8; // 示意规模
  var BS = 4; // 分块示意的块大小
  var TRAIL = 10; // 高亮拖尾的步数
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function $(root, sel) {
    return root.querySelector(sel);
  }
  function make(tag, cls, parent, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  /* ---------- 循环顺序：生成每一步的 [i, k, j] ---------- */
  function steps(mode) {
    var out = [], i, j, k, ii, jj, kk;
    if (mode === 'ijk') {
      for (i = 0; i < N; i++) for (j = 0; j < N; j++) for (k = 0; k < N; k++) out.push([i, k, j]);
    } else if (mode === 'ikj') {
      for (i = 0; i < N; i++) for (k = 0; k < N; k++) for (j = 0; j < N; j++) out.push([i, k, j]);
    } else {
      for (ii = 0; ii < N; ii += BS)
        for (jj = 0; jj < N; jj += BS)
          for (kk = 0; kk < N; kk += BS)
            for (i = ii; i < Math.min(ii + BS, N); i++)
              for (k = kk; k < Math.min(kk + BS, N); k++)
                for (j = jj; j < Math.min(jj + BS, N); j++) out.push([i, k, j]);
    }
    return out;
  }

  // 代码面板：照仓库源码精简（省略 C 清零），每个循环变量右侧显示当前值
  var CODE = {
    ijk: [
      ['for (int i = 0; i < n; ++i)', 'i'],
      ['  for (int j = 0; j < n; ++j)', 'j'],
      ['    for (int k = 0; k < n; ++k)', 'k'],
      ['      C[i][j] += A[i][k] * B[k][j];', '*']
    ],
    ikj: [
      ['for (int i = 0; i < n; ++i)', 'i'],
      ['  for (int k = 0; k < n; ++k) {', 'k'],
      ['    const int aik = A[i][k];', ''],
      ['    for (int j = 0; j < n; ++j)', 'j'],
      ['      C[i][j] += aik * B[k][j];', '*'],
      ['  }', '']
    ],
    blocked: [
      ['for (ii) for (jj) for (kk)', 'blk'],
      ['  for (int i = ii; i < i_end; ++i)', 'i'],
      ['    for (int k = kk; k < k_end; ++k)', 'k'],
      ['      for (int j = jj; j < j_end; ++j)', 'j'],
      ['        C[i][j] += aik * B[k][j];', '*']
    ]
  };

  function initLab(root) {
    var data;
    try {
      data = JSON.parse($(root, 'script[type="application/json"]').textContent);
    } catch (e) {
      return;
    }

    var state = {
      mode: 'ikj',
      speed: 32,
      size: 128,
      list: [],
      s: 0, // 已完成的乘加次数
      acc: 0, // 播放时累积的小数步
      playing: false,
      raf: 0,
      last: 0,
      seenA: [],
      seenB: [],
      cnt: [], // 每个 C 元素已累加的次数
      contig: 0 // 地址 +1 的相邻访问次数
    };

    /* ----- 搭骨架：代码面板、三个矩阵、内存条 ----- */
    var codeEl = $(root, '[data-zq-code]');
    var matsEl = $(root, '[data-zq-mats]');
    var stripEl = $(root, '[data-zq-strip]');
    var strideEl = $(root, '[data-zq-stride]');
    var contigEl = $(root, '[data-zq-contig]');
    var canvas = $(root, '[data-zq-trace]');
    var playBtn = $(root, '[data-act="play"]');

    function grid(name) {
      var wrap = make('div', 'zq-lab-mat', matsEl);
      make('div', 'zq-lab-mat-name', wrap, name);
      var g = make('div', 'zq-lab-grid', wrap);
      var cells = [];
      for (var x = 0; x < N * N; x++) cells.push(make('i', null, g));
      return cells;
    }
    var cellsA = grid('A');
    make('span', 'zq-lab-op', matsEl, '×');
    var cellsB = grid('B');
    make('span', 'zq-lab-op', matsEl, '=');
    var cellsC = grid('C');
    var cellsM = [];
    for (var x = 0; x < N * N; x++) {
      var cell = make('i', x % N === 0 && x ? 'is-row' : null, stripEl);
      cellsM.push(cell);
    }

    var codeVals = {};
    var bodyLine = null;
    function buildCode() {
      codeEl.textContent = '';
      codeVals = {};
      bodyLine = null;
      CODE[state.mode].forEach(function (row) {
        var line = make('div', 'zq-lab-line', codeEl);
        make('code', null, line, row[0]);
        if (row[1] === '*') {
          bodyLine = line;
          line.classList.add('is-body');
        } else if (row[1]) {
          codeVals[row[1]] = make('span', 'zq-lab-val', line, '');
        }
      });
    }

    /* ----- 状态推进 ----- */
    function reset() {
      state.list = steps(state.mode);
      state.s = 0;
      state.acc = 0;
      state.seenA = new Array(N * N).fill(-1e9);
      state.seenB = new Array(N * N).fill(-1e9);
      state.cnt = new Array(N * N).fill(0);
      state.contig = 0;
      state.prevAddr = null;
      state.trace = [];
    }

    function advance(count) {
      while (count-- > 0 && state.s < state.list.length) {
        var st = state.list[state.s];
        var i = st[0], k = st[1], j = st[2];
        var addr = k * N + j;
        state.seenA[i * N + k] = state.s;
        state.seenB[addr] = state.s;
        state.cnt[i * N + j]++;
        if (state.prevAddr !== null && addr - state.prevAddr === 1) state.contig++;
        state.trace.push([addr, state.prevAddr !== null && addr - state.prevAddr === 1]);
        state.lastStride = state.prevAddr === null ? null : addr - state.prevAddr;
        state.prevAddr = addr;
        state.s++;
      }
    }

    /* ----- 绘制 ----- */
    function heat(seen, idx) {
      var age = state.s - 1 - seen[idx];
      return age < 0 || age >= TRAIL ? 0 : 1 - age / TRAIL;
    }

    function paint() {
      var cur = state.s > 0 ? state.list[state.s - 1] : null;
      var x, h;
      for (x = 0; x < N * N; x++) {
        h = heat(state.seenA, x);
        cellsA[x].style.setProperty('--h', h.toFixed(3));
        cellsA[x].className = cur && x === cur[0] * N + cur[1] ? 'is-cur' : '';
        h = heat(state.seenB, x);
        cellsB[x].style.setProperty('--h', h.toFixed(3));
        cellsM[x].style.setProperty('--h', h.toFixed(3));
        var isCurB = cur && x === cur[1] * N + cur[2];
        cellsB[x].className = isCurB ? 'is-cur' : '';
        cellsM[x].className = (x % N === 0 && x ? 'is-row' : '') + (isCurB ? ' is-cur' : '');
        cellsC[x].style.setProperty('--f', (state.cnt[x] / N).toFixed(3));
        cellsC[x].className = (cur && x === cur[0] * N + cur[2] ? 'is-cur' : '') + (state.cnt[x] === N ? ' is-done' : '');
      }

      // 代码面板里的循环变量
      if (cur) {
        if (codeVals.i) codeVals.i.textContent = '// i = ' + cur[0];
        if (codeVals.k) codeVals.k.textContent = '// k = ' + cur[1];
        if (codeVals.j) codeVals.j.textContent = '// j = ' + cur[2];
        if (codeVals.blk)
          codeVals.blk.textContent =
            '// ii=' + Math.floor(cur[0] / BS) * BS + ' jj=' + Math.floor(cur[2] / BS) * BS + ' kk=' + Math.floor(cur[1] / BS) * BS;
      } else {
        Object.keys(codeVals).forEach(function (key) {
          codeVals[key].textContent = '';
        });
      }
      if (bodyLine) bodyLine.classList.toggle('is-on', !!cur);

      // 这一步的地址跨度
      var d = state.lastStride;
      if (d == null) strideEl.textContent = state.s ? '第一次读' : ' ';
      else if (d === 1) strideEl.innerHTML = '这一步跨度 <b class="is-good">+1</b>：紧挨着上一次';
      else if (d === N) strideEl.innerHTML = '这一步跨度 <b>+' + N + '</b>：跳过一整行';
      else strideEl.innerHTML = '这一步跨度 <b>' + (d > 0 ? '+' : '−') + Math.abs(d) + '</b>';

      contigEl.textContent = state.s > 1 ? ((state.contig / (state.s - 1)) * 100).toFixed(1) + '%' : '—';
      drawTrace();
    }

    function drawTrace() {
      var W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W || !H) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(W * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      var ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var good = cssVar('--zq-accent-text', '#76b900');
      var muted = cssVar('--text-muted-color', '#8c8c8c');
      var line = cssVar('--zq-line', '#262626');
      var padL = 4, padR = 4, padT = 6, padB = 6;
      var total = N * N * N;
      function X(s) {
        return padL + (s / (total - 1)) * (W - padL - padR);
      }
      function Y(a) {
        return H - padB - (a / (N * N - 1)) * (H - padT - padB);
      }
      // 每 N 个地址（B 的一行）一条横线
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      for (var r = 0; r <= N; r++) {
        var yy = Math.round(Y(Math.min(r * N, N * N - 1))) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padL, yy);
        ctx.lineTo(W - padR, yy);
        ctx.stroke();
      }
      var dot = Math.max(1.5, Math.min(2.5, (W - padL - padR) / total));
      for (var s = 0; s < state.trace.length; s++) {
        var t = state.trace[s];
        ctx.fillStyle = t[1] ? good : muted;
        ctx.globalAlpha = t[1] ? 0.95 : 0.55;
        ctx.fillRect(X(s) - dot / 2, Y(t[0]) - dot / 2, dot, dot);
      }
      ctx.globalAlpha = 1;
      if (state.trace.length) {
        var lastS = state.trace.length - 1;
        ctx.fillStyle = good;
        ctx.beginPath();
        ctx.arc(X(lastS), Y(state.trace[lastS][0]), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* ----- 播放控制 ----- */
    function frame(ts) {
      state.raf = 0;
      if (!state.playing) return;
      var dt = state.last ? Math.min(100, ts - state.last) : 16;
      state.last = ts;
      state.acc += (dt / 1000) * state.speed;
      var n = Math.floor(state.acc);
      state.acc -= n;
      if (n) {
        advance(n);
        paint();
      }
      if (state.s >= state.list.length) {
        setPlaying(false);
        return;
      }
      state.raf = requestAnimationFrame(frame);
    }
    function setPlaying(v) {
      if (v && state.s >= state.list.length) {
        reset();
        paint();
      }
      state.playing = v;
      state.last = 0;
      playBtn.textContent = v ? '暂停' : state.s >= state.list.length && state.s ? '再放一遍' : '播放';
      playBtn.setAttribute('aria-pressed', v ? 'true' : 'false');
      if (v && !state.raf) state.raf = requestAnimationFrame(frame);
    }

    playBtn.addEventListener('click', function () {
      setPlaying(!state.playing);
    });
    $(root, '[data-act="step"]').addEventListener('click', function () {
      setPlaying(false);
      if (state.s >= state.list.length) reset();
      advance(1);
      paint();
    });
    $(root, '[data-act="reset"]').addEventListener('click', function () {
      setPlaying(false);
      reset();
      paint();
    });

    function segment(sel, onPick) {
      var seg = $(root, sel);
      seg.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        Array.prototype.forEach.call(seg.querySelectorAll('button'), function (o) {
          o.setAttribute('aria-pressed', o === b ? 'true' : 'false');
        });
        onPick(b.getAttribute('data-v'));
      });
    }
    segment('[data-zq-mode]', function (v) {
      var wasPlaying = state.playing;
      setPlaying(false);
      state.mode = v;
      buildCode();
      reset();
      paint();
      renderMeasured();
      if (wasPlaying) setPlaying(true);
    });
    segment('[data-zq-speed]', function (v) {
      state.speed = +v;
    });
    segment('[data-zq-size]', function (v) {
      state.size = +v;
      renderMeasured();
    });

    /* ----- 实测：分布图 + 赛跑 ----- */
    var headEl = $(root, '[data-zq-headline]');
    var chartEl = $(root, '[data-zq-chart]');
    var raceEl = $(root, '[data-zq-race]');
    var srcEl = $(root, '[data-zq-src]');
    var raceBtn = $(root, '[data-act="race"]');
    var raceTimer = 0;

    function dataset() {
      return state.mode === 'blocked' ? data.blocking : data.loop_order;
    }
    function runsFor(ds) {
      var size = ds.sizes.filter(function (z) {
        return +z.n === state.size;
      })[0];
      return size ? size.runs : [];
    }
    function med(run) {
      return parseFloat(run.median);
    }
    function pct(a, b) {
      var v = (a / b - 1) * 100;
      return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + '%';
    }

    function renderMeasured() {
      stopRace();
      var ds = dataset();
      var all = runsFor(ds);
      var byAlg = {};
      all.forEach(function (r) {
        byAlg[r.alg] = r;
      });
      // 分块组里不画 ijk：它比其余几条慢近十倍，画进来会把分块之间的差别压扁
      var runs = state.mode === 'blocked' ? all.filter(function (r) { return r.alg !== 'ijk'; }) : all;

      headEl.textContent = '';
      if (state.mode === 'blocked') {
        var blocked = runs.filter(function (r) { return r.alg.indexOf('blocked') === 0; });
        var best = blocked.reduce(function (a, b) { return med(a) <= med(b) ? a : b; });
        var faster = med(best) < med(byAlg.ikj);
        make('span', 'zq-lab-big' + (faster ? '' : ' is-neg'), headEl, pct(med(best), med(byAlg.ikj)));
        make('span', 'zq-lab-bigcap', headEl,
          '最快的分块 ' + best.alg + ' 比 ikj ' + (faster ? '快' : '慢') + '（中位数，n = ' + state.size + '）。' +
          (byAlg.ijk ? '这组里 ijk 是 ' + byAlg.ijk.median + ' ms，没画进图。' : ''));
      } else {
        make('span', 'zq-lab-big', headEl, (med(byAlg.ijk) / med(byAlg.ikj)).toFixed(2) + '×');
        make('span', 'zq-lab-bigcap', headEl, 'ijk 中位数 ÷ ikj 中位数（n = ' + state.size + '）');
      }

      var max = 0;
      runs.forEach(function (r) {
        r.samples.forEach(function (v) {
          max = Math.max(max, parseFloat(v));
        });
      });
      max *= 1.06;

      chartEl.textContent = '';
      raceEl.textContent = '';
      runs.forEach(function (r) {
        var focus = r.alg === state.mode || (state.mode === 'blocked' && r.alg === 'ikj');
        var row = make('div', 'zq-lab-row' + (focus ? ' is-focus' : ''), chartEl);
        make('span', 'zq-lab-alg', row, r.alg);
        var track = make('span', 'zq-lab-track', row);
        var bar = make('i', 'zq-lab-barfill', track);
        bar.style.width = (med(r) / max) * 100 + '%';
        r.samples.forEach(function (v, idx) {
          var d = make('b', 'zq-lab-sample', track);
          d.style.left = (parseFloat(v) / max) * 100 + '%';
          d.style.top = 20 + idx * 15 + '%';
          d.title = '第 ' + (idx + 1) + ' 次：' + v + ' ms';
        });
        make('span', 'zq-lab-ms', row, r.median + ' ms');

        var rrow = make('div', 'zq-lab-row' + (focus ? ' is-focus' : ''), raceEl);
        make('span', 'zq-lab-alg', rrow, r.alg);
        var rtrack = make('span', 'zq-lab-track zq-lab-runway', rrow);
        make('i', 'zq-lab-runner', rtrack);
        make('span', 'zq-lab-ms zq-lab-finish', rrow, '');
      });

      srcEl.innerHTML = '';
      srcEl.appendChild(document.createTextNode('条是 5 次的中位数，点是每一次。来源：' + ds.day + ' '));
      var a1 = make('a', null, srcEl, '原始 CSV');
      a1.href = ds.source;
    }

    function stopRace() {
      if (raceTimer) cancelAnimationFrame(raceTimer);
      raceTimer = 0;
      raceBtn.textContent = '比一比';
    }

    raceBtn.addEventListener('click', function () {
      var ds = dataset();
      var runs = runsFor(ds).filter(function (r) {
        return state.mode !== 'blocked' || r.alg !== 'ijk';
      });
      var rows = raceEl.querySelectorAll('.zq-lab-row');
      var longest = Math.max.apply(null, runs.map(med));
      var span = 5000; // 最慢的那条跑 5 秒，其余按中位数等比
      var start = 0;
      stopRace();
      raceBtn.textContent = '重新比';
      Array.prototype.forEach.call(rows, function (row) {
        row.querySelector('.zq-lab-runner').style.width = '0%';
        row.querySelector('.zq-lab-finish').textContent = '';
        row.classList.remove('is-won');
      });
      var first = true;
      function tick(ts) {
        if (!start) start = ts;
        var el = ts - start;
        var done = 0;
        runs.forEach(function (r, idx) {
          var dur = (med(r) / longest) * span;
          var p = Math.min(1, el / dur);
          rows[idx].querySelector('.zq-lab-runner').style.width = p * 100 + '%';
          if (p >= 1) {
            done++;
            var fin = rows[idx].querySelector('.zq-lab-finish');
            if (!fin.textContent) {
              fin.textContent = '✓ ' + r.median + ' ms';
              if (first) {
                rows[idx].classList.add('is-won');
                first = false;
              }
            }
          }
        });
        if (done < runs.length) raceTimer = requestAnimationFrame(tick);
        else raceTimer = 0;
      }
      raceTimer = requestAnimationFrame(tick);
    });

    /* ----- 启动 ----- */
    buildCode();
    reset();
    paint();
    renderMeasured();

    if ('ResizeObserver' in window) new ResizeObserver(drawTrace).observe(canvas);
    else window.addEventListener('resize', drawTrace);
    // 深浅模式切换后，画布颜色跟着变
    new MutationObserver(drawTrace).observe(document.documentElement, { attributes: true, attributeFilter: ['data-bs-theme'] });

    // 第一次滚到眼前时自动播放（减少动态效果时不自动播）；离开视口就暂停
    if ('IntersectionObserver' in window) {
      var autoplayed = false;
      new IntersectionObserver(
        function (entries) {
          var vis = entries[0].isIntersecting;
          if (vis && !autoplayed && !reduceMotion) {
            autoplayed = true;
            setPlaying(true);
          } else if (!vis && state.playing) {
            setPlaying(false);
          }
        },
        { threshold: 0.35 }
      ).observe($(root, '.zq-lab-stage'));
    }
  }

  function boot() {
    var root = document.querySelector('[data-zq-lab]');
    if (root) initLab(root);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

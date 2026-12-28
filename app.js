/* HRWMS screens. Reads the snapshot S, draws the current page, and sends actions to DB. */
(() => {
  const { iso, today, toDate, addDays, dayCount, range, say, clock, saySpan, pad } = DB.date;
  const $ = s => document.querySelector(s), app = $('#app'), dlg = $('#dlg');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let S = null, week = 0, lastPage = '';

  const I = {
    home: 'M3 11l9-8 9 8M5 9.5V20h14V9.5', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', check: 'M5 12.5l4.5 4.5L19 7.5', swap: 'M4 8h14l-3.5-3.5M20 16H6l3.5 3.5',
    bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', out: 'M14 4H5v16h9M10 12h11M17.5 8.5L21 12l-3.500 3.500',
    next: 'M9 5l7 7-7 7', prev: 'M15 5l-7 7 7 7', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', cam: 'M3 8h4l2-3h6l2 3h4v12H3zM12 17a3.500 3.500 0 100-7 3.500 3.500 0 000 7z', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-5 4-6 8-6s7 1 8 6'
  };
  const icon = (n, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${I[n]}"/></svg>`;

  /* ---------- small helpers ---------- */
  const user = id => S.users.find(u => u.userId === id), name = id => user(id)?.name || 'Former staff', first = id => name(id).split(' ')[0];
  const isSup = () => S.me?.role === 'Supervisor';
  const kind = t => { const h = +t.slice(0, 2); return h >= 5 && h < 14 ? 'morning' : h >= 14 && h < 21 ? 'evening' : 'night'; };
  const kindName = t => ({ morning: 'Morning shift', evening: 'Evening shift', night: 'Night shift' })[kind(t)];
  const span = s => `${clock(s.startTime)} to ${clock(s.endTime)}`;
  const time = ms => clock(new Date(ms).toTimeString().slice(0, 5));
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const byTime = (a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime);
  const att = id => S.attendance.find(a => a.shiftId === id);
  const tag = (t, c = t) => `<span class="tag ${c}">${t}</span>`;
  const staff = () => S.users.filter(u => u.role === 'Staff');
  const dayName = d => d === today() ? 'Today' : d === addDays(today(), 1) ? 'Tomorrow' : say(d);
  const ago = ms => { const m = Math.round((Date.now() - ms) / 6e4); return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : say(iso(new Date(ms))); };
  const empty = (text, action = '') => `<div class="empty"><p>${text}</p>${action}</div>`;
  let toastTimer;
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 4000); };
  const why = e => { if (e instanceof DB.RuleError) return e.message; console.error(e); return 'That didn\u2019t save. Check that this browser allows site storage, then try again.'; };
  const once = (...steps) => { const n = steps.filter(s => !S.flow[s]); if (n.length) { n.forEach(s => S.flow[s] = Date.now()); DB.mark(...n).catch(console.error); } };


  /* ---------- building blocks ---------- */
  const initials = n => n.split(' ').map(w => w[0]).join('').slice(0, 2);
  const av = id => `<span class="av" aria-hidden="true">${esc(initials(name(id)))}</span>`;
  const short = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + pad(m) : ''} ${h < 12 ? 'AM' : 'PM'}`; };
  const hrs = s => { const [a, b] = range(s); return (b - a) / 36e5; };
  const num = n => String(Math.round(n * 10) / 10);
  const dur = ms => { const m = Math.max(0, Math.round(ms / 6e4)); return `${Math.floor(m / 60)} h ${pad(m % 60)} min`; };
  const figures = list => `<ul class="figs">${list.map(([label, value, sub, to]) => `<li>${to ? `<a href="#${to}">` : '<div>'}<span class="fl">${label}</span><strong>${value}</strong><span class="fs">${sub}</span>${to ? '</a>' : '</div>'}</li>`).join('')}</ul>`;
  const td = (label, html, cls = '') => `<span class="td ${cls}" data-l="${label}">${html}</span>`;
  const table = (cols, heads, rows) => `<div class="tb" style="--cols:${cols}"><div class="th" aria-hidden="true">${heads.map(h => `<span>${h}</span>`).join('')}</div><ul>${rows.map(r => `<li>${r}</li>`).join('')}</ul></div>`;
  const filt = { attendance: 'Pending', requests: 'Pending' };
  const filters = (key, list) => `<div class="seg" role="group" aria-label="Filter">${list.map(([v, label, n]) => `<button id="f-${key}-${v}" data-a="filter" data-key="${key}" data-v="${v}" aria-pressed="${filt[key] === v}">${label}<span>${n}</span></button>`).join('')}</div>`;
  const mark = `<svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><path d="M0 0h30v30H0z" fill="#f5b800"/><path d="M7 6h5v6.500h6V6h5v18h-5v-6.500h-6V24H7z" fill="#171d21"/></svg>`;

  /* ---------- log in ---------- */
  /* Steel portal frames repeated towards a vanishing point, with painted aisle lines on the floor. */
  function hall() {
    const X = 400, Y = 470, out = [[-520, 620], [-520, -250], [0, -470], [520, -250], [520, 620]], inn = [[-462, 620], [-462, -214], [0, -408], [462, -214], [462, 620]];
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], pt = (q, k) => `${(X + q[0] * k).toFixed(1)} ${(Y + q[1] * k).toFixed(1)}`;
    let g = '';
    for (let i = 9; i >= 0; i--) {
      const k = .74 ** i, web = [];
      out.slice(1).forEach((b, j) => { for (let t = 0; t < 10; t++) web.push(pt(t % 2 ? mix(inn[j], inn[j + 1], t / 10) : mix(out[j], b, t / 10), k)); });
      g += `<g stroke-opacity="${(.2 + .055 * (9 - i)).toFixed(2)}" stroke-width="${(.6 + 2.2 * k).toFixed(2)}"><path d="M${out.map(q => pt(q, k)).join('L')}M${inn.map(q => pt(q, k)).join('L')}"/><path d="M${web.join('L')}" stroke-width="${(.4 + 1.1 * k).toFixed(2)}"/></g>`;
    }
    const far = .74 ** 9, run = [[-520, 180], [-520, -40], [-520, -250], [-260, -360], [0, -470], [260, -360], [520, -250], [520, -40], [520, 180]];
    const lane = x => `M${pt([x, 620], 1)}L${pt([x + 26, 620], 1)}L${pt([x + 26, 620], far)}L${pt([x, 620], far)}z`;
    return `<svg class="hall" viewBox="0 0 800 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><radialGradient id="glow" cx="50%" cy="47%" r="55%"><stop offset="0" stop-color="#6d7f8a"/><stop offset=".25" stop-color="#3a4750"/><stop offset="1" stop-color="#171d21"/></radialGradient></defs><path d="M0 0h800v1100H0z" fill="url(#glow)"/>
      <path d="${lane(-190)}${lane(164)}" fill="#f5b800" fill-opacity=".85"/><g fill="none" stroke="#cfd8dd" stroke-linejoin="round">${g}<path d="${run.map(q => `M${pt(q, 1)}L${pt(q, far)}`).join('')}" stroke-opacity=".28"/></g></svg>`;
  }
  function loginPage() {
    const push = S.notifications.filter(n => n.kind === 'reminder' && !n.isRead).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (push) once('receive');
    return `<div class="login">
      <div class="poster">${hall()}<div class="plate">${mark}<strong>Human Resource and Workforce Management System</strong><p>Shift planning, attendance and leave for the whole team.</p></div></div>
      <div class="login-form"><div><h1 tabindex="-1">Log in</h1><p class="soft">Use your HRWMS username and password.</p></div>
        ${push ? `<button class="push" data-a="fill" data-u="${esc(user(push.userId)?.username)}">${icon('bell')}<span><b>${esc(first(push.userId))}\u2019s phone</b>${esc(push.message)} Tap to log in.</span></button>` : ''}
        <form id="login" novalidate>
          ${field('username', 'Username', '<input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required>')}
          ${field('password', 'Password', '<input id="password" name="password" type="password" autocomplete="current-password" required>')}
          <p class="alert" role="alert" hidden></p>
          <button class="btn main wide">Log in</button>
        </form>
        <section class="demo"><h2>Demo accounts</h2><p class="soft small">Pick one to fill in the form. Every password is ${DB.DEMO_PASSWORD}.</p>
          <div class="accounts">${DB.PEOPLE.slice(0, 4).map(p => `<button type="button" data-a="fill" data-u="${p[2]}"><span class="av" aria-hidden="true">${initials(p[1])}</span><span><b>${p[1]}</b><small>${p[3]}</small></span></button>`).join('')}</div>
          <div><button class="link" data-a="ask-reset">Reset demo data</button></div></section>
      </div></div>`;
  }

  /* ---------- staff ---------- */
  function strip(days) {
    return `<ol class="strip">${days.map(d => {
      const s = mine().find(x => x.date === d), off = DB.leaveOn(S.requests, S.me.userId, d), a = s && att(s.shiftId);
      const body = s && !onLeave(s) ? `<span class="chip ${kind(s.startTime)}"><b>${kindName(s.startTime).split(' ')[0]}</b><span>${short(s.startTime)} to ${short(s.endTime)}</span></span>${a?.clockOutTime ? '<small>Finished</small>' : a ? '<small>On shift</small>' : DB.inPendingSwap(S.requests, s.shiftId) ? '<small>Swap pending</small>' : ''}` : `<span class="off">${off ? 'On leave' : 'Off'}</span>`;
      return `<li class="${d === today() ? 'now' : ''}"><span class="dn">${toDate(d).toLocaleDateString('en-GB', { weekday: 'short' })}<b>${toDate(d).getDate()}</b></span><span class="dv">${body}</span></li>`;
    }).join('')}</ol>`;
  }
  const workedIn = days => S.attendance.filter(a => a.staffId === S.me.userId && days.includes(iso(new Date(a.clockInTime)))).reduce((n, a) => n + ((a.clockOutTime || Date.now()) - a.clockInTime) / 36e5, 0);
  function staffToday() {
    const s = currentShift(), a = s && att(s.shiftId), keep = week; week = 0; const days = weekDays(); week = keep;
    let card;
    if (!s) {
      const off = DB.leaveOn(S.requests, S.me.userId, today());
      card = `<div class="shift none"><div><p class="big">${off ? 'On leave today' : 'No shift today'}</p><p>${off ? 'Your leave was approved.' : 'When your supervisor publishes a shift for today, you can clock in here.'}</p></div><a class="btn" href="#schedule">View schedule</a></div>`;
    } else {
      const [from, to] = range(s), pct = Math.max(0, Math.min(100, (Date.now() - from) / (to - from) * 100));
      const steps = [['Shift published', true, 'Reminder sent'], ['Clock in', !!a, a ? time(a.clockInTime) : 'Selfie needed'], ['Attendance verified', a?.status === 'Verified', a?.status === 'Verified' ? `By ${esc(first(a.verifiedBy))}` : a ? 'Waiting for supervisor' : 'After clock-in'], ['Clock out', !!a?.clockOutTime, a?.clockOutTime ? time(a.clockOutTime) : 'Selfie needed']];
      card = `<div class="shift ${kind(s.startTime)}"><div class="sl"><p class="st"><b>${kindName(s.startTime)}</b><span>${dayName(s.date)}</span></p><p class="big">${clock(s.startTime)} to ${clock(s.endTime)}</p>
          <div aria-hidden="true"><div class="bar"><i style="width:${pct}%"></i></div><div class="ends"><span>${clock(s.startTime)}</span><span>${pct > 0 && pct < 100 ? `Now ${time(Date.now())}` : ''}</span><span>${clock(s.endTime)}</span></div></div>
          <div class="act">${!a ? `<button class="btn main" data-a="selfie" data-mode="in" data-id="${s.shiftId}">${icon('cam')}Clock in with selfie</button>` : !a.clockOutTime ? `<button class="btn main" data-a="selfie" data-mode="out" data-id="${a.attendanceId}">${icon('cam')}Clock out with selfie</button>` : ''}<span>${!a ? 'Not clocked in yet' : `${a.clockOutTime ? 'Shift finished' : 'On shift'}, ${dur((a.clockOutTime || Date.now()) - a.clockInTime)} worked`}</span></div></div>
        <ol class="steps">${steps.map(([t, ok, sub]) => `<li class="${ok ? 'ok' : ''}"><i>${ok ? icon('check', 14) : ''}</i><span><b>${t}</b><small>${ok ? '<span class="sr">Done. </span>' : ''}${sub}</small></span></li>`).join('')}</ol></div>`;
    }
    const plan = mine().filter(x => days.includes(x.date) && !onLeave(x)).reduce((n, x) => n + hrs(x), 0), mineReq = S.requests.filter(r => r.staffId === S.me.userId).sort((x, y) => y.createdAt - x.createdAt);
    const hist = S.attendance.filter(x => x.staffId === S.me.userId && x.clockOutTime).sort((x, y) => y.clockInTime - x.clockInTime).slice(0, 4);
    return head(hello(), longDate(), '<a class="btn" href="#new-request">Request leave or a swap</a>') + card
      + figures([['Hours this week', num(workedIn(days)), `of ${num(plan)} scheduled`, 'schedule'], ['Leave days left', S.me.leaveBalance, 'View balance and requests', 'requests'], ['Requests waiting', mineReq.filter(r => r.status === 'Pending').length, 'For supervisor review', 'requests']])
      + `<section><h2>This week</h2>${strip(days)}</section><div class="split"><section><h2>Recent attendance</h2>${hist.length ? table('1.3fr 1fr 1fr 1.1fr 80px', ['Date', 'Clock in', 'Clock out', 'Worked', 'Status'], hist.map(x => `<div class="tr">${td('Date', `<b>${say(iso(new Date(x.clockInTime)))}</b>`, 'lead')}${td('Clock in', time(x.clockInTime))}${td('Clock out', time(x.clockOutTime))}${td('Worked', dur(x.clockOutTime - x.clockInTime))}${td('Status', tag(x.status), 'end')}</div>`)) : empty('Your finished shifts appear here.')}</section>
      <section><h2>Latest requests</h2>${mineReq.length ? `<ul class="list">${mineReq.slice(0, 3).map(r => `<li><a class="row" href="#requests"><span class="grow"><b>${r.type}</b><span class="sub">${reqText(r)}</span></span>${tag(r.status)}</a></li>`).join('')}</ul>` : empty('You haven\u2019t made any requests yet.', '<a class="btn" href="#new-request">New request</a>')}</section></div>`;
  }
  function staffSchedule() {
    once('view-schedule');
    const d = weekDays(), list = mine().filter(s => d.includes(s.date) && !onLeave(s));
    return head('My schedule', `${plural(list.length, 'shift')}, ${num(list.reduce((n, s) => n + hrs(s), 0))} hours scheduled.`, weekBar()) + strip(d);
  }
  function balance() {
    const held = DB.pendingDays(S.requests, S.me.userId), ahead = S.requests.filter(r => r.staffId === S.me.userId && r.type === 'Leave' && r.status === 'Approved' && r.endDate >= today()).reduce((n, r) => n + dayCount(r.startDate, r.endDate), 0);
    return figures([['Leave days left', S.me.leaveBalance, 'Current balance'], ['Waiting for approval', held, held === 1 ? 'day requested' : 'days requested'], ['Approved leave ahead', ahead, ahead === 1 ? 'day booked' : 'days booked']]);
  }
  function staffRequests() {
    const list = S.requests.filter(r => r.staffId === S.me.userId).sort((a, b) => b.createdAt - a.createdAt);
    once('view-balance');
    if (list.some(r => r.status !== 'Pending')) once('view-status');
    return head('My requests', 'Your leave balance and the status of each request.', `<a class="btn main" href="#new-request">${icon('plus')}New request</a>`) + balance() +
      `<section><h2>Request status</h2>${list.length ? table('110px 2.6fr 110px 1.2fr 90px', ['Type', 'Details', 'Sent', 'Reviewed by', 'Status'], list.map(r => `<div class="tr">${td('Type', `<b>${r.type}</b>`, 'lead')}${td('Details', reqText(r))}${td('Sent', ago(r.createdAt))}${td('Reviewed by', r.reviewedBy ? esc(name(r.reviewedBy)) : 'Not yet')}${td('Status', tag(r.status), 'end')}</div>`))
        : empty('You haven\u2019t made any requests yet.')}</section>`;
  }

  /* ---------- supervisor ---------- */
  /* One row per person across 24 hours. Tinted bar: planned shift. Solid line under it: time actually worked. */
  function timeline() {
    const T = today(), d0 = toDate(T).getTime(), d1 = toDate(addDays(T, 1)).getTime(), pc = ms => Math.max(0, Math.min(100, (ms - d0) / (d1 - d0) * 100)), now = Date.now();
    const rows = staff().map(u => ({ u, l: S.shifts.filter(s => s.staffId === u.userId && s.status === 'Published' && !onLeave(s) && range(s)[1] > d0 && range(s)[0] < d1).sort(byTime) }))
      .sort((a, b) => (a.l[0] ? range(a.l[0])[0] : Infinity) - (b.l[0] ? range(b.l[0])[0] : Infinity) || 0);
    return `<div class="tl"><div class="tl-axis" aria-hidden="true"><span></span><div>${[0, 3, 6, 9, 12, 15, 18, 21].map(h => `<i style="left:${h / .24}%">${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}</i>`).join('')}</div><span></span></div>${rows.map(({ u, l }) => {
      const s = l.find(x => x.date === T) || l[0], a = s && att(s.shiftId);
      const st = !s ? DB.leaveOn(S.requests, u.userId, T) ? tag('On leave') : tag('Off') : !a ? range(s)[0] > now ? tag('Upcoming') : tag('Not clocked in', 'Pending') : a.clockOutTime ? tag('Finished', 'done') : tag('On shift', 'done');
      return `<div class="tl-row"><span class="tl-name">${av(u.userId)}<b>${esc(u.name)}</b></span><div class="tl-track">${l.map(x => { const [f, t] = range(x), k = att(x.shiftId); return `<span class="tl-bar ${kind(x.startTime)}" style="left:${pc(f)}%;width:${pc(t) - pc(f)}%" title="${span(x)}">${pc(t) - pc(f) > 25 ? `<span>${short(x.startTime)}\u2013${short(x.endTime)}</span>` : ''}</span>${k ? `<i class="tl-work" style="left:${pc(k.clockInTime)}%;width:${pc(k.clockOutTime || now) - pc(k.clockInTime)}%"></i>` : ''}`; }).join('')}<i class="tl-now" style="left:${pc(now)}%"></i></div>${st}</div>`;
    }).join('')}</div>`;
  }
  function supToday() {
    const T = today(), drafts = S.shifts.filter(s => s.status === 'Draft' && s.date >= T), pa = pendingAtt(), pr = pendingReq(), on = S.shifts.filter(s => s.date === T && s.status === 'Published' && !onLeave(s));
    const live = S.attendance.filter(a => !a.clockOutTime).length, keep = week; week = 0; const days = weekDays(); week = keep;
    const per = days.map(d => S.shifts.filter(s => s.date === d && s.status === 'Published' && !onLeave(s)).sort(byTime)), top = Math.max(4, ...per.map(l => l.length));
    const queue = [...drafts.slice(0, 1).map(() => `<li><a class="row" href="#schedule"><span class="av key">${icon('cal', 18)}</span><span class="grow"><b>Publish ${plural(drafts.length, 'draft shift')}</b><span class="sub">Staff can\u2019t see drafts yet</span></span><span class="chev">${icon('next', 18)}</span></a></li>`),
      ...pa.map(a => `<li><button class="row" data-a="att" data-id="${a.attendanceId}">${av(a.staffId)}<span class="grow"><b>Verify ${esc(name(a.staffId))}</b><span class="sub">Clocked in ${time(a.clockInTime)}</span></span><span class="chev">${icon('next', 18)}</span></button></li>`),
      ...pr.map(r => `<li><button class="row" data-a="req" data-id="${r.requestId}">${av(r.staffId)}<span class="grow"><b>Review ${r.type.toLowerCase()} for ${esc(name(r.staffId))}</b><span class="sub">${reqText(r)}</span></span><span class="chev">${icon('next', 18)}</span></button></li>`)];
    return head(hello(), longDate(), `<button class="btn main" data-a="shift" data-date="${T}">${icon('plus')}Assign shift</button>`)
      + figures([['On shift now', live, `of ${on.length} scheduled today`, 'attendance'], ['Attendance to verify', pa.length, pa.length ? 'Check selfies and times' : 'All verified', 'attendance'], ['Requests to review', pr.length, pr.length ? 'Leave and shift swaps' : 'All reviewed', 'requests'], ['Draft shifts', drafts.length, drafts.length ? 'Not visible to staff yet' : 'Everything is published', 'schedule']])
      + `<section><div class="sh"><h2>Shifts today</h2><p class="key-line soft small"><i class="k plan"></i>Planned<i class="k work"></i>Worked</p></div>${timeline()}</section>
      <div class="split"><section><h2>Needs your attention</h2>${queue.length ? `<ul class="list">${queue.join('')}</ul>` : empty('Nothing is waiting for you.')}</section>
      <section><h2>Published shifts this week</h2><div class="wk">${days.map((d, i) => `<div class="${d === T ? 'now' : ''}"><b>${per[i].length}</b><span class="stack" style="height:${per[i].length / top * 100}px">${per[i].map(s => `<i class="${kind(s.startTime)}"></i>`).join('')}</span><span>${toDate(d).toLocaleDateString('en-GB', { weekday: 'short' })}</span></div>`).join('')}</div><p class="key-line soft small"><i class="k morning"></i>Morning<i class="k evening"></i>Evening<i class="k night"></i>Night</p></section></div>`;
  }
  function supSchedule() {
    const days = weekDays(), T = today(), all = S.shifts.filter(s => days.includes(s.date)).sort(byTime), drafts = all.filter(s => s.status === 'Draft');
    const label = s => `${esc(name(s.staffId))}, ${saySpan(s)}, ${s.status}`;
    const grid = `<div class="team"><table><thead><tr><th>Staff</th>${days.map(d => `<th class="${d === T ? 'now' : ''}"><span>${toDate(d).toLocaleDateString('en-GB', { weekday: 'short' })}</span>${toDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</th>`).join('')}</tr></thead><tbody>${staff().map(u => `<tr><th scope="row"><span class="tl-name">${av(u.userId)}<span><b>${esc(u.name)}</b><small>${num(all.filter(s => s.staffId === u.userId && !onLeave(s)).reduce((n, s) => n + hrs(s), 0))} h</small></span></span></th>${days.map(d => {
      const l = all.filter(s => s.staffId === u.userId && s.date === d), off = DB.leaveOn(S.requests, u.userId, d);
      return `<td class="${d === T ? 'now' : ''}">${l.map(s => `<button class="cell ${kind(s.startTime)} ${s.status}" data-a="shift" data-id="${s.shiftId}" aria-label="${label(s)}"><b>${s.status === 'Draft' ? 'Draft' : onLeave(s) ? 'On leave' : kindName(s.startTime).split(' ')[0]}</b>${short(s.startTime)}\u2013${short(s.endTime)}</button>`).join('') || (off ? '<span class="off">On leave</span>' : d >= T ? `<button class="cell add" data-a="shift" data-date="${d}" data-staff="${u.userId}" aria-label="Assign ${esc(u.name)} on ${say(d)}">${icon('plus', 16)}</button>` : '')}</td>`;
    }).join('')}</tr>`).join('')}</tbody><tfoot><tr><th scope="row">Shifts</th>${days.map(d => `<td class="${d === T ? 'now' : ''}">${all.filter(s => s.date === d).length}</td>`).join('')}</tr></tfoot></table></div>`;
    const list = `<div class="days">${days.map(d => { const l = all.filter(s => s.date === d); return `<section class="day"><div class="sh"><h2>${d === T ? 'Today, ' : ''}${say(d)}</h2>${d >= T ? `<button class="link" data-a="shift" data-date="${d}" aria-label="Assign shift on ${say(d)}">Assign shift</button>` : ''}</div>${l.length ? `<ul class="list">${l.map(s => `<li><button class="row" data-a="shift" data-id="${s.shiftId}"><span class="stripe ${kind(s.startTime)}"></span><span class="grow"><b>${esc(name(s.staffId))}</b><span class="sub">${span(s)}</span></span>${s.status === 'Draft' ? tag('Draft') : onLeave(s) ? tag('On leave') : ''}<span class="chev">${icon('next', 18)}</span></button></li>`).join('')}</ul>` : '<p class="soft">No shifts</p>'}</section>`; }).join('')}</div>`;
    return head('Schedule', drafts.length ? `${plural(drafts.length, 'draft shift')} this week. Publish to send reminders to staff.` : 'Everything this week is published.',
      `<div class="acts"><button class="btn" data-a="shift">${icon('plus')}Assign shift</button>${drafts.length ? `<button class="btn main" data-a="publish">Publish ${plural(drafts.length, 'shift')}</button>` : ''}</div>`) + weekBar() + `<div class="has-team">${grid}${list}</div>`;
  }
  function attendancePage() {
    const all = [...S.attendance].sort((a, b) => b.clockInTime - a.clockInTime), f = filt.attendance, l = f === 'All' ? all : all.filter(a => a.status === f), n = v => all.filter(a => a.status === v).length;
    const row = a => { const s = S.shifts.find(x => x.shiftId === a.shiftId); return `<button class="tr" data-a="att" data-id="${a.attendanceId}">${td('Staff', `<img class="face" src="${esc(a.clockInSelfie)}" alt=""><b>${esc(name(a.staffId))}</b>`, 'lead')}${td('Shift', s ? `${say(s.date)}, ${kindName(s.startTime).split(' ')[0].toLowerCase()}` : 'Removed')}${td('Clock in', time(a.clockInTime))}${td('Clock out', a.clockOutTime ? time(a.clockOutTime) : 'On shift')}${td('Worked', dur((a.clockOutTime || Date.now()) - a.clockInTime))}${td('Status', tag(a.status), 'end')}</button>`; };
    return head('Attendance', 'Compare the selfie and time with the shift, then verify.') + filters('attendance', [['Pending', 'To verify', n('Pending')], ['Verified', 'Verified', n('Verified')], ['All', 'All', all.length]])
      + (l.length ? table('1.7fr 1.4fr 1fr 1fr 1.1fr 90px', ['Staff', 'Shift', 'Clock in', 'Clock out', 'Worked', 'Status'], l.map(row)) : empty(f === 'Pending' ? 'All attendance is verified.' : 'No attendance records yet.'));
  }
  function supRequests() {
    const all = [...S.requests].sort((a, b) => b.createdAt - a.createdAt), f = filt.requests, l = f === 'All' ? all : all.filter(r => r.status === f), n = v => all.filter(r => r.status === v).length;
    const row = r => `<button class="tr" data-a="req" data-id="${r.requestId}">${td('Staff', `${av(r.staffId)}<b>${esc(name(r.staffId))}</b>`, 'lead')}${td('Type', r.type)}${td('Details', reqText(r))}${td('Sent', ago(r.createdAt))}${td('Status', tag(r.status), 'end')}</button>`;
    return head('Requests', 'Open a request to see the details and decide.') + filters('requests', [['Pending', 'To review', n('Pending')], ['Approved', 'Approved', n('Approved')], ['Rejected', 'Rejected', n('Rejected')], ['All', 'All', all.length]])
      + (l.length ? table('1.6fr 100px 2.6fr 110px 90px', ['Staff', 'Type', 'Details', 'Sent', 'Status'], l.map(row)) : empty(f === 'Pending' ? 'No requests are waiting.' : 'No requests here yet.'));
  }

  /* ---------- shared pages ---------- */
  function alertsPage() {
    const l = myAlerts(), unread = l.filter(n => !n.isRead).length, to = { reminder: 'schedule', shift: 'schedule', request: 'requests', attendance: isSup() ? 'attendance' : 'today' }, ic = { reminder: 'bell', shift: 'cal', request: 'swap', attendance: 'user' };
    if (l.some(n => n.kind === 'reminder')) once('receive');
    return head('Alerts', unread ? `${unread} unread` : 'You\u2019re up to date.', unread ? '<button class="btn" data-a="read-all">Mark all as read</button>' : '') + (l.length ? `<ul class="list">${l.map(n => `<li><button class="row ${n.isRead ? '' : 'unread'}" data-a="alert" data-id="${n.notificationId}" data-to="${to[n.kind]}"><span class="av key">${icon(ic[n.kind], 18)}</span><span class="grow">${n.isRead ? '' : '<span class="sr">Unread: </span>'}<span class="msg">${esc(n.message)}</span><span class="sub">${ago(n.createdAt)}</span></span><span class="chev">${icon('next', 18)}</span></button></li>`).join('')}</ul>` : empty('No alerts yet. Shift reminders and request updates appear here.'));
  }
  /* Drawn in the same three lanes as the activity diagram. */
  function guidePage() {
    const n = FLOW.filter(f => S.flow[f[0]]).length, L = ['Staff', 'System', 'Supervisor'];
    return head('Flow guide', `Every step in the activity diagram. ${n} of ${FLOW.length} tried so far.`, '<button class="btn" data-a="ask-reset">Reset demo data</button>') +
      `<div class="meter" aria-hidden="true"><i style="width:${n / FLOW.length * 100}%"></i></div><div class="lanes"><div class="lh" aria-hidden="true">${L.map(x => `<b>${x}</b>`).join('')}</div><ol>${FLOW.map(([id, who, text, sub]) => `<li class="l${L.indexOf(who)} ${S.flow[id] ? 'ok' : ''}"><div><i>${S.flow[id] ? icon('check', 14) : ''}</i><span><small class="who">${who}</small><b>${S.flow[id] ? '<span class="sr">Done: </span>' : ''}${text}</b>${sub ? `<small>${sub}</small>` : ''}</span></div></li>`).join('')}</ol></div>`;
  }

  /* ---------- shell ---------- */
  const PAGES = {
    today: ['Today', 'home'], schedule: ['Schedule', 'cal'], attendance: ['Attendance', 'user'], requests: ['Requests', 'swap'], alerts: ['Alerts', 'bell'], guide: ['Flow guide', 'list'], 'new-request': ['New request']
  };
  const tabs = () => isSup() ? ['today', 'schedule', 'attendance', 'requests', 'alerts'] : ['today', 'schedule', 'requests', 'alerts'];
  function page() {
    const h = location.hash.slice(1);
    return [...tabs(), 'guide', ...(isSup() ? [] : ['new-request'])].includes(h) ? h : 'today';
  }
  const pendingAtt = () => S.attendance.filter(a => a.status === 'Pending');
  const pendingReq = () => S.requests.filter(r => r.status === 'Pending');
  const myAlerts = () => S.notifications.filter(n => n.userId === S.me.userId).sort((a, b) => b.createdAt - a.createdAt);
  function shell(p) {
    const n = { alerts: myAlerts().filter(x => !x.isRead).length, ...(isSup() ? { attendance: pendingAtt().length, requests: pendingReq().length } : {}) };
    const here = p === 'new-request' ? 'requests' : p;
    const item = t => `<a href="#${t}" ${here === t ? 'aria-current="page"' : ''}>${icon(PAGES[t][1])}<span>${PAGES[t][0]}</span>${n[t] ? `<span class="badge">${n[t]}<span class="sr"> new</span></span>` : ''}</a>`;
    return `<div class="shell">
      <header class="top"><a class="icon home" href="#today" aria-label="HRWMS, go to Today">${mark}</a><p class="who"><b>${esc(S.me.name)}</b><span>${S.me.role}</span></p>
        <a class="tool" href="#guide" ${p === 'guide' ? 'aria-current="page"' : ''}>${icon('list', 20)}Guide</a><button class="tool" data-a="logout">${icon('out', 20)}Log out</button></header>
      <nav class="nav" aria-label="Main"><a class="brand" href="#today" aria-label="HRWMS, go to Today">${mark}HRWMS</a>${tabs().map(item).join('')}
        <div class="foot"><p>${av(S.me.userId)}<span><b>${esc(S.me.name)}</b><span>${S.me.role}</span></span></p><a href="#guide" ${p === 'guide' ? 'aria-current="page"' : ''}>${icon('list')}Flow guide</a><button data-a="logout">${icon('out')}Log out</button></div></nav>
      <main id="main">${crumbs(p)}${({ today: isSup() ? supToday : staffToday, schedule: isSup() ? supSchedule : staffSchedule, attendance: attendancePage, requests: isSup() ? supRequests : staffRequests, alerts: alertsPage, guide: guidePage, 'new-request': newRequest })[p]()}${pager(p)}</main></div>`;
  }
  /* Where you are, with a link back to every level above. */
  function crumbs(p) {
    if (p === 'today') return '';
    const up = p === 'new-request' ? ['today', 'requests'] : ['today'];
    return `<nav class="crumbs" aria-label="You are here"><ol>${up.map((t, i) => `<li><a href="#${t}">${i ? '' : icon('prev', 18)}${PAGES[t][0]}</a></li>`).join('')}<li aria-current="page">${PAGES[p][0]}</li></ol></nav>`;
  }
  /* Back and forward through the pages, in the same order as the menu. */
  function pager(p) {
    const all = [...tabs().flatMap(t => t === 'requests' && !isSup() ? [t, 'new-request'] : [t]), 'guide'], i = all.indexOf(p), b = all[i - 1], n = all[i + 1];
    return `<nav class="pager" aria-label="Previous and next page">${b ? `<a href="#${b}">${icon('prev', 18)}<span><small>Previous page</small>${PAGES[b][0]}</span></a>` : ''}${n ? `<a class="fwd" href="#${n}"><span><small>Next page</small>${PAGES[n][0]}</span>${icon('next', 18)}</a>` : ''}</nav>`;
  }
  const head = (title, sub = '', act = '') => `<div class="head"><div><h1 tabindex="-1">${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${act}</div>`;
  const hello = () => { const h = new Date().getHours(); return `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}, ${esc(first(S.me.userId))}`; };
  const longDate = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  /* ---------- staff ---------- */
  const mine = () => S.shifts.filter(s => s.staffId === S.me.userId && s.status === 'Published').sort(byTime);
  const onLeave = s => DB.leaveOn(S.requests, s.staffId, s.date) && !att(s.shiftId);
  function currentShift() {
    const all = mine(), open = all.find(s => { const a = att(s.shiftId); return a && !a.clockOutTime; });
    return open || all.find(s => s.date === today() && !onLeave(s));
  }

  const weekStart = () => { const t = toDate(today()); return addDays(today(), -((t.getDay() + 6) % 7) + week * 7); };
  function weekBar() {
    const a = weekStart(), b = addDays(a, 6), f = d => toDate(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `<div class="week"><button class="icon" id="wk-prev" data-a="week" data-n="-1" aria-label="Previous week">${icon('prev')}</button><b>${f(a)} to ${f(b)}</b><button class="icon" id="wk-next" data-a="week" data-n="1" aria-label="Next week">${icon('next')}</button>${week ? '<button class="link" data-a="week" data-n="0">This week</button>' : ''}</div>`;
  }
  const weekDays = () => [...Array(7)].map((_, i) => addDays(weekStart(), i));

  const reqText = r => r.type === 'Leave' ? `${say(r.startDate)} to ${say(r.endDate)}, ${plural(dayCount(r.startDate, r.endDate), 'day')}` : `${r.staffId === S.me.userId ? 'Your' : first(r.staffId) + '\u2019s'} ${esc(r.myShift)} for ${esc(first(r.colleagueId))}\u2019s ${esc(r.colleagueShift)}`;

  const swapFrom = () => mine().filter(s => s.date > today() && !DB.inPendingSwap(S.requests, s.shiftId) && !onLeave(s));
  const swapTo = id => { const m = S.shifts.find(s => s.shiftId === id); return m ? S.shifts.filter(s => !DB.swapProblem(m, s, S)).sort(byTime) : []; };
  const swapOptions = id => { const l = swapTo(id); return !id ? '<option value="">Choose your shift first</option>' : l.length ? '<option value="">Choose a shift</option>' + l.map(s => `<option value="${s.shiftId}">${esc(name(s.staffId))}: ${saySpan(s)}</option>`).join('') : '<option value="">No shift can be swapped with this one</option>'; };
  function newRequest() {
    once('view-balance');
    const own = swapFrom(), t = today();
    const next = mine().filter(x => x.date >= t && !onLeave(x)).slice(0, 4);
    return head('New request', 'Ask for leave, or trade a shift with a colleague.') + balance() + `<div class="split"><div class="panel"><fieldset><legend>Request type</legend><div class="choice">
        <label><input type="radio" name="type" value="leave" checked>Leave<small>Take days off</small></label><label><input type="radio" name="type" value="swap">Shift swap<small>Trade with a colleague</small></label></div></fieldset><br>
      <form id="leave" novalidate><div class="two">${field('startDate', 'First day', `<input type="date" id="startDate" name="startDate" min="${t}" required>`)}${field('endDate', 'Last day', `<input type="date" id="endDate" name="endDate" min="${t}" required>`)}</div>
        <p class="note" id="leave-sum">Choose your dates to see how many days you\u2019ll use.</p>
        ${field('reason', 'Reason', '<textarea id="reason" name="reason" rows="3" maxlength="200" required></textarea>', 'Your supervisor will see this.')}
        <p class="alert" role="alert" hidden></p><button class="btn main">Send leave request</button></form>
      <form id="swap" novalidate hidden>${own.length ? `${field('myShiftId', 'Your shift', `<select id="myShiftId" name="myShiftId" required><option value="">Choose a shift</option>${own.map(s => `<option value="${s.shiftId}">${saySpan(s)}</option>`).join('')}</select>`)}
        ${field('colleagueShiftId', 'Colleague\u2019s shift', `<select id="colleagueShiftId" name="colleagueShiftId" required>${swapOptions('')}</select>`, 'Only shifts that fit both schedules are listed.')}
        <p class="alert" role="alert" hidden></p><button class="btn main">Send swap request</button>` : '<p class="note">You have no upcoming shifts to swap. Shifts from tomorrow onwards appear here once they\u2019re published.</p>'}</form></div>
      <div class="aside"><section><h2>What happens next</h2><ol class="panel next">${[['You send the request', 'It is saved as Pending.'], ['Your supervisor reviews it', 'They see your leave balance too.'], ['You get an alert', 'The status changes to Approved or Rejected.']].map(([a, b], i) => `<li><i>${i + 1}</i><span><b>${a}</b><small>${b}</small></span></li>`).join('')}</ol></section>
      <section><div class="sh"><h2>Your next shifts</h2><a class="link" href="#schedule">View schedule</a></div>${next.length ? `<ul class="list">${next.map(x => `<li class="row"><span class="stripe ${kind(x.startTime)}"></span><span class="grow"><b>${say(x.date)}</b><span class="sub">${span(x)}</span></span></li>`).join('')}</ul>` : empty('No upcoming shifts.')}</section></div></div>`;
  }

  /* ---------- supervisor ---------- */
  const locked = s => !!att(s.shiftId);
  function shiftDialog(s, date, staffId) {
    if (s && (locked(s) || s.date < today())) {
      const a = att(s.shiftId);
      return openDlg('Shift details', `<dl class="kv"><div><dt>Staff</dt><dd>${esc(name(s.staffId))}</dd></div><div><dt>Shift</dt><dd>${saySpan(s)}</dd></div><div><dt>Attendance</dt><dd>${a ? a.status : 'Not recorded'}</dd></div></dl><p class="note">${a ? 'Attendance is recorded, so this shift can\u2019t be changed.' : 'This shift is in the past, so it can\u2019t be changed.'}</p>`);
    }
    const PRE = { m: ['07:00', '15:00'], e: ['15:00', '23:00'], n: ['23:00', '07:00'] };
    const v = s || { staffId: staffId || '', date: date || (weekStart() > today() ? weekStart() : today()), startTime: '07:00', endTime: '15:00' };
    const pre = Object.keys(PRE).find(k => PRE[k][0] === v.startTime && PRE[k][1] === v.endTime) || 'c';
    openDlg(s ? 'Edit shift' : 'Assign shift', `<form id="shift" data-id="${s?.shiftId || ''}" novalidate>
      ${field('staffId', 'Staff', `<select id="staffId" name="staffId" required><option value="">Choose a person</option>${staff().map(u => `<option value="${u.userId}" ${u.userId === v.staffId ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>`)}
      ${field('date', 'Date', `<input type="date" id="date" name="date" min="${today()}" value="${v.date}" required>`)}
      <fieldset><legend>Shift</legend><div class="choice">${[['m', 'Morning', '7 AM to 3 PM'], ['e', 'Evening', '3 PM to 11 PM'], ['n', 'Night', '11 PM to 7 AM'], ['c', 'Custom', 'Set times']].map(([k, t, d]) => `<label><input type="radio" name="preset" value="${k}" data-t="${PRE[k] || ''}" ${k === pre ? 'checked' : ''}>${t}<small>${d}</small></label>`).join('')}</div></fieldset>
      <div class="two" id="custom" ${pre === 'c' ? '' : 'hidden'}>${field('startTime', 'Starts', `<input type="time" id="startTime" name="startTime" value="${v.startTime}" required>`)}${field('endTime', 'Ends', `<input type="time" id="endTime" name="endTime" value="${v.endTime}" required>`)}</div>
      ${s?.status === 'Published' ? '<p class="note">This shift is published. Staff will be told about the change.</p>' : ''}<p class="alert" role="alert" hidden></p></form>`,
      `<button class="btn main" form="shift">${s ? 'Save changes' : 'Save as draft'}</button>${s ? `<button class="btn" type="button" data-a="ask-remove" data-id="${s.shiftId}">Remove shift</button>` : ''}`);
  }

  function attDialog(a) {
    const s = S.shifts.find(x => x.shiftId === a.shiftId), pic = (src, t, ms) => `<figure><img src="${esc(src)}" alt="${t} selfie of ${esc(name(a.staffId))}"><figcaption><b>${t}</b><br>${time(ms)}</figcaption></figure>`;
    openDlg(esc(name(a.staffId)), `<div class="pics">${pic(a.clockInSelfie, 'Clock-in', a.clockInTime)}${a.clockOutTime ? pic(a.clockOutSelfie, 'Clock-out', a.clockOutTime) : ''}</div>
      <dl class="kv"><div><dt>Shift</dt><dd>${s ? saySpan(s) : 'Removed'}</dd></div><div><dt>Phone</dt><dd>${esc(user(a.staffId)?.phoneNumber)}</dd></div><div><dt>Status</dt><dd>${tag(a.status)}</dd></div>${a.verifiedBy ? `<div><dt>Verified by</dt><dd>${esc(name(a.verifiedBy))}</dd></div>` : ''}</dl><p class="alert" role="alert" hidden></p>`,
      a.status === 'Pending' ? `<button class="btn main" data-a="verify" data-id="${a.attendanceId}">Verify attendance</button>` : '');
  }

  function reqDialog(r) {
    once('review');
    const u = user(r.staffId), leave = r.type === 'Leave', n = leave ? dayCount(r.startDate, r.endDate) : 0, wait = r.status === 'Pending';
    const hit = leave ? S.shifts.filter(s => s.staffId === r.staffId && s.date >= r.startDate && s.date <= r.endDate) : [];
    openDlg(leave ? 'Leave request' : 'Shift swap request', `<dl class="kv"><div><dt>Staff</dt><dd>${esc(u.name)}</dd></div>
      ${leave ? `<div><dt>Dates</dt><dd>${say(r.startDate)} to ${say(r.endDate)}</dd></div><div><dt>Length</dt><dd>${plural(n, 'day')}</dd></div><div><dt>Reason</dt><dd>${esc(r.reason)}</dd></div>` : `<div><dt>Gives up</dt><dd>${esc(r.myShift)}</dd></div><div><dt>Takes on</dt><dd>${esc(r.colleagueShift)}</dd></div><div><dt>Swaps with</dt><dd>${esc(name(r.colleagueId))}</dd></div>`}
      <div><dt>Leave balance</dt><dd>${plural(u.leaveBalance, 'day')}${leave && wait ? `, ${u.leaveBalance - n} after approval` : ''}</dd></div><div><dt>Status</dt><dd>${tag(r.status)}</dd></div>${r.reviewedBy ? `<div><dt>Reviewed by</dt><dd>${esc(name(r.reviewedBy))}</dd></div>` : ''}</dl>
      ${wait && hit.length ? `<p class="note warn">${esc(first(r.staffId))} has ${plural(hit.length, 'shift')} in this period: ${hit.map(saySpan).join('; ')}. If you approve, assign someone else.</p>` : ''}<p class="alert" role="alert" hidden></p>`,
      wait ? `<button class="btn" data-a="reject" data-id="${r.requestId}">Reject ${leave ? 'leave' : 'swap'}</button><button class="btn main" data-a="approve" data-id="${r.requestId}">Approve ${leave ? 'leave' : 'swap'}</button>` : '', wait ? 'pair' : '');
  }

  const FLOW = [
    ['sup-login', 'Supervisor', 'Log in'], ['validate', 'System', 'Validate username and password'], ['login-error', 'System', 'Show error message', 'Only when login is not valid'],
    ['create', 'Supervisor', 'Create schedule and assign shifts'], ['publish', 'Supervisor', 'Publish schedule'], ['save-remind', 'System', 'Save schedule and send shift reminder notification'],
    ['receive', 'Staff', 'Receive shift reminder notification'], ['staff-login', 'Staff', 'Log in'], ['view-schedule', 'Staff', 'View shift schedule'], ['clock-in', 'Staff', 'Clock in with selfie'], ['record-in', 'System', 'Record clock-in time and selfie'],
    ['verify', 'Supervisor', 'Verify staff attendance'], ['view-balance', 'Staff', 'View leave balance'], ['apply-leave', 'Staff', 'Apply leave request', 'Request type: leave'], ['apply-swap', 'Staff', 'Apply shift swap request', 'Request type: shift swap'],
    ['save-pending', 'System', 'Save request as Pending and notify supervisor'], ['review', 'Supervisor', 'Review request and view staff leave balance'], ['approve', 'Supervisor', 'Approve leave / shift swap', 'When approved'], ['reject', 'Supervisor', 'Reject leave / shift swap', 'When rejected'],
    ['update-status', 'System', 'Update request status and notify staff'], ['view-status', 'Staff', 'View shift swap / leave status'], ['clock-out', 'Staff', 'Clock out with selfie'], ['record-out', 'System', 'Record clock-out time and selfie'], ['logout', 'Staff', 'Log out']
  ];

  /* ---------- dialog ---------- */
  let opener = null;
  function openDlg(title, body, foot = '', footClass = '', small = false) {
    if (!dlg.open) opener = document.activeElement?.id || null;
    dlg.className = small ? 'small' : '';
    dlg.innerHTML = `<div class="dh"><h2 id="dlg-title">${title}</h2><button class="icon" data-a="close" aria-label="Close">${icon('x')}</button></div><div class="db">${body}</div><div class="df ${footClass}">${foot}</div>`;
    if (!dlg.open) dlg.showModal();
    (dlg.querySelector('[data-focus]') || dlg.querySelector('.db select, .db input:not([type=file])') || dlg.querySelector('.df .main') || dlg.querySelector('.dh .icon')).focus();
  }
  /* The browser sends 'close' late. If another panel has opened by then, leave that panel alone. */
  function tidy() { if (dlg.open || !dlg.innerHTML) return; stopCam(); dlg.innerHTML = ''; if (opener) document.getElementById(opener)?.focus(); if (stale) refresh(); }
  const closeDlg = () => { if (dlg.open) { dlg.close(); tidy(); } };
  dlg.addEventListener('close', tidy);
  dlg.addEventListener('click', e => { if (e.target === dlg) { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDlg(); } });
  const confirmDlg = (title, text, action, label, id = '') => openDlg(title, `<p>${text}</p><p class="alert" role="alert" hidden></p>`, `<button class="btn" data-a="close" data-focus>Cancel</button><button class="btn danger" data-a="${action}" data-id="${id}">${label}</button>`, 'pair', true);

  /* ---------- selfie ---------- */
  let stream = null, shot = '', job = null, camRun = 0;
  function stopCam() { camRun++; stream?.getTracks().forEach(t => t.stop()); stream = null; }
  function selfieDialog(mode, id) {
    job = { mode, id }; shot = '';
    openDlg(mode === 'in' ? 'Clock in with selfie' : 'Clock out with selfie', `<div class="cam" id="cam"></div><p class="soft" id="cam-tip" role="status"></p><p class="alert" role="alert" hidden></p><input type="file" id="file" accept="image/*" hidden>`, '<div id="cam-act" style="display:grid;gap:8px"></div>');
    startCam();
  }
  const camUI = (view, tip, buttons) => { if ($('#cam')) { $('#cam').innerHTML = view; $('#cam-tip').textContent = tip; $('#cam-act').innerHTML = buttons; } };
  const UP = '<button class="btn" data-a="pick">Choose a photo</button>';
  async function startCam() {
    stopCam(); const run = camRun; shot = '';
    camUI('<p>Starting camera…</p>', 'If your browser asks, allow the camera.', UP);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 } }, audio: false });
      if (run !== camRun || !dlg.open) return st.getTracks().forEach(t => t.stop());
      stream = st;
      camUI('<video autoplay playsinline muted></video>', 'Keep your face in the middle of the picture.', `<button class="btn main" data-a="snap">${icon('cam')}Take photo</button>${UP}`);
      $('#cam video').srcObject = st;
    } catch {
      if (run !== camRun) return;
      camUI(`<p>The camera isn\u2019t available here.</p>`, 'Take or choose a photo instead. On a phone, this can open your camera.', '<button class="btn main" data-a="pick">Take or choose a photo</button><button class="btn" data-a="sample">Use sample photo</button>');
    }
  }
  function useShot(src) {
    shot = src; stopCam();
    camUI(`<img src="${esc(src)}" alt="Your selfie">`, 'Check that your face is clear.', `<button class="btn main" data-a="clock">${job.mode === 'in' ? 'Clock in' : 'Clock out'}</button><button class="btn" data-a="retake">Retake photo</button>`);
    $('#cam-act .main').focus();
  }
  /* Square crop at 480px keeps each selfie to roughly 40 KB. */
  function crop(src, w, h, flip) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), m = Math.min(w, h); c.width = c.height = 480;
    if (flip) { g.translate(480, 0); g.scale(-1, 1); }
    g.drawImage(src, (w - m) / 2, (h - m) / 2, m, m, 0, 0, 480, 480);
    return c.toDataURL('image/jpeg', .8);
  }
  function readFile(file) {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { if (dlg.open && $('#cam')) { hideAlert(dlg); useShot(crop(img, img.naturalWidth, img.naturalHeight)); } URL.revokeObjectURL(url); };
    img.onerror = () => { URL.revokeObjectURL(url); showAlert(dlg, 'This file couldn\u2019t be opened as a photo. Choose a JPG or PNG.'); };
    img.src = url;
  }

  /* ---------- forms: check on leaving a field, clear as soon as it is edited ---------- */
  const MSG = { username: 'Enter your username.', password: 'Enter your password.', staffId: 'Choose who works this shift.', date: 'Choose a date.', startTime: 'Enter a start time.', endTime: 'Enter an end time.', startDate: 'Choose the first day.', endDate: 'Choose the last day.', reason: 'Add a short reason.', myShiftId: 'Choose the shift you want to give up.', colleagueShiftId: 'Choose the shift you want to take.' };
  function field(id, label, control, hint = '') {
    return `<div class="f"><label for="${id}">${label}</label>${control.replace(` id="${id}"`, ` id="${id}" aria-describedby="${id}-m"`)}<span id="${id}-m"><span class="hint">${hint}</span><span class="err"></span></span></div>`;
  }
  function problem(el) {
    if (!el.value.trim()) return MSG[el.name] || 'Fill this in.';
    if (el.type === 'date' && el.min && el.value < el.min) return 'Choose today or a later date.';
    if (el.name === 'endDate') { const a = el.form.startDate.value; if (a && el.value < a) return 'Choose a day on or after the first day.'; }
    return '';
  }
  function setErr(el, m) {
    const box = document.getElementById(el.id + '-m'); if (!box) return;
    m ? el.setAttribute('aria-invalid', 'true') : el.removeAttribute('aria-invalid');
    box.querySelector('.err').textContent = m; box.querySelector('.hint').hidden = !!m;
  }
  const fields = f => [...f.elements].filter(e => e.required && !e.closest('[hidden]'));
  function validForm(f) { let bad; for (const e of fields(f)) { const m = problem(e); setErr(e, m); if (m) bad ||= e; } bad?.focus(); return !bad; }
  const showAlert = (root, m) => { const a = root.querySelector('.alert'); if (a) { a.textContent = m; a.hidden = false; a.scrollIntoView({ block: 'nearest' }); } else toast(m); };
  const hideAlert = root => { const a = root.querySelector('.alert'); if (a) a.hidden = true; };
  document.addEventListener('focusout', e => {
    const el = e.target, to = e.relatedTarget;
    if (!el.required || !el.form || el.type === 'radio' || to?.closest?.('[data-a]')) return;
    if (el.isConnected && (el.value || el.dataset.touched)) setErr(el, problem(el));
    else if (to?.form === el.form && to.type !== 'submit') setErr(el, problem(el));
    el.dataset.touched = 1;
  });
  document.addEventListener('input', e => {
    const el = e.target; if (!el.form && el.name !== 'type') return;
    if (el.required) setErr(el, ''); if (el.form) hideAlert(el.form);
    if (el.name === 'type') { $('#leave').hidden = el.value !== 'leave'; $('#swap').hidden = el.value !== 'swap'; }
    if (el.name === 'preset') { $('#custom').hidden = el.value !== 'c'; if (el.dataset.t) [el.form.startTime.value, el.form.endTime.value] = el.dataset.t.split(','); }
    if (el.name === 'myShiftId') { const c = el.form.colleagueShiftId; c.innerHTML = swapOptions(el.value); setErr(c, ''); }
    if (el.name === 'startDate' || el.name === 'endDate') {
      const f = el.form, a = f.startDate.value; if (a) { f.endDate.min = a; if (!f.endDate.value) f.endDate.value = a; }
      const b = f.endDate.value, n = a && b && b >= a ? dayCount(a, b) : 0, left = S.me.leaveBalance - DB.pendingDays(S.requests, S.me.userId) - n;
      const p = $('#leave-sum'); p.className = 'note' + (left < 0 ? ' warn' : '');
      p.textContent = !n ? 'Choose your dates to see how many days you\u2019ll use.' : left < 0 ? `This is ${plural(n, 'day')}, ${-left} more than you have available.` : `This uses ${plural(n, 'day')}. You\u2019ll have ${left} left if it\u2019s approved.`;
    }
  });

  /* ---------- actions ---------- */
  let busy = false;
  /* Runs one save at a time, so a double tap can't send twice. */
  async function run(root, btn, work) {
    if (busy) return; busy = true; btn?.setAttribute('aria-busy', 'true');
    try { hideAlert(root); return await work(); }
    catch (e) { showAlert(root, why(e)); }
    finally { busy = false; btn?.removeAttribute('aria-busy'); }
  }
  async function done(message) { stale = false; closeDlg(); await refresh(); toast(message); }
  const go = p => { if (location.hash.slice(1) === p) return refresh(); location.hash = p; };
  const goAfter = async (p, m) => { S = await DB.snapshot(); go(p); toast(m); };

  document.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target, v = Object.fromEntries(new FormData(f)), btn = e.submitter;
    if (!validForm(f)) return;
    run(f, btn, async () => {
      if (f.id === 'login') {
        const u = await DB.login(v.username, v.password);
        if (!u) { showAlert(f, 'That username and password don\u2019t match. Check both and try again.'); f.password.select(); return; }
        week = 0; filt.attendance = filt.requests = 'Pending'; history.replaceState(null, '', '#today'); lastPage = ''; await refresh();
      }
      if (f.id === 'shift') {
        const edit = f.dataset.id; await DB.saveShift({ ...v, shiftId: edit || undefined });
        week = Math.floor((dayCount(weekStart(), v.date) - 1) / 7) + week;
        await done(edit ? 'Changes saved.' : 'Shift saved as a draft. Publish it so staff can see it.'); if (page() !== 'schedule') go('schedule');
      }
      if (f.id === 'leave') { await DB.applyLeave(S.me.userId, { ...v, reason: v.reason.trim() }); await goAfter('requests', 'Leave request sent to your supervisor.'); }
      if (f.id === 'swap') { await DB.applySwap(S.me.userId, v); await goAfter('requests', 'Swap request sent to your supervisor.'); }
    });
  });

  const A = {
    fill: b => { const f = $('#login'); f.username.value = b.dataset.u; f.password.value = DB.DEMO_PASSWORD; fields(f).forEach(e => setErr(e, '')); hideAlert(f); f.querySelector('.btn').focus(); f.scrollIntoView({ block: 'center' }); },
    logout: b => run(app, b, async () => { await DB.logout(S.me.role); history.replaceState(null, '', location.pathname + location.search); await refresh(); }),
    week: b => { week = +b.dataset.n ? week + +b.dataset.n : 0; render(); },
    filter: b => { filt[b.dataset.key] = b.dataset.v; render(); },
    close: closeDlg,
    shift: b => shiftDialog(S.shifts.find(s => s.shiftId === b.dataset.id), b.dataset.date, b.dataset.staff),
    'ask-remove': b => { const s = S.shifts.find(x => x.shiftId === b.dataset.id); confirmDlg(`Remove ${esc(first(s.staffId))}\u2019s shift?`, `${saySpan(s)} will be taken off the schedule.${s.status === 'Published' ? ' ' + esc(first(s.staffId)) + ' will be told.' : ''}`, 'remove', 'Remove shift', s.shiftId); },
    remove: b => run(dlg, b, async () => { await DB.removeShift(b.dataset.id); await done('Shift removed.'); }),
    publish: b => run(app, b, async () => { const d = weekDays(), n = await DB.publishSchedule(d[0], d[6]); await done(`${plural(n, 'shift')} published. Reminders sent to staff.`); }),
    att: b => attDialog(S.attendance.find(a => a.attendanceId === b.dataset.id)),
    verify: b => run(dlg, b, async () => { await DB.verifyAttendance(b.dataset.id, S.me.userId); await done('Attendance verified.'); }),
    req: b => reqDialog(S.requests.find(r => r.requestId === b.dataset.id)),
    approve: b => run(dlg, b, async () => { await DB.approve(b.dataset.id, S.me.userId); await done('Request approved. Staff have been told.'); }),
    reject: b => run(dlg, b, async () => { await DB.reject(b.dataset.id, S.me.userId); await done('Request rejected. Staff have been told.'); }),
    alert: b => run(app, b, async () => { await DB.readNotifications([b.dataset.id]); S = await DB.snapshot(); go(b.dataset.to); }),
    'read-all': b => run(app, b, async () => { await DB.readNotifications(myAlerts().filter(n => !n.isRead).map(n => n.notificationId)); await done('All alerts marked as read.'); }),
    'ask-reset': () => confirmDlg('Reset all demo data?', 'Shifts, attendance, selfies and requests you added on this device will be deleted. The sample data comes back.', 'reset', 'Reset demo data'),
    reset: b => run(dlg, b, async () => { await DB.reset(); week = 0; history.replaceState(null, '', location.pathname + location.search); await done('Demo data reset.'); }),
    selfie: b => selfieDialog(b.dataset.mode, b.dataset.id),
    pick: () => $('#file').click(), retake: startCam, sample: () => useShot(DB.samplePhoto(S.me.name)),
    snap: () => { const v = $('#cam video'); if (!v.videoWidth) return showAlert(dlg, 'The camera is still starting. Try again in a moment.'); hideAlert(dlg); useShot(crop(v, v.videoWidth, v.videoHeight, true)); },
    clock: b => run(dlg, b, async () => {
      const { mode, id } = job; await (mode === 'in' ? DB.clockIn(S.me.userId, id, shot) : DB.clockOut(id, shot));
      await done(mode === 'in' ? 'You\u2019re clocked in. Your supervisor will verify it.' : 'You\u2019re clocked out. See you next shift.');
    })
  };
  document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a]?.(b); });
  document.addEventListener('change', e => { if (e.target.id === 'file' && e.target.files[0]) { readFile(e.target.files[0]); e.target.value = ''; } });

  /* ---------- draw ---------- */
  function render() {
    const p = S.me ? page() : 'login', keep = p === lastPage && document.activeElement?.id, y = scrollY;
    app.innerHTML = S.me ? shell(p) : loginPage();
    document.title = `${S.me ? PAGES[p][0] : 'Log in'} | HRWMS prototype`;
    if (p !== lastPage) { scrollTo(0, 0); if (lastPage) $('h1')?.focus({ preventScroll: true }); } else { scrollTo(0, y); if (keep) document.getElementById(keep)?.focus({ preventScroll: true }); }
    lastPage = p;
  }
  let stale = false;
  async function refresh() { S = await DB.snapshot(); stale = false; render(); }
  addEventListener('hashchange', () => { if (S) { closeDlg(); render(); } });
  /* Another tab saved something: update now, or after the person finishes what is open. */
  const typing = () => dlg.open || busy || page() === 'new-request' || !S?.me;
  DB.onChange(() => { if (!S) return; if (typing()) stale = true; else refresh(); });
  setInterval(() => { if (S?.me && page() === 'today' && !dlg.open && !busy && !document.hidden) render(); }, 60000);

  DB.init().then(refresh).catch(e => { console.error(e); app.innerHTML = '<p class="boot">HRWMS needs browser storage to run. Turn off private browsing or allow site data, then reload this page.</p>'; });
})();

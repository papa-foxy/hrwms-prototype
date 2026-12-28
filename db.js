/* HRWMS data layer. Every read and write in the prototype goes through this file.
   To move to an online database later, keep these function names and replace the bodies. */
const DB = (() => {
  const NAME = 'hrwms-prototype', VERSION = 1;
  const STORES = {
    users: 'userId', shifts: 'shiftId', attendance: 'attendanceId',
    requests: 'requestId', notifications: 'notificationId',
    session: 'key', flow: 'step'
  };
  const DATA = ['users', 'shifts', 'attendance', 'requests', 'notifications'];

  /* A broken business rule. The message is shown to the person as it is. */
  class RuleError extends Error {}

  /* ---------- dates ---------- */
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => iso(new Date());
  const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
  const dayCount = (a, b) => {
    const u = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
    return Math.round((u(b) - u(a)) / 864e5) + 1;
  };
  const at = (date, time) => { const d = toDate(date), [h, m] = time.split(':').map(Number); d.setHours(h, m, 0, 0); return d.getTime(); };
  /* A shift that ends at or before its start time ends on the next day. */
  const range = s => [at(s.date, s.startTime), at(s.endTime <= s.startTime ? addDays(s.date, 1) : s.date, s.endTime)];
  const overlaps = (a, b) => { const [x1, x2] = range(a), [y1, y2] = range(b); return x1 < y2 && y1 < x2; };
  const say = s => toDate(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const clock = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`; };
  const saySpan = s => `${say(s.date)}, ${clock(s.startTime)} to ${clock(s.endTime)}`;
  const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---------- IndexedDB plumbing ---------- */
  const p = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
  let opening;
  const open = () => opening ??= new Promise((ok, no) => {
    const r = indexedDB.open(NAME, VERSION);
    r.onupgradeneeded = () => {
      for (const [n, k] of Object.entries(STORES))
        if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: k });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });

  /* Runs fn in one transaction: either every change is saved, or none is. */
  async function tx(names, mode, fn) {
    const db = await open(), t = db.transaction(names, mode), s = {};
    const done = new Promise((ok, no) => {
      t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error || new Error('Not saved'));
    });
    done.catch(() => {});
    for (const n of names) {
      const o = t.objectStore(n);
      s[n] = { get: k => p(o.get(k)), all: () => p(o.getAll()), put: v => p(o.put(v)), del: k => p(o.delete(k)), clear: () => p(o.clear()) };
    }
    try { const r = await fn(s); await done; return r; }
    catch (e) { try { t.abort(); } catch {} throw e; }
  }

  let channel = null;
  try { channel = new BroadcastChannel(NAME); } catch {}
  const changed = () => channel?.postMessage('changed');
  const onChange = fn => { if (channel) channel.onmessage = fn; };
  async function write(names, fn) { const r = await tx(names, 'readwrite', fn); changed(); return r; }

  const notify = (s, userId, kind, message) => s.notifications.put({
    notificationId: newId('n'), userId, kind, message, isRead: false, createdAt: Date.now()
  });
  const mark = (...steps) => tx(['flow'], 'readwrite', async s => {
    for (const step of steps) if (!await s.flow.get(step)) await s.flow.put({ step, at: Date.now() });
  });

  /* ---------- passwords (demo only: anyone with the device can read browser storage) ---------- */
  async function hash(text, salt) {
    if (globalThis.crypto?.subtle) {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(text), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 50000 }, key, 256);
      return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 5381; // plain http on a local network has no crypto.subtle
    for (const c of salt + text) h = (h * 33 ^ c.charCodeAt(0)) >>> 0;
    return 'basic' + h;
  }

  /* ---------- sample data ---------- */
  const PEOPLE = [
    ['u1', 'Aisyah Rahman', 'aisyah', 'Supervisor', 0], ['u2', 'Daniel Wong', 'daniel', 'Staff', 14],
    ['u3', 'Mei Tan', 'mei', 'Staff', 12], ['u4', 'Priya Nair', 'priya', 'Staff', 10],
    ['u5', 'Arif Hassan', 'arif', 'Staff', 9], ['u6', 'Siti Osman', 'siti', 'Staff', 13], ['u7', 'Jason Lim', 'jason', 'Staff', 11]
  ];
  const DEMO_PASSWORD = 'demo1234';

  /* A drawn stand-in, clearly labelled, for sample records and devices with no camera. */
  function samplePhoto(name) {
    const c = document.createElement('canvas'); c.width = c.height = 320;
    const g = c.getContext('2d');
    g.fillStyle = '#c3c9c9'; g.fillRect(0, 0, 320, 320);
    g.fillStyle = '#3f494f'; g.beginPath(); g.arc(160, 128, 58, 0, 7); g.fill();
    g.beginPath(); g.ellipse(160, 290, 108, 88, 0, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 44px sans-serif'; g.fillText(name.split(' ').map(w => w[0]).join(''), 160, 130);
    g.font = '600 22px sans-serif'; g.fillText('Sample photo', 160, 282);
    return c.toDataURL('image/jpeg', .85);
  }

  /* With newIds, only records for those people are added and everything already saved is kept. */
  async function seed(newIds) {
    const users = await Promise.all(PEOPLE.map(async ([userId, name, username, role, leaveBalance], i) => ({
      userId, name, username, role, leaveBalance, phoneNumber: `012-555 010${i + 1}`,
      email: `${username}@example.com`, passwordHash: await hash(DEMO_PASSWORD, userId)
    })));
    const T = today(), day = n => addDays(T, n), M = ['07:00', '15:00'], E = ['15:00', '23:00'], N = ['23:00', '07:00'];
    const shift = (shiftId, staffId, n, [startTime, endTime]) => ({ shiftId, staffId, date: day(n), startTime, endTime, status: 'Published' });
    const shifts = [
      shift('s1', 'u2', -1, M), shift('s2', 'u4', 0, M), shift('s3', 'u3', 0, E), shift('s4', 'u2', 2, M), shift('s5', 'u3', 2, E),
      shift('s6', 'u3', 3, M), shift('s7', 'u2', 4, E), shift('s8', 'u4', 4, M)
    ];
    /* [person, shift, days from today]: a week of history and a week ahead */
    const ROTA = [['u2', M, [-4, -3]], ['u3', E, [-5, -2]], ['u4', M, [-3, -2]], ['u5', M, [-5, -4, -1, 0, 1, 3, 5]], ['u6', E, [-4, -3, -1, 0, 1, 3, 5]], ['u7', N, [-5, -4, -3, 0, 1, 2, 4]]];
    for (const [who, t, days] of ROTA) for (const n of days) shifts.push(shift(`h-${who}-${n}`, who, n, t));
    const photo = Object.fromEntries(PEOPLE.map(x => [x[0], samplePhoto(x[1])]));
    const attendance = shifts.filter(x => x.date < T).map((x, i) => {
      const [from, to] = range(x);
      return { attendanceId: 'a-' + x.shiftId, staffId: x.staffId, shiftId: x.shiftId, clockInTime: from - (i * 7 % 12) * 6e4, clockInSelfie: photo[x.staffId],
        clockOutTime: to + (i * 5 % 9) * 6e4, clockOutSelfie: photo[x.staffId], status: 'Verified', verifiedBy: 'u1' };
    });
    for (const [shiftId, staffId, t, status] of [['s2', 'u4', '06:56', 'Pending'], ['h-u5-0', 'u5', '06:51', 'Verified']])
      attendance.push({ attendanceId: 'a-' + shiftId, staffId, shiftId, clockInTime: Math.min(at(T, t), Date.now() - 12e4), clockInSelfie: photo[staffId],
        clockOutTime: null, clockOutSelfie: null, status, verifiedBy: status === 'Verified' ? 'u1' : null });
    const leave = (requestId, staffId, from, to, reason, status, daysAgo) => ({ requestId, staffId, type: 'Leave', status, reviewedBy: status === 'Pending' ? null : 'u1',
      reviewedAt: status === 'Pending' ? null : Date.now() - (daysAgo - .5) * 864e5, createdAt: Date.now() - daysAgo * 864e5, startDate: day(from), endDate: day(to), reason });
    const requests = [leave('r1', 'u4', 6, 7, 'Family event', 'Pending', .05), leave('r2', 'u5', 9, 10, 'Moving house', 'Approved', 2), leave('r3', 'u7', 4, 5, 'Short trip', 'Rejected', 3)];
    const wanted = x => !newIds || newIds.includes(x.staffId || x.userId);
    await write(Object.keys(STORES), async s => {
      if (!newIds) for (const n of Object.keys(STORES)) await s[n].clear();
      for (const [store, rows] of Object.entries({ users, shifts, attendance, requests })) for (const x of rows.filter(wanted)) await s[store].put(x);
      if (!newIds) await notify(s, 'u1', 'request', `Priya Nair asked for leave, ${say(day(6))} to ${say(day(7))}.`);
    });
  }

  async function init() {
    const users = await tx(['users'], 'readonly', s => s.users.all());
    const missing = PEOPLE.map(x => x[0]).filter(id => !users.some(u => u.userId === id));
    if (missing.length) await seed(users.length ? missing : undefined);
  }

  async function snapshot() {
    return tx(Object.keys(STORES), 'readonly', async s => {
      const o = {};
      for (const n of DATA) o[n] = await s[n].all();
      o.flow = Object.fromEntries((await s.flow.all()).map(f => [f.step, f.at]));
      const ses = await s.session.get('current');
      o.me = o.users.find(u => u.userId === ses?.userId) || null;
      return o;
    });
  }

  /* ---------- User: login(), logout() ---------- */
  async function login(username, password) {
    const users = await tx(['users'], 'readonly', s => s.users.all());
    const u = users.find(x => x.username === username.trim().toLowerCase());
    const ok = u && await hash(password, u.userId) === u.passwordHash;
    await mark('validate');
    if (!ok) { await mark('login-error'); return null; }
    await write(['session'], s => s.session.put({ key: 'current', userId: u.userId }));
    await mark(u.role === 'Staff' ? 'staff-login' : 'sup-login');
    return u;
  }
  async function logout(role) {
    await write(['session'], s => s.session.del('current'));
    if (role === 'Staff') await mark('logout');
  }

  /* ---------- shared rules ---------- */
  const leaveOn = (requests, staffId, date) => requests.some(r => r.type === 'Leave' && r.status === 'Approved'
    && r.staffId === staffId && r.startDate <= date && date <= r.endDate);
  const inPendingSwap = (requests, shiftId) => requests.some(r => r.type === 'Shift swap' && r.status === 'Pending'
    && (r.myShiftId === shiftId || r.colleagueShiftId === shiftId));

  /* Returns why two shifts can't be swapped, or '' when they can. */
  function swapProblem(mine, theirs, { shifts, requests }, ignoreRequestId) {
    const reqs = requests.filter(r => r.requestId !== ignoreRequestId);
    if (!mine || !theirs) return 'One of these shifts is no longer on the schedule.';
    if (mine.status !== 'Published' || theirs.status !== 'Published') return 'Both shifts must be published first.';
    if (mine.date <= today() || theirs.date <= today()) return 'Only shifts from tomorrow onwards can be swapped.';
    if (mine.staffId === theirs.staffId) return 'Choose a shift that belongs to a colleague.';
    if (inPendingSwap(reqs, mine.shiftId) || inPendingSwap(reqs, theirs.shiftId)) return 'One of these shifts is already in another swap request.';
    if (leaveOn(reqs, mine.staffId, theirs.date) || leaveOn(reqs, theirs.staffId, mine.date)) return 'One person is on approved leave on that day.';
    const rest = shifts.filter(s => s !== mine && s !== theirs);
    const clash = (staffId, target) => rest.some(s => s.staffId === staffId && (s.date === target.date || overlaps(s, target)));
    if (clash(mine.staffId, theirs) || clash(theirs.staffId, mine)) return 'This swap would give someone two shifts on the same day.';
    return '';
  }

  /* ---------- Supervisor: createSchedule(), assignShift(), updateShift(), publishSchedule() ---------- */
  async function saveShift({ shiftId, staffId, date, startTime, endTime }) {
    const r = await write(['shifts', 'requests', 'attendance', 'users', 'notifications'], async s => {
      const shifts = await s.shifts.all(), requests = await s.requests.all(), users = await s.users.all();
      const name = users.find(u => u.userId === staffId)?.name;
      const old = shiftId && shifts.find(x => x.shiftId === shiftId);
      if (shiftId && !old) throw new RuleError('This shift has already been removed.');
      if (date < today()) throw new RuleError('Choose today or a later date.');
      if (startTime === endTime) throw new RuleError('Choose an end time that is different from the start time.');
      if (old && (await s.attendance.all()).some(a => a.shiftId === shiftId)) throw new RuleError('This shift can\u2019t be changed because attendance is already recorded for it.');
      if (old && inPendingSwap(requests, shiftId)) throw new RuleError('This shift is in a swap request. Review that request first.');
      if (leaveOn(requests, staffId, date)) throw new RuleError(`${name} is on approved leave that day. Choose another person or date.`);
      const next = { shiftId: shiftId || newId('s'), staffId, date, startTime, endTime, status: old?.status || 'Draft' };
      if (shifts.some(x => x.shiftId !== shiftId && x.staffId === staffId && (x.date === date || overlaps(x, next))))
        throw new RuleError(`${name} already has a shift then. Choose another person or date.`);
      await s.shifts.put(next);
      if (old?.status === 'Published') {
        await notify(s, staffId, 'reminder', `Your shift was updated: ${saySpan(next)}.`);
        if (old.staffId !== staffId) await notify(s, old.staffId, 'shift', `You no longer have the shift on ${saySpan(old)}.`);
      }
      return next;
    });
    if (!shiftId) await mark('create');
    return r;
  }
  const removeShift = shiftId => write(['shifts', 'requests', 'attendance', 'notifications'], async s => {
    const x = await s.shifts.get(shiftId);
    if (!x) return;
    if ((await s.attendance.all()).some(a => a.shiftId === shiftId)) throw new RuleError('This shift can\u2019t be removed because attendance is already recorded for it.');
    if (inPendingSwap(await s.requests.all(), shiftId)) throw new RuleError('This shift is in a swap request. Review that request first.');
    await s.shifts.del(shiftId);
    if (x.status === 'Published') await notify(s, x.staffId, 'shift', `Your shift on ${saySpan(x)} was removed.`);
  });
  async function publishSchedule(from, to) {
    const n = await write(['shifts', 'notifications'], async s => {
      const drafts = (await s.shifts.all()).filter(x => x.status === 'Draft' && x.date >= from && x.date <= to);
      for (const x of drafts) {
        await s.shifts.put({ ...x, status: 'Published' });
        await notify(s, x.staffId, 'reminder', `Shift reminder: ${saySpan(x)}.`);
      }
      return drafts.length;
    });
    if (n) await mark('publish', 'save-remind');
    return n;
  }

  /* ---------- Staff: clockIn(), clockOut() / Supervisor: verifyAttendance() ---------- */
  async function clockIn(staffId, shiftId, selfie) {
    await write(['shifts', 'attendance', 'users', 'notifications'], async s => {
      const x = await s.shifts.get(shiftId), all = await s.attendance.all(), users = await s.users.all();
      if (!x || x.staffId !== staffId || x.status !== 'Published') throw new RuleError('This shift is no longer assigned to you. Check your schedule.');
      if (all.some(a => a.shiftId === shiftId)) throw new RuleError('You have already clocked in for this shift.');
      await s.attendance.put({ attendanceId: newId('a'), staffId, shiftId, clockInTime: Date.now(), clockInSelfie: selfie,
        clockOutTime: null, clockOutSelfie: null, status: 'Pending', verifiedBy: null });
      const me = users.find(u => u.userId === staffId);
      for (const u of users) if (u.role === 'Supervisor') await notify(s, u.userId, 'attendance', `${me.name} clocked in. Check their selfie and verify attendance.`);
    });
    await mark('clock-in', 'record-in');
  }
  async function clockOut(attendanceId, selfie) {
    await write(['attendance'], async s => {
      const a = await s.attendance.get(attendanceId);
      if (!a || a.clockOutTime) throw new RuleError('You have already clocked out of this shift.');
      await s.attendance.put({ ...a, clockOutTime: Date.now(), clockOutSelfie: selfie });
    });
    await mark('clock-out', 'record-out');
  }
  async function verifyAttendance(attendanceId, supervisorId) {
    await write(['attendance', 'notifications'], async s => {
      const a = await s.attendance.get(attendanceId);
      if (!a || a.status === 'Verified') return;
      await s.attendance.put({ ...a, status: 'Verified', verifiedBy: supervisorId });
      await notify(s, a.staffId, 'attendance', 'Your attendance was verified.');
    });
    await mark('verify');
  }

  /* ---------- Staff: applyLeaveRequest(), applyShiftSwapRequest() ---------- */
  const pendingDays = (requests, staffId) => requests.filter(r => r.type === 'Leave' && r.status === 'Pending' && r.staffId === staffId)
    .reduce((n, r) => n + dayCount(r.startDate, r.endDate), 0);
  async function tellSupervisors(s, message) {
    for (const u of await s.users.all()) if (u.role === 'Supervisor') await notify(s, u.userId, 'request', message);
  }
  async function applyLeave(staffId, { startDate, endDate, reason }) {
    await write(['requests', 'users', 'attendance', 'shifts', 'notifications'], async s => {
      const me = await s.users.get(staffId), requests = await s.requests.all();
      if (startDate < today()) throw new RuleError('Choose a first day that is today or later.');
      if (endDate < startDate) throw new RuleError('Choose a last day that is on or after the first day.');
      const free = me.leaveBalance - pendingDays(requests, staffId), days = dayCount(startDate, endDate);
      if (days > free) throw new RuleError(`This is ${days} days and you have ${free} available. Choose a shorter period.`);
      if (requests.some(r => r.type === 'Leave' && r.staffId === staffId && r.status !== 'Rejected' && r.startDate <= endDate && startDate <= r.endDate))
        throw new RuleError('You already have a leave request for some of these days. Choose other dates.');
      const shifts = await s.shifts.all();
      if ((await s.attendance.all()).some(a => { const d = shifts.find(x => x.shiftId === a.shiftId)?.date; return a.staffId === staffId && d >= startDate && d <= endDate; }))
        throw new RuleError('You have already clocked in on one of these days. Choose a later first day.');
      await s.requests.put({ requestId: newId('r'), staffId, type: 'Leave', status: 'Pending', reviewedBy: null, reviewedAt: null, createdAt: Date.now(), startDate, endDate, reason });
      await tellSupervisors(s, `${me.name} asked for leave, ${say(startDate)} to ${say(endDate)}.`);
    });
    await mark('apply-leave', 'save-pending');
  }
  async function applySwap(staffId, { myShiftId, colleagueShiftId }) {
    await write(['requests', 'users', 'shifts', 'notifications'], async s => {
      const shifts = await s.shifts.all(), requests = await s.requests.all(), me = await s.users.get(staffId);
      const mine = shifts.find(x => x.shiftId === myShiftId && x.staffId === staffId), theirs = shifts.find(x => x.shiftId === colleagueShiftId);
      const why = swapProblem(mine, theirs, { shifts, requests });
      if (why) throw new RuleError(why);
      await s.requests.put({ requestId: newId('r'), staffId, type: 'Shift swap', status: 'Pending', reviewedBy: null, reviewedAt: null, createdAt: Date.now(),
        myShiftId, colleagueId: theirs.staffId, colleagueShiftId, myShift: saySpan(mine), colleagueShift: saySpan(theirs) });
      await tellSupervisors(s, `${me.name} asked to swap a shift with ${(await s.users.get(theirs.staffId)).name}.`);
    });
    await mark('apply-swap', 'save-pending');
  }

  /* ---------- Supervisor: approveLeave(), rejectLeave(), approveShiftSwap(), rejectShiftSwap() ---------- */
  async function decide(requestId, supervisorId, approve) {
    await write(['requests', 'users', 'shifts', 'notifications'], async s => {
      const r = await s.requests.get(requestId);
      if (!r || r.status !== 'Pending') throw new RuleError('This request has already been reviewed.');
      if (approve && r.type === 'Leave') {
        const u = await s.users.get(r.staffId), days = dayCount(r.startDate, r.endDate);
        if (days > u.leaveBalance) throw new RuleError(`${u.name} has only ${u.leaveBalance} leave days left, so this can\u2019t be approved.`);
        await s.users.put({ ...u, leaveBalance: u.leaveBalance - days });
      }
      if (approve && r.type === 'Shift swap') {
        const shifts = await s.shifts.all(), requests = await s.requests.all();
        const a = shifts.find(x => x.shiftId === r.myShiftId), b = shifts.find(x => x.shiftId === r.colleagueShiftId);
        const why = swapProblem(a, b, { shifts, requests }, requestId);
        if (why) throw new RuleError(why);
        await s.shifts.put({ ...a, staffId: b.staffId });
        await s.shifts.put({ ...b, staffId: a.staffId });
        await notify(s, r.colleagueId, 'shift', `Your shift was swapped. You now work ${r.myShift}.`);
      }
      await s.requests.put({ ...r, status: approve ? 'Approved' : 'Rejected', reviewedBy: supervisorId, reviewedAt: Date.now() });
      const what = r.type === 'Leave' ? `leave request for ${say(r.startDate)} to ${say(r.endDate)}` : 'shift swap request';
      await notify(s, r.staffId, 'request', `Your ${what} was ${approve ? 'approved' : 'rejected'}.`);
    });
    await mark(approve ? 'approve' : 'reject', 'update-status');
  }

  const readNotifications = ids => write(['notifications'], async s => {
    for (const id of ids) { const n = await s.notifications.get(id); if (n && !n.isRead) await s.notifications.put({ ...n, isRead: true }); }
  });

  return {
    RuleError, DEMO_PASSWORD, PEOPLE, init, reset: () => seed(), snapshot, onChange, mark, login, logout,
    saveShift, removeShift, publishSchedule, clockIn, clockOut, verifyAttendance, applyLeave, applySwap,
    approve: (id, by) => decide(id, by, true), reject: (id, by) => decide(id, by, false),
    readNotifications, swapProblem, leaveOn, inPendingSwap, pendingDays, samplePhoto,
    date: { iso, today, toDate, addDays, dayCount, range, say, clock, saySpan, pad }
  };
})();

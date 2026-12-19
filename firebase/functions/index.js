// Reindeer Games: sends phone alerts (web push to the website on phones and computers).
// Keeps the game's secret: a steal alert names the house the reindeer was
// taken FROM, never the house that has him now.
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onRequest } = require('firebase-functions/v2/https');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { getAuth } = require('firebase-admin/auth');

initializeApp();
const db = getFirestore();

async function familyOf(homeId) {
  if (!homeId) return null;
  const d = await db.doc('homes/' + homeId).get();
  return d.exists ? d.data().family || null : null;
}

// Send to every registered phone that wants this kind of alert, except the person who caused it.
// kind: 'steals' | 'posts' | 'replies'. Each phone also chooses whether alerts make a sound.
async function sendAll({ title, body, exceptUid, link, onlyUids, kind }) {
  const snap = await db.collection('devices').get();
  const loud = [], quiet = [];
  snap.docs.forEach(d => {
    const v = d.data(), prefs = v.prefs || {};
    if (v.uid === exceptUid) return;
    if (onlyUids && !onlyUids.has(v.uid)) return;
    if (kind && prefs[kind] === false) return;
    (prefs.sound ? loud : quiet).push(d.id);
  });
  for (const [tokens, sound] of [[loud, true], [quiet, false]]) {
    for (let i = 0; i < tokens.length; i += 500) {
      const batch = tokens.slice(i, i + 500);
      const res = await getMessaging().sendEachForMulticast({
        tokens: batch,
        notification: { title, body },
        data: { link: link || '#feed', silent: sound ? '0' : '1' },
        apns: { payload: { aps: sound ? { sound: 'default' } : {} } },
        // Website alerts (phones with Reindeer Games on the Home Screen, and browsers).
        webpush: { headers: { Urgency: 'high', TTL: '86400' } },
      });
      // Forget phones that removed the site or turned alerts off.
      await Promise.all(res.responses.map((r, j) => {
        const code = r.error && r.error.code;
        if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') {
          return db.doc('devices/' + batch[j]).delete().catch(() => {});
        }
        return null;
      }));
    }
  }
}

/* ---------- game clock ---------- */
// Game times are Pacific. With no time set, the game starts at 12:00 AM on the start date and ends at 11:59 PM on the end date.
const ptTime = (date, time, end) => {
  if (!date) return null;
  const hm = /^\d\d:\d\d$/.test(time || '') ? time : (end ? '23:59' : '00:00');
  const t = Date.parse(`${date}T${hm}:${end ? '59.999' : '00'}-08:00`);
  return isNaN(t) ? null : t;
};
// The game year: January still counts as the previous December's game.
const yearOf = iso => { const d = new Date(iso || Date.now()); return String(d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear()); };
const seasonOf = e => String(e.season ?? yearOf(e.at));
// Only announce a start or end that just happened, so an old date (or a date typed in the past) never sends a stale alert.
const FRESH = 12 * 60 * 60 * 1000;

async function gameConfig() {
  const d = await db.doc('config/game').get();
  if (!d.exists) return null;
  const c = d.data() || {};
  const season = String(c.current || new Date().getFullYear());
  const sc = (c.seasons || {})[season] || (c.start || c.end ? { start: c.start, end: c.end, startTime: c.startTime, endTime: c.endTime } : {});
  // No end time: the game ends when the organizer calls time (calledAt).
  return { season, startAt: ptTime(sc.start, sc.startTime, false), endAt: sc.calledAt ? Number(sc.calledAt) : null, finalCapture: sc.finalCapture || null, serverCalled: !!sc.serverCalled, brunch: sc.brunch || null };
}

// The game kicks off at the organizer's start time, or when Rudolph's starting house is set, whichever is later.
const kickoffAt = (cfg, start) => Math.max(cfg && cfg.season === seasonOf(start) ? cfg.startAt || 0 : 0, Date.parse(start.at || '') || 0);

async function latestStart(season) {
  const snap = await db.collection('steals').where('kind', '==', 'start').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(e => seasonOf(e) === season)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
}

// "Let the games begin!" goes out once per starting house. Changing the house later doesn't resend it;
// resetting the game and choosing a new starting house does.
async function sendKickoff(season, startId) {
  const ref = db.doc('config/kickoff');
  const claimed = await db.runTransaction(async t => {
    const m = ((await t.get(ref)).data() || {})[season];
    // Already sent for this season at the start time (no starting house was set): don't send it twice.
    if (m && (m.startId === startId || String(m.startId).startsWith('time:'))) return false;
    t.set(ref, { [season]: { startId, sentAt: Date.now() } }, { merge: true });
    return true;
  });
  if (claimed) await sendAll({ title: '🦌 Let the games begin!', body: 'Rudolph is on the loose! Find him and steal him.', link: '#feed', kind: 'steals' });
}

exports.stealAlert = onDocumentCreated('steals/{id}', async (event) => {
  const s = event.data && event.data.data();
  if (!s) return;
  if (s.kind === 'start') {
    // Chosen ahead of time: the game clock sends the alert at the start time instead.
    if (Date.now() < kickoffAt(await gameConfig(), s)) return;
    await sendKickoff(seasonOf(s), event.params.id);
    return;
  }
  if (s.kind !== 'steal') return;
  // Skip old steals typed in after the fact (e.g. filling a gap in the trail).
  const at = Date.parse(s.at || '') || s.createdAt || Date.now();
  if (Date.now() - at > 24 * 60 * 60 * 1000) return;
  // A house that hasn't joined yet is logged by its number alone.
  const from = s.from ? await familyOf(s.from) : (s.fromNo ? `house ${s.fromNo}` : null);
  await sendAll({
    title: '🦌 The reindeer was stolen!',
    body: from ? `He was taken from ${from.replace(/^The\s/, 'the ')}. Who has him now? Go look.` : 'Who has him now? Go look.',
    exceptUid: s.by,
    link: '#feed',
    kind: 'steals',
  });
});

exports.postAlert = onDocumentCreated('posts/{id}', async (event) => {
  const p = event.data && event.data.data();
  if (!p) return;
  const text = (p.text || '').trim();
  // A photo-only post is announced by mediaAlert once the photo arrives.
  if (!text) return;
  const fam = (await familyOf(p.byHome)) || 'A neighbor';
  await sendAll({
    // Organizer announcements reach everyone with alerts on, even if they turned off post alerts.
    title: p.announce ? '📣 Reindeer Games announcement' : fam,
    body: (p.poll ? '📊 Poll: ' : '') + (text.length > 140 ? text.slice(0, 137) + '…' : text),
    exceptUid: p.by,
    link: '#feed',
    kind: p.announce ? undefined : 'posts',
  });
});

exports.mediaAlert = onDocumentCreated('media/{id}', async (event) => {
  const m = event.data && event.data.data();
  if (!m) return;
  const id = event.params.id;
  // One alert per batch: skip if this person uploaded something in the last 3 minutes.
  const now = Date.parse(m.at || '') || Date.now();
  const recent = await db.collection('media').where('by', '==', m.by).get();
  const earlier = recent.docs.some(d => {
    if (d.id === id) return false;
    const t = Date.parse(d.data().at || '');
    return t && t <= now && now - t < 3 * 60 * 1000;
  });
  if (earlier) return;
  // A post with words already sent its own alert.
  if (m.postId) {
    const post = await db.doc('posts/' + m.postId).get();
    if (post.exists && (post.data().text || '').trim()) return;
  }
  const what = m.type === 'video' ? 'video' : 'photo';
  if (m.stealId) {
    // Photos of the newest steal stay hidden until he moves again, so don't announce them.
    const steals = await db.collection('steals').get();
    let latest = null;
    steals.docs.forEach(d => { const a = d.data().at || ''; if (!latest || a > latest.at) latest = { id: d.id, at: a }; });
    if (latest && latest.id === m.stealId) return;
    // Capture media: no family name, so it can't give away who has the reindeer.
    await sendAll({
      title: what === 'video' ? '🎥 New capture video' : '📸 New capture photo',
      body: 'Open the Reindeer Feed to see it.',
      exceptUid: m.by,
      link: '#feed',
      kind: 'posts',
    });
    return;
  }
  const fam = (await familyOf(m.byHome)) || 'A neighbor';
  await sendAll({
    title: fam,
    body: what === 'video' ? 'Shared a video.' : 'Shared a photo.',
    exceptUid: m.by,
    link: '#feed',
    kind: 'posts',
  });
});

// Replies alert the post's author and anyone else who replied to that post.
exports.replyAlert = onDocumentCreated('replies/{id}', async (event) => {
  const r = event.data && event.data.data();
  if (!r || !r.postId) return;
  let post = await db.doc('posts/' + r.postId).get();
  if (!post.exists) post = await db.doc('steals/' + r.postId).get(); // replies on a steal
  if (!post.exists) return;
  const who = new Set([post.data().by]);
  const others = await db.collection('replies').where('postId', '==', r.postId).get();
  others.docs.forEach(d => who.add(d.data().by));
  who.delete(r.by);
  if (!who.size) return;
  const fam = (await familyOf(r.byHome)) || 'A neighbor';
  const text = (r.text || '').trim();
  await sendAll({
    title: `${fam} replied`,
    body: text.length > 140 ? text.slice(0, 137) + '…' : text,
    exceptUid: r.by,
    onlyUids: who,
    link: '#feed',
    kind: 'replies',
  });
});

// Reports and "Rudolph's gone" notes go to the organizers' phones only.
async function organizerUids() {
  const orgs = new Set((await db.collection('organizers').get()).docs.map(d => d.id.toLowerCase()));
  const devices = await db.collection('devices').get();
  const uids = new Set(devices.docs.map(d => d.data().uid).filter(Boolean));
  const out = new Set();
  await Promise.all([...uids].map(async uid => {
    try {
      const u = await getAuth().getUser(uid);
      if ((u.email && orgs.has(u.email.toLowerCase())) || (u.phoneNumber && orgs.has(u.phoneNumber))) out.add(uid);
    } catch (e) { /* deleted user */ }
  }));
  return out;
}

exports.reportAlert = onDocumentCreated('reports/{id}', async (event) => {
  const r = event.data && event.data.data();
  if (!r) return;
  const uids = await organizerUids();
  if (!uids.size) return;
  const fam = (await familyOf(r.byHome)) || 'A family';
  const missing = r.type === 'missing';
  await sendAll({
    title: missing ? `${fam} says Rudolph is gone` : 'New report to review',
    body: missing ? 'Nobody has logged the steal yet. Check your organizer page.' : `${fam} reported something: ${r.reason || 'see your organizer page'}.`,
    onlyUids: uids,
    link: '#admin',
  });
});

// The game clock: every minute, check whether the game just started or just ended.
// At the start time it sends "Let the games begin!". At the end time it tells everyone who won
// and finally reveals where Rudolph finished. Each is sent once.
// (Still named gameOverAlert so redeploying updates it instead of asking to delete a function.)
exports.gameOverAlert = onSchedule({ schedule: '* * * * *', timeZone: 'America/Los_Angeles' }, async () => {
  const cfg = await gameConfig();
  if (!cfg) return;
  await kickoffCheck(cfg);
  await secretCall(cfg);
  await finaleCheck(cfg);
  await brunchCheck(cfg);
});

// ---------- Secret end of the 2026 game ----------
// The server picks a random moment between 9:20 and 9:50 AM PT on Sun Dec 20, 2026, the first time it runs,
// and keeps it in a document no player (or organizer) can read. At that moment it calls time: the game ends,
// everyone gets the announcement, and a pinned post goes up from Rudolph. The organizer enters the Grand Prize
// winner afterwards (results and keepsakes wait for that). If the organizer already called time, it does nothing.
const SECRET = { season: '2026', from: Date.parse('2026-12-20T09:20:00-08:00'), to: Date.parse('2026-12-20T09:50:00-08:00') };
const TIMES_UP = 'Times Up! The family who had Rudolph at their house - or last had Rudolph at their house if Rudolph was in transit - when time was called is the Grand Prize winner!';
async function secretCall(cfg) {
  if (cfg.season !== SECRET.season) return;
  const ref = db.doc('serverOnly/secretEnd' + SECRET.season);
  let d = await ref.get();
  if (!d.exists) {
    const at = SECRET.from + require('crypto').randomInt(0, SECRET.to - SECRET.from + 1);
    await db.runTransaction(async t => { if (!(await t.get(ref)).exists) t.set(ref, { at, pickedAt: Date.now() }); });
    d = await ref.get();
  }
  const s = d.data() || {};
  if (s.called || cfg.endAt || Date.now() < s.at) return;
  if (Date.now() - s.at > 3 * 3600e3) return; // never fire hours late (e.g. if deployed after the window)
  const claimed = await db.runTransaction(async t => {
    if ((await t.get(ref)).data().called) return false;
    t.set(ref, { called: true, calledRunAt: Date.now() }, { merge: true });
    return true;
  });
  if (!claimed) return;
  await db.doc('config/game').set({ seasons: { [SECRET.season]: { calledAt: s.at, serverCalled: true } } }, { merge: true });
  // Pinned post from Rudolph. Made empty first, then filled in, so the regular post alert stays quiet
  // and families get exactly one alert (the one below).
  const post = db.collection('posts').doc(), now = new Date();
  await post.set({ season: SECRET.season, by: 'rudolph', byHome: null, rudolph: true, text: '', at: now.toISOString(), createdAt: now.getTime(),
    reactions: {}, announce: true, pinned: true, pinnedAt: now.getTime() });
  await post.update({ text: '\ud83c\udfc1 ' + TIMES_UP });
  await sendAll({ title: '\ud83c\udfc1 Times Up!', body: TIMES_UP.replace(/^Times Up! /, ''), link: '#feed' });
  console.log('secretCall: time called');
}

// Brunch sign-up: one alert per season, when the organizer's card goes up (right away, or at the "show starting" time).
async function brunchCheck({ season, brunch }) {
  if (!brunch || !brunch.on) return;
  const now = Date.now();
  const at = Number(brunch.at) || Date.parse(`${season}-12-20T10:00:00-08:00`);
  const upAt = Math.max(Number(brunch.showAt) || 0, Number(brunch.onAt) || 0);
  if (now < upAt || now - upAt > FRESH || now >= at) return;
  const ref = db.doc('config/brunchAlert');
  const claimed = await db.runTransaction(async t => {
    if (((await t.get(ref)).data() || {})[season]) return false;
    t.set(ref, { [season]: { sentAt: now } }, { merge: true });
    return true;
  });
  if (!claimed) return;
  const o = { timeZone: 'America/Los_Angeles' }, d = new Date(at);
  const when = `${d.toLocaleDateString('en-US', { ...o, weekday: 'long', month: 'short', day: 'numeric' })} at ${d.toLocaleTimeString('en-US', { ...o, hour: 'numeric', minute: '2-digit' }).replace(':00', '')}`;
  await sendAll({ title: '\ud83c\udfd6\ufe0f Beach Potluck sign-up sheet is open!', body: `The Beach Potluck is ${when} at the Beach Playground, right after time is called. RSVP and tell us what you\u2019re bringing.`, link: '#feed' });
}

async function kickoffCheck(cfg) {
  if (cfg.startAt && Date.now() < cfg.startAt) return; // not time yet
  const st = await latestStart(cfg.season);
  // No starting house? The game still begins at the start time: the first logged steal starts the trail.
  if (!st) { if (cfg.startAt && Date.now() - cfg.startAt <= FRESH) await sendKickoff(cfg.season, 'time:' + cfg.startAt); return; }
  const at = kickoffAt(cfg, st);
  if (Date.now() >= at && Date.now() - at <= FRESH) await sendKickoff(cfg.season, st.id);
}

async function finaleCheck({ season, endAt, finalCapture, serverCalled }) {
  if (!endAt || Date.now() <= endAt || Date.now() - endAt > FRESH) return;
  // Results go out only once the organizer has entered the Grand Prize winner.
  if (!finalCapture) return;
  // Sent once per call of time: reopening and calling time again re-arms it. (Older records are just a send time.)
  const ref = db.doc('config/finale');
  const claimed = await db.runTransaction(async t => {
    const m = ((await t.get(ref)).data() || {})[season];
    if (m && (typeof m === 'object' ? m.endAt === endAt : m >= endAt)) return false;
    t.set(ref, { [season]: { endAt, sentAt: Date.now() } }, { merge: true });
    return true;
  });
  if (!claimed) return;
  const snap = await db.collection('steals').get();
  const evs = snap.docs.map(d => d.data())
    .filter(e => seasonOf(e) === season && (e.kind === 'start' || Date.parse(e.at) <= endAt))
    .sort((a, b) => (b.kind === 'start') - (a.kind === 'start') || String(a.at).localeCompare(String(b.at)));
  // Same as the leaderboard: most steals wins, and equal steals tie.
  const took = {};
  evs.forEach(e => { if (e.kind === 'steal' && e.to) took[e.to] = (took[e.to] || 0) + 1; });
  const rank = Object.entries(took).sort((a, b) => b[1] - a[1]);
  // The two big wins: most steals (equal steals share it) and the Grand Prize (the organizer's pick).
  const parts = [];
  if (rank.length) {
    const top = rank[0][1], ids = rank.filter(r => r[1] === top).map(r => r[0]);
    const names = (await Promise.all(ids.map(familyOf))).map(n => n || 'A family');
    const who = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1].replace(/^The /, 'the ')}` : `${names.length} families`;
    parts.push(`\ud83c\udfc6 Most steals: ${who} (${top})`);
  }
  // The Grand Prize isn't tied to the end time: the organizer calls time and enters it.
  const fin = finalCapture ? await familyOf(finalCapture) : null;
  parts.unshift(fin ? `\ud83c\udfc1 Grand Prize: ${fin}` : `\ud83c\udfc1 Grand Prize: whoever has Rudolph when time is called`);
  const body = parts.length ? `${parts.join('. ')}. Merry Christmas! \ud83c\udf84` : `The ${season} Reindeer Games are over! Merry Christmas! \ud83c\udf84`;
  // If the server already announced time's up, this one is the results.
  await sendAll({ title: serverCalled ? '\ud83c\udfc6 The results are in!' : '\ud83c\udfc1 Time\u2019s up!', body, link: '#feed', kind: 'steals' });
}

// ---------- Lighter playback copies of videos ----------
// Phones record huge videos (a 30-second 4K clip can be 100+ MB), which start slowly on cell service and
// some Androids can't play iPhone's HEVC at all. Every couple of minutes this makes a 720p H.264 copy of
// any new video ("play copy", ~10 MB for 30 s) and saves it next to the original. The site plays the copy
// once it exists and the original until then; downloads and keepsakes keep using the original.
// Nothing here can break the site: if a copy fails, that video just keeps playing the original.
const BUCKET = 'reindeer-games-6ffcc.firebasestorage.app';
const PREP_TRIES = 2, PREP_STALE = 20 * 60e3, PREP_MAX_SECONDS = 5 * 60;

function runFfmpeg(bin, args) {
  const { spawn } = require('child_process');
  return new Promise((res) => {
    const p = spawn(bin, args); let err = '';
    p.stderr.on('data', d => { err += d; if (err.length > 200000) err = err.slice(-100000); });
    p.on('close', code => res({ code, err }));
    p.on('error', e => res({ code: -1, err: String(e) }));
  });
}

async function makePlayCopy(m) {
  const bin = require('ffmpeg-static');
  const os = require('os'), path = require('path'), fs = require('fs'), crypto = require('crypto');
  const { getStorage } = require('firebase-admin/storage');
  const bucket = getStorage().bucket(BUCKET);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-'));
  const inF = path.join(tmp, 'in'), outF = path.join(tmp, 'out.mp4');
  try {
    await bucket.file(m.assetId).download({ destination: inF });
    // Look at the video first: its length, and whether it's HDR (iPhones record HDR by default).
    const probe = await runFfmpeg(bin, ['-hide_banner', '-i', inF]);
    const dm = probe.err.match(/Duration: (\d+):(\d+):(\d+\.?\d*)/);
    const secs = dm ? (+dm[1]) * 3600 + (+dm[2]) * 60 + (+dm[3]) : 0;
    if (secs > PREP_MAX_SECONDS) return { skip: 'too long' };
    const hdr = /arib-std-b67|smpte2084/.test(probe.err);
    // The short side becomes at most 720 px; the phone's rotation is applied automatically.
    const scale = "scale='if(gte(iw,ih),-2,min(iw,720))':'if(gte(iw,ih),min(ih,720),-2)'";
    const tone = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv';
    const enc = ['-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25',
      '-maxrate', '3000k', '-bufsize', '6000k', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart'];
    let r = await runFfmpeg(bin, ['-hide_banner', '-y', '-i', inF, '-vf', (hdr ? tone + ',' : '') + scale + ',format=yuv420p', ...enc, outF]);
    // If HDR conversion isn't available, a plain conversion still plays fine (colors just a bit flatter).
    if (r.code !== 0 && hdr) r = await runFfmpeg(bin, ['-hide_banner', '-y', '-i', inF, '-vf', scale + ',format=yuv420p', ...enc, outF]);
    if (r.code !== 0) throw new Error('ffmpeg failed: ' + r.err.slice(-600));
    const inSize = fs.statSync(inF).size, outSize = fs.statSync(outF).size;
    if (outSize >= inSize) return { skip: 'already small' };
    const dest = m.assetId.replace(/\.[^./]+$/, '') + '.play.mp4';
    await bucket.upload(outF, { destination: dest, metadata: { contentType: 'video/mp4', cacheControl: 'public, max-age=31536000',
      metadata: { by: m.by || '', firebaseStorageDownloadTokens: crypto.randomUUID() } } });
    return { playId: dest, inSize, outSize };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

exports.videoPrep = onSchedule({ schedule: 'every 2 minutes', timeZone: 'America/Los_Angeles',
  memory: '4GiB', cpu: 2, timeoutSeconds: 540, maxInstances: 1 }, async () => {
  const started = Date.now();
  const snap = await db.collection('media').where('type', '==', 'video').get();
  const todo = snap.docs.filter(d => { const m = d.data();
    return m.assetId && !m.playId && !m.playSkip && (m.playTries || 0) < PREP_TRIES && (!m.playLock || started - m.playLock > PREP_STALE); })
    .sort((a, b) => String(b.data().at).localeCompare(String(a.data().at))); // newest first
  for (const d of todo) {
    if (Date.now() - started > 300e3) break; // leave time to finish within the limit
    const claimed = await db.runTransaction(async t => {
      const cur = (await t.get(d.ref)).data();
      if (!cur || cur.playId || cur.playSkip || (cur.playLock && Date.now() - cur.playLock < PREP_STALE)) return false;
      t.update(d.ref, { playLock: Date.now(), playTries: (cur.playTries || 0) + 1 });
      return true;
    }).catch(() => false);
    if (!claimed) continue;
    try {
      const out = await makePlayCopy(d.data());
      const still = await d.ref.get();
      if (!still.exists) { if (out.playId) await require('firebase-admin/storage').getStorage().bucket(BUCKET).file(out.playId).delete().catch(() => {}); continue; }
      await d.ref.update(out.playId ? { playId: out.playId, playLock: null } : { playSkip: out.skip, playLock: null });
      console.log('videoPrep', d.id, out);
    } catch (e) {
      console.error('videoPrep failed', d.id, e && e.message);
      await d.ref.update({ playLock: null }).catch(() => {});
    }
  }
});

// ---------- Anonymous hints from Rudolph ----------
// Whoever has Rudolph can post a hint as "🦌 Rudolph". It has to be written here, on the server: a post the
// site wrote itself would carry the author's name in its data, which would give away where Rudolph is.
// Only the family whose logged steal is the newest one (nothing logged since) can post, and only until time
// is called. The real author is kept in hintAuthors, which only the organizer can read.
const HINT_ORIGINS = ['https://findrudolph.com', 'https://www.findrudolph.com', 'https://westwoodeleven.github.io'];
const HINTS_PER_HOLD = 5, HINT_PHOTOS = 4, HINT_PHOTO_MAX = 6 * 1024 * 1024;
// Removes hidden data from a JPEG (EXIF with GPS location, XMP, IPTC, comments), keeping just the picture.
// The site already re-saves hint photos without it; this is a second safety net.
function stripJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) throw new Error('not a jpeg');
  const out = [buf.subarray(0, 2)]; let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xFF) throw new Error('bad jpeg');
    const mk = buf[i + 1];
    if (mk === 0xFF) { i++; continue; }
    if (mk === 0xDA) { out.push(buf.subarray(i)); return Buffer.concat(out); }
    const len = buf.readUInt16BE(i + 2), seg = buf.subarray(i, i + 2 + len);
    if (!(mk === 0xE1 || mk === 0xED || mk === 0xFE || (mk >= 0xE2 && mk <= 0xEF && mk !== 0xEE))) out.push(seg);
    i += 2 + len;
  }
  throw new Error('bad jpeg');
}
async function saveHintPhoto(season, b64) {
  if (typeof b64 !== 'string' || !b64) return null;
  const buf = stripJpeg(Buffer.from(b64, 'base64'));
  if (buf.length > HINT_PHOTO_MAX) throw new Error('too big');
  const crypto = require('crypto'), path = `media/${season}/${crypto.randomUUID()}.jpg`;
  const { getStorage } = require('firebase-admin/storage');
  await getStorage().bucket('reindeer-games-6ffcc.firebasestorage.app').file(path).save(buf, { contentType: 'image/jpeg', resumable: false,
    metadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000', metadata: { by: 'rudolph', firebaseStorageDownloadTokens: crypto.randomUUID() } } });
  return path;
}
exports.rudolphHint = onRequest({ cors: HINT_ORIGINS, maxInstances: 3, memory: '512MiB' }, async (req, res) => {
  const fail = (code, error) => res.status(code).json({ error });
  if (req.method !== 'POST') return fail(405, 'Use POST.');
  const m = String(req.get('Authorization') || '').match(/^Bearer (.+)$/);
  if (!m) return fail(401, 'Sign in first.');
  let uid, tok;
  try { tok = await getAuth().verifyIdToken(m[1]); uid = tok.uid; } catch (e) { return fail(401, 'Please sign in again.'); }
  // The organizer can post as Rudolph any time (announcements too), without being the holder.
  const ids = [tok.email && tok.email_verified ? String(tok.email).toLowerCase() : null, tok.phone_number || null].filter(Boolean);
  let isOrg = false;
  for (const id of ids) if ((await db.doc('organizers/' + id).get()).exists) isOrg = true;
  const announce = isOrg && !!(req.body && req.body.announce);
  // Hints are short; the organizer's posts as Rudolph (like rule updates) can be longer.
  const text = String((req.body && req.body.text) || '').trim().replace(/[ \t]+\n/g, '\n').slice(0, isOrg ? 3000 : 500);

  const photos = Array.isArray(req.body && req.body.photos) ? req.body.photos.slice(0, HINT_PHOTOS) : [];
  if (!text && !photos.length) return fail(400, 'Write a hint or add a photo first.');
  const mem = await db.doc('members/' + uid).get();
  const home = (mem.exists && mem.data().homeId) || null;
  if (!home && !isOrg) return fail(403, 'Only families in the game can post hints.');
  const cfg = await gameConfig();
  if (!cfg) return fail(400, 'The game isn’t set up yet.');
  let last = null;
  if (!isOrg) {
  if (cfg.endAt && Date.now() >= cfg.endAt) return fail(403, 'Time has been called. No more hints!');
  const evs = (await db.collection('steals').where('season', '==', cfg.season).get()).docs
    .map(d => ({ id: d.id, ...d.data() })).filter(e => e.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  last = evs[evs.length - 1];
  if (!last || last.kind !== 'steal' || last.to !== home || last.byHome !== home)
    return fail(403, 'Only the family that logged taking Rudolph, with no steal logged since, can post hints as Rudolph.');
  const mine = await db.collection('hintAuthors').where('stealId', '==', last.id).get();
  if (mine.size >= HINTS_PER_HOLD) return fail(429, `That’s ${HINTS_PER_HOLD} hints already. Let them hunt!`);
  }
  const ref = db.collection('posts').doc(), now = new Date();
  // Photos go up first, credited to Rudolph, so nothing in them points back at the family.
  const saved = [];
  try {
    for (const p of photos) {
      const assetId = await saveHintPhoto(cfg.season, p && p.data);
      if (!assetId) continue;
      const thumbId = await saveHintPhoto(cfg.season, p && p.thumb).catch(() => null);
      saved.push({ assetId, thumbId });
    }
  } catch (e) {
    console.error('rudolphHint photo', e && e.message);
    return fail(400, 'One of the photos couldn’t be used. Try a different one.');
  }
  const batch = db.batch();
  batch.set(ref, { season: cfg.season, by: 'rudolph', byHome: null, rudolph: true, text, at: now.toISOString(), createdAt: now.getTime(), reactions: {},
    ...(announce ? { announce: true, pinned: true, pinnedAt: now.getTime() } : {}) });
  saved.forEach((s, i) => batch.set(db.collection('media').doc(), { postId: ref.id, stealId: null, season: cfg.season, assetId: s.assetId,
    ...(s.thumbId ? { thumbId: s.thumbId } : {}), type: 'image', by: 'rudolph', byHome: null, rudolph: true, at: new Date(now.getTime() + i).toISOString() }));
  batch.set(db.doc('hintAuthors/' + ref.id), { uid, home, stealId: last ? last.id : 'organizer', ...(isOrg ? { organizer: true } : {}), at: now.toISOString() });
  await batch.commit();
  console.log('rudolphHint', ref.id);
  res.json({ ok: true, id: ref.id });
});

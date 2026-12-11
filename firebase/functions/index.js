// Reindeer Games: sends phone alerts (web push to the website on phones and computers).
// Keeps the game's secret: a steal alert names the house the reindeer was
// taken FROM, never the house that has him now.
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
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
  return { season, startAt: ptTime(sc.start, sc.startTime, false), endAt: sc.calledAt ? Number(sc.calledAt) : null, finalCapture: sc.finalCapture || null };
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
  await finaleCheck(cfg);
});

async function kickoffCheck(cfg) {
  if (cfg.startAt && Date.now() < cfg.startAt) return; // not time yet
  const st = await latestStart(cfg.season);
  // No starting house? The game still begins at the start time: the first logged steal starts the trail.
  if (!st) { if (cfg.startAt && Date.now() - cfg.startAt <= FRESH) await sendKickoff(cfg.season, 'time:' + cfg.startAt); return; }
  const at = kickoffAt(cfg, st);
  if (Date.now() >= at && Date.now() - at <= FRESH) await sendKickoff(cfg.season, st.id);
}

async function finaleCheck({ season, endAt, finalCapture }) {
  if (!endAt || Date.now() <= endAt || Date.now() - endAt > FRESH) return;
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
  await sendAll({ title: '\ud83c\udfc1 Time\u2019s up!', body, link: '#feed', kind: 'steals' });
}

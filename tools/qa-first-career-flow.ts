// Birinci kariyer akışı (P1): boş gün sessizliği, "maça kadar" durdurma kuralları, maç kanıt kartı
// (nedensellik dili yok), sürüm notu tekrarı ve derleme kimliği etiketi. Saf mantık; UI için tools/e2e-first-career-flow.mjs.
import { notableDayNotes, decideAutoAdvance, AUTO_ADVANCE_DAY_LIMIT, AUTO_STOP_TEXT } from '../src/utils/dayAdvance';
import { buildPlanEvidence, type PlanEvidenceStats } from '../src/data/matchEvidence';
import type { TacticPlan } from '../src/types';

const checks: string[] = [];
const ok = (cond: boolean, label: string) => { checks.push(`${cond ? '✅' : '❌'} ${label}`); if (!cond) process.exitCode = 1; };

// ── 1) Boş gün özeti ──
ok(notableDayNotes(['Yeni gün: 3 Ekim.']).length === 0, 'Yalnız "Yeni gün" satırı olan gün bildirim üretmez');
ok(notableDayNotes(['Yeni gün: 3 Ekim.', 'Piyasa yenilendi (14 gün döngüsü); yeni fırsatlar Fırsatlar sekmesinde.', 'Nakit akışı: +₺0.120M (maaş+tesis ödendi).']).length === 0, 'Rutin satırlar (piyasa, nakit) sheet açmaz');
const notable = notableDayNotes(['Yeni gün: 3 Ekim.', 'Akademi adayları için 10 günlük teklif süresi kapandı; kararsız adaylar ayrıldı.']);
ok(notable.length === 1 && notable[0].startsWith('Akademi'), 'Olağan dışı gelişme Gün Sonu Özeti için korunur');
ok(notableDayNotes(['   ', '']).length === 0, 'Boş/boşluk satırları yok sayılır');

// ── 2) "Maça kadar" durdurma kuralları ──
const base = { blocked: false, newMessages: 0, notableCount: 0, daysLeftAfterStep: 5, steps: 1 };
ok(decideAutoAdvance(base).kind === 'continue', 'Boş gün sessizce devam eder');
ok(decideAutoAdvance({ ...base, blocked: true }).kind === 'stop', 'Kritik karar/engel durdurur');
const msg = decideAutoAdvance({ ...base, newMessages: 1 });
ok(msg.kind === 'stop' && msg.reason === 'message', 'Yeni ileti durdurur');
const notableStop = decideAutoAdvance({ ...base, notableCount: 2 });
ok(notableStop.kind === 'stop' && notableStop.reason === 'notable', 'Olağandışı özet durdurur');
const matchDay = decideAutoAdvance({ ...base, daysLeftAfterStep: 0 });
ok(matchDay.kind === 'stop' && matchDay.reason === 'match-day', 'Maç gününe gelince durur');
const limit = decideAutoAdvance({ ...base, steps: AUTO_ADVANCE_DAY_LIMIT });
ok(limit.kind === 'stop' && limit.reason === 'limit', 'Güvenlik sınırında durur');
ok(AUTO_STOP_TEXT['match-day'].includes('Maç Merkezi') && AUTO_STOP_TEXT.limit.includes('45'), 'Durdurma metinleri açıklayıcı');

// ── 3) Maç kanıt kartı: Karar → Kanıt → Sonuç ──
const plan = { id: 'p1', name: 'Ana Plan', formation: '4-3-3', plan: 'yuksekPres', press: 'high', tempo: 'mid', defLine: 'high', passRisk: 'direct', width: 50, fbAdvanced: false, midLine: 'mid', direction: 'balanced' } as unknown as TacticPlan;
const stats: PlanEvidenceStats = {
  goalsFor: 2, goalsAgainst: 1, xgFor: 1.42, xgAgainst: 0.87, shotsFor: 12, shotsOnFor: 5, shotsAgainst: 9,
  possessionFor: 54.4, pressWinsFor: 7, pressWinsAgainst: 4, wideFor: 9, centralFor: 6, expectedPoints: 1.8, actualPoints: 3,
};
const card = buildPlanEvidence(plan, stats);
ok(card.decision?.title === 'Yüksek Pres · 4-3-3', 'Karar: plan adı ve diziliş insan diliyle gösterilir');
ok(card.decision?.details.includes('Pres Yüksek') && card.decision.details.includes('Pas riski Direkt'), 'Karar ayrıntıları taktik etiketlerinden gelir');
ok(card.evidence.length === 5 && card.evidence[0].value === '1,42 – 0,87', 'Kanıt: xG değerleri Türkçe ondalıkla');
ok(card.evidence[0].tone === 'ok', 'Kanıt: xG üstünlüğü olumlu tonda');
ok(card.outcome.scoreLine === '2–1' && card.outcome.detail === 'Beklenti üstü', 'Sonuç: skor ve beklenti karşılaştırması');
const allText = JSON.stringify(card).toLowerCase();
ok(!/nedeniyle|sayesinde|yüzünden|sonucu belirled|kazandırdı|kaybettirdi|because/.test(allText), 'Nedensellik dili kullanılmaz');
ok(card.caveat.includes('nedenlediğinin kanıtı değildir'), 'Korelasyon uyarısı kartta yer alır');
const noPlan = buildPlanEvidence(null, stats);
ok(noPlan.decision === null && noPlan.caveat.includes('kayıtlı bir taktik planı bulunamadı'), 'Plan yoksa dürüstçe belirtilir');
const near = buildPlanEvidence(plan, { ...stats, actualPoints: 1, expectedPoints: 1.2 });
ok(near.outcome.detail === 'Beklentiye yakın', 'Beklentiye yakın sınıflaması');

// ── 4) Sürüm notu: yalnız güncel sürüm, ilk kurulumda sessiz ──
const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => (store.has(k) ? store.get(k)! : null), setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
const version = await import('../src/version');
ok(version.unseenChangelog().length === 0 && store.get('m26-seen-version') === version.APP_VERSION, 'İlk kurulumda eski notlar açılmaz, sürüm sessizce işaretlenir');
store.set('m26-seen-version', '0.9.13');
const lines = version.unseenChangelog();
ok(lines.length === version.CHANGELOG[0].lines.length && lines.every((l) => version.CHANGELOG[0].lines.includes(l)), 'Eski sürümden geçişte yalnız güncel sürüm notları gösterilir');
version.markChangelogSeen();
ok(version.unseenChangelog().length === 0, 'Not görüldükten sonra tekrar açılmaz');

// ── 5) Derleme kimliği (tsx ortamında define yok → yedek değer) ──
const build = await import('../src/buildInfo');
ok(build.BUILD_ID === 'geliştirme' && build.BUILD_LABEL.startsWith(`Sürüm ${version.APP_VERSION} · derleme `), 'Derleme kimliği tanımsızken güvenli yedek etiket');

// ── 6) İlk maç rehberi (P1.1): yalnız gerçek adımlarla tamamlanır ──
import { firstMatchPlan, seasonFocusCards } from '../src/data/careerFocus';
const careerBase = { jobSearch: undefined, onboarding: undefined, trainingFocus: undefined } as any;
const fresh = firstMatchPlan({ career: careerBase, leagueMatchesPlayed: 0 });
ok(fresh.visible && fresh.steps.length === 3 && fresh.doneCount === 0, 'İlk maç öncesi rehber görünür, hiçbir adım kendiliğinden tamam değil');
const half = firstMatchPlan({ career: { ...careerBase, onboarding: { squadReviewed: true }, trainingFocus: { area: 'Teknik', intensity: 'normal', sinceDay: 1 } } as any, leagueMatchesPlayed: 0 });
ok(half.doneCount === 2 && half.steps.find((x) => x.id === 'tactics')?.done === false, 'Kadro ve antrenman adımları ayrı ayrı işaretlenir; taktik açılmadıkça tamam değil');
ok(!firstMatchPlan({ career: { ...careerBase, onboarding: { dismissed: true } } as any, leagueMatchesPlayed: 0 }).visible, 'Rehber kapatılınca görünmez');
ok(!firstMatchPlan({ career: careerBase, leagueMatchesPlayed: 1 }).visible, 'İlk lig maçından sonra görünmez');
ok(!firstMatchPlan({ career: { ...careerBase, jobSearch: { reason: 'x' } } as any, leagueMatchesPlayed: 0 }).visible, 'İşsizken görünmez');

const emptyFocus = { unavailablePlayers: 0, nextFixtureDaysLeft: null, nextOpponent: null, activeProject: null, academyDeadlineDaysLeft: null, boardGoal: null, rank: null };
ok(seasonFocusCards(emptyFocus).length === 0, 'Gerçek durum yoksa odak kartı üretilmez');
const warnWeek = seasonFocusCards({ ...emptyFocus, unavailablePlayers: 2, nextFixtureDaysLeft: 3, nextOpponent: 'Rakip' });
ok(warnWeek[0]?.id === 'week' && warnWeek[0].tone === 'warn' && warnWeek[0].body.includes('2 oyuncu'), 'Sakatlık/ceza bu hafta kartında öncelikli');
const fixtureWeek = seasonFocusCards({ ...emptyFocus, nextFixtureDaysLeft: 4, nextOpponent: 'Manisa' });
ok(fixtureWeek[0]?.body.includes('Manisa') && fixtureWeek[0].body.includes('4 gün'), 'Yakın maç bu hafta kartında rakip ve gün sayısıyla');
ok(seasonFocusCards({ ...emptyFocus, nextFixtureDaysLeft: 12 }).length === 0, 'Uzak maç için hafta kartı çıkmaz');
const full = seasonFocusCards({ unavailablePlayers: 1, nextFixtureDaysLeft: 2, nextOpponent: 'A', activeProject: { fromTo: 'Tesis 2→3', daysLeft: 9 }, academyDeadlineDaysLeft: 5, boardGoal: 'ilk 6', rank: 7 });
ok(full.length === 3 && full.map((c) => c.id).join(',') === 'week,month,season', 'En fazla üç kart; sıra hafta, ay, sezon');
ok(full[2].body.includes('ilk 6') && full[2].body.includes('7. sıra'), 'Sezon kartı hedef ve güncel sırayı gösterir');
ok(seasonFocusCards({ ...emptyFocus, academyDeadlineDaysLeft: 5 })[0]?.body.includes('5 gün'), 'Akademi süresi bu ay kartında');

const matchDayFocus = seasonFocusCards({ ...emptyFocus, nextFixtureDaysLeft: 0, nextOpponent: 'Manisa' });
ok(matchDayFocus[0]?.id === 'week' && matchDayFocus[0].body.includes('Manisa') && matchDayFocus[0].body.includes('bugün') && !matchDayFocus[0].body.includes('0 gün'), 'Maç gününde hafta kartı "bugün" diyor, "0 gün" demiyor');
// Maaş riski (P2.1): "Bu ay" slotunda, tek kartla
const wageOver = seasonFocusCards({ ...emptyFocus, wageRatioPct: 104.36 });
ok(wageOver.length === 1 && wageOver[0].id === 'month' && wageOver[0].tone === 'warn' && wageOver[0].body.includes('104,4'), 'Maaş tavanı aşımı bu ay kartında, ondalıklı yüzdeyle');
ok(seasonFocusCards({ ...emptyFocus, wageRatioPct: 95 })[0]?.body.includes('%95'), 'Tavana yakın maaş (>90) bu ay kartında görünür');
ok(seasonFocusCards({ ...emptyFocus, wageRatioPct: 80 }).length === 0, 'Maaş oranı 90 altındayken kart çıkmaz');
ok(seasonFocusCards({ ...emptyFocus, wageRatioPct: null }).length === 0, 'Maaş tavanı yoksa (null) kart çıkmaz');
const wageVsProject = seasonFocusCards({ ...emptyFocus, wageRatioPct: 95, activeProject: { fromTo: 'Tesis 1→2', daysLeft: 6 } });
ok(wageVsProject.length === 1 && wageVsProject[0].body.includes('tesis projesi'), 'Yakın maaş riski, tesis projesiyle aynı slotta projeye yer bırakır');
const wageOverVsProject = seasonFocusCards({ ...emptyFocus, wageRatioPct: 101, activeProject: { fromTo: 'Tesis 1→2', daysLeft: 6 } });
ok(wageOverVsProject[0]?.body.includes('tavanının') && wageOverVsProject.length === 1, 'Tavan aşımı, tesis projesinden önce gelir');
const wageAll = seasonFocusCards({ unavailablePlayers: 1, nextFixtureDaysLeft: 2, nextOpponent: 'A', activeProject: { fromTo: 'Tesis 2→3', daysLeft: 9 }, academyDeadlineDaysLeft: 5, boardGoal: 'ilk 6', rank: 7, wageRatioPct: 110 });
ok(wageAll.length === 3 && wageAll.map((c) => c.id).join(',') === 'week,month,season', 'Maaş kartı eklenince de en fazla üç kart, sıra korunur');

console.log(checks.join('\n'));
console.log(`\n${checks.filter((c) => c.startsWith('✅')).length}/${checks.length} kontrol PASS`);

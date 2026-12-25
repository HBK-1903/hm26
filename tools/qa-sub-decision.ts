// Oyuncu Değişikliği Karar Masası — saf görünüm yardımcıları (src/components/match/subDecision.ts).
// Gerçek bir motor oturumunun kadrosu, yedekleri, istatistikleri ve önerisi kullanılır; sakat/sarı kartlı
// durumlar yalnız yardımcıya verilen kopyalarda kurulur. Motor durumu, komut günlüğü ve kayıt değişmez.
import { readFileSync } from 'node:fs';
import { MatchSession } from '../src/engine/session';
import type { LiveMatchCheckpoint } from '../src/engine/liveCheckpoint';
import type { SimulationInput } from '../src/engine/core/simulationInput';
import type { LineupSlot } from '../src/engine/profiles';
import type { Player } from '../src/types';
import {
  REPEAT_TAP_MS, REPEAT_TAP_RADIUS, benchCardModel, benchFitCounts, benchSuggestionMark, fitnessBand, fitnessPercent, formatProfileDelta,
  initialSubSelection, injuredPreselectId, isRepeatTap, isSuggestedPair, liveMatchRating, pitchCardModel, pitchSuggestionMark,
  resolveSuggestion, subFit, subFitExplanation, subSummaryModel, subSummarySentence, subTimingNote, tapOrigin,
} from '../src/components/match/subDecision';

let passed = 0, failed = 0;
const check = (name: string, ok: unknown, detail = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ` | ${detail}` : ''}`); };

const fixture = JSON.parse(readFileSync('tools/fixtures/legacy-live-match-flow-v7-risk-sub.json', 'utf8')) as { checkpoint: LiveMatchCheckpoint };
const input: SimulationInput = { ...fixture.checkpoint.input, ruleset: 'match-flow-v8', riskIds: [] };
const side = input.userSide!;
const session = new MatchSession(input);
for (let i = 0; i < 12 && !session.done; i++) session.step();
const slots = session.getSlots(side), bench = session.getBench(side), rows = session.getStats().playerRows;
const commandsBefore = session.getCommandLog().length, hashBefore = session.getCommandLogHash();
const none = new Set<string>();
const outfield = slots.filter((slot) => slot.slotGroup !== 'GK' && !slot.sentOff);
const A = outfield[0], B = outfield[1];
const natural = bench.find((player) => player.group === A.slotGroup);
const close = bench.find((player) => player.group !== A.slotGroup && player.secondary.includes(A.slotGroup));
const unfit = bench.find((player) => player.group !== A.slotGroup && !player.secondary.includes(A.slotGroup));
const slot = (base: LineupSlot, patch: Partial<LineupSlot>): LineupSlot => ({ ...base, ...patch });
const player = (base: Player, patch: Partial<Player>): Player => ({ ...base, ...patch });

// Karne sekmesindeki playerRating ile aynı formül: aynı girdide aynı sayı.
{
  const karne = (s: LineupSlot) => {
    const raw = (rows[s.player.id]?.rating ?? 6.2) - (s.liveFitness < 40 ? 0.45 : s.liveFitness < 55 ? 0.2 : 0) - (s.yellows ? 0.15 : 0);
    return Math.max(5, Math.min(10, Math.round(raw * 10) / 10));
  };
  const variants = [A, slot(A, { liveFitness: 54.9 }), slot(A, { liveFitness: 39.9 }), slot(A, { yellows: 1 }), slot(A, { liveFitness: 30, yellows: 1 })];
  const base = rows[A.player.id]?.rating ?? 6.2, round1 = (value: number) => Math.round(value * 10) / 10;
  check('Canlı maç notu: kondisyon <55 için −0.2, <40 için −0.45, sarı kart için −0.15 uygulanır', variants.every((s) => liveMatchRating(s, rows) === karne(s))
    && liveMatchRating(slot(A, { liveFitness: 80, yellows: 0 }), rows) === round1(base) && liveMatchRating(slot(A, { liveFitness: 54.9, yellows: 0 }), rows) === round1(base - 0.2)
    && liveMatchRating(slot(A, { liveFitness: 39.9, yellows: 0 }), rows) === round1(base - 0.45) && liveMatchRating(slot(A, { liveFitness: 80, yellows: 1 }), rows) === round1(base - 0.15),
    variants.map((s) => liveMatchRating(s, rows)).join(' / '));
  const liveMatch = readFileSync('src/screens/LiveMatch.tsx', 'utf8');
  check('Karne sekmesi aynı yardımcıyı kullanır: iki ayrı maç notu hesabı yok', /const playerRating = \(slot: any\) => liveMatchRating\(slot, liveStats\.playerRows\);/.test(liveMatch) && !/row\?\.rating \?\? 6\.2/.test(liveMatch));
  const ghost = slot(A, { player: player(A.player, { id: 'kayitsiz-oyuncu' }) });
  check('Kaydı olmayan oyuncu 6.2 taban notunu alır; not 5–10 aralığında kalır', liveMatchRating(ghost, rows) === 6.2 && liveMatchRating(ghost, undefined) === 6.2
    && liveMatchRating(A, { [A.player.id]: { ...rows[A.player.id], rating: 1 } }) === 5 && liveMatchRating(A, { [A.player.id]: { ...rows[A.player.id], rating: 14 } }) === 10);
  check('Kondisyon yüzdesi 0–100 tam sayıdır; bant eşikleri 55 ve 70', fitnessPercent(87.6) === 88 && fitnessPercent(-4) === 0 && fitnessPercent(140) === 100 && fitnessPercent(Number.NaN) === 0
    && fitnessBand(54.9) === 'low' && fitnessBand(55) === 'mid' && fitnessBand(69.9) === 'mid' && fitnessBand(70) === 'ok');
}

// Mevki uyumu: doğal / kayıtlı yakın / uyumsuz; sözlü gerekçe görev adını içerir.
{
  check('Gerçek yedeklerde Doğal, Yakın ve Uyumsuz ayrımı motorun ölçütüyle aynıdır', (!natural || subFit(natural, A.slotGroup) === 'Doğal') && (!close || subFit(close, A.slotGroup) === 'Yakın') && (!unfit || subFit(unfit, A.slotGroup) === 'Uyumsuz') && !!(natural || close) && !!unfit,
    `doğal=${natural?.name ?? '—'} yakın=${close?.name ?? '—'} uyumsuz=${unfit?.name ?? '—'}`);
  const other = A.slotGroup === 'ST' ? 'CB' : 'ST';
  check('Üç uyum durumu da kurulan oyuncularla ayrışır', subFit(player(bench[0], { group: A.slotGroup, secondary: [] }), A.slotGroup) === 'Doğal'
    && subFit(player(bench[0], { group: other, secondary: [A.slotGroup] }), A.slotGroup) === 'Yakın' && subFit(player(bench[0], { group: other, secondary: [] }), A.slotGroup) === 'Uyumsuz');
  check('Uyum açıklaması renge bağlı değildir: görev adını ve durumu söyler', subFitExplanation('Doğal', 'CB') === 'Stoper doğal mevkisi' && subFitExplanation('Yakın', 'WG') === 'Kanat kayıtlı yakın mevkisi' && subFitExplanation('Uyumsuz', 'GK') === 'Kaleci doğal ya da yakın mevkisi değil');
  const legacy = player(bench[0], { secondary: undefined as unknown as Player['secondary'] });
  check('Eski kayıtta yakın mevki listesi yoksa hata vermez; doğal değilse Uyumsuz der', subFit(legacy, legacy.group) === 'Doğal' && subFit(legacy, legacy.group === 'ST' ? 'CB' : 'ST') === 'Uyumsuz');
}

// Öneri çözümü ve kart işaretleri: yalnız motorun verdiği çift işaretlenir.
const engineSuggestion = session.getSubstitutionSuggestion(side);
const incomingForA = close ?? natural!;
const decision = engineSuggestion ?? { outId: A.player.id, inId: incomingForA.id, score: 1, reason: 'quality' as const, attackChange: 0.6, defenceChange: -0.25, effectiveChange: 0.4 };
const resolved = resolveSuggestion(decision, slots, bench, []);
{
  check('Motorun önerdiği çift sahada ve yedekte bulunur', !!resolved && resolved.out.player.id === decision.outId && resolved.incoming.id === decision.inId, engineSuggestion ? 'gerçek motor önerisi' : 'motor öneri vermedi; aynı biçimde elle kurulan karar');
  check('Öneri yoksa ya da iki uçtan biri sıradaysa hiçbir kart işaretlenmez', resolveSuggestion(null, slots, bench, []) === null && resolveSuggestion(undefined, slots, bench, []) === null
    && resolveSuggestion(decision, slots, bench, [{ outId: decision.outId, inId: 'baska' }]) === null && resolveSuggestion(decision, slots, bench, [{ outId: 'baska', inId: decision.inId }]) === null
    && resolveSuggestion({ ...decision, outId: 'sahada-yok' }, slots, bench, []) === null && resolveSuggestion({ ...decision, inId: 'yedekte-yok' }, slots, bench, []) === null);
  const sentOff = slots.map((s) => s.player.id === decision.outId ? slot(s, { sentOff: true }) : s);
  check('Oyundan atılan oyuncu için öneri gösterilmez', resolveSuggestion(decision, sentOff, bench, []) === null);
  const outId = resolved!.out.player.id, inId = resolved!.incoming.id;
  const otherOut = outfield.find((s) => s.player.id !== outId)!.player.id, otherIn = bench.find((p) => p.id !== inId)!.id;
  const empty = { outId: null, inId: null }, linked = { outId, inId };
  const pitchEmpty = pitchSuggestionMark(outId, resolved, empty), benchEmpty = benchSuggestionMark(inId, resolved, empty);
  check('Seçim yokken önerilen iki kart ÖNERİLEN işaretlidir; diğer kartlar işaretsizdir', pitchEmpty.kind === 'suggested' && !pitchEmpty.linked && !pitchEmpty.secondary && benchEmpty.kind === 'suggested' && !benchEmpty.linked
    && pitchSuggestionMark(otherOut, resolved, empty).kind === 'none' && benchSuggestionMark(otherIn, resolved, empty).kind === 'none' && pitchSuggestionMark(outId, null, linked).kind === 'none' && benchSuggestionMark(inId, null, linked).kind === 'none');
  const pitchLinked = pitchSuggestionMark(outId, resolved, linked), benchLinked = benchSuggestionMark(inId, resolved, linked);
  check('Önerilen çift seçiliyken iki kart da bağlı (linked) işaretlenir', isSuggestedPair(resolved, linked) && pitchLinked.kind === 'suggested' && pitchLinked.linked && benchLinked.kind === 'suggested' && benchLinked.linked);
  const moved = { outId: otherOut, inId };
  const pitchMoved = pitchSuggestionMark(outId, resolved, moved), benchMoved = benchSuggestionMark(inId, resolved, moved);
  check('Başka bir saha oyuncusu seçilince öneri ikincilleşir ve yedek kartı "X içindi" der', !isSuggestedPair(resolved, moved) && pitchMoved.kind === 'suggested' && pitchMoved.secondary && !pitchMoved.linked
    && benchMoved.kind === 'stale' && benchMoved.forName === resolved!.out.player.name);
  const manualIn = { outId, inId: otherIn };
  const benchManual = benchSuggestionMark(inId, resolved, manualIn);
  check('Önerilen çıkış + başka yedek: önerilen yedek işaretini korur ama çift bağlı sayılmaz', !isSuggestedPair(resolved, manualIn) && benchManual.kind === 'suggested' && !benchManual.linked && pitchSuggestionMark(outId, resolved, manualIn).kind === 'suggested');
}

// Açılış seçimi: bant çifti, sakatlık yalnız sakat oyuncuyu seçer; sıradan açılış boştur.
{
  const base = { preselectSuggestion: false, canSubstitute: true, suggestion: resolved, preselectOutId: null, slots, pending: [] as { outId: string; inId: string }[] };
  const plain = initialSubSelection(base);
  check('Sıradan açılışta kimse seçili gelmez', plain.outId === null && plain.inId === null);
  const band = initialSubSelection({ ...base, preselectSuggestion: true });
  check('Bant açılışı önerilen çifti seçer; değişiklik mümkün değilse ya da öneri yoksa seçmez', band.outId === resolved!.out.player.id && band.inId === resolved!.incoming.id
    && initialSubSelection({ ...base, preselectSuggestion: true, canSubstitute: false }).outId === null && initialSubSelection({ ...base, preselectSuggestion: true, suggestion: null }).inId === null);
  const injuredSlots = slots.map((s) => s.player.id === B.player.id ? slot(s, { injured: true }) : s);
  const injury = initialSubSelection({ ...base, slots: injuredSlots, preselectOutId: B.player.id });
  check('Sakatlık açılışı yalnız sakat oyuncuyu seçer; yedek seçilmez', injury.outId === B.player.id && injury.inId === null);
  check('Kimlik yoksa, oyuncu sahada değilse, sakat değilse, atılmışsa ya da sıradaysa ön-seçim yapılmaz', injuredPreselectId(undefined, injuredSlots, []) === null && injuredPreselectId('', injuredSlots, []) === null
    && injuredPreselectId('sahada-yok', injuredSlots, []) === null && injuredPreselectId(B.player.id, slots, []) === null
    && injuredPreselectId(B.player.id, injuredSlots.map((s) => s.player.id === B.player.id ? slot(s, { sentOff: true }) : s), []) === null
    && injuredPreselectId(B.player.id, injuredSlots, [{ outId: B.player.id, inId: bench[0].id }]) === null && injuredPreselectId(B.player.id, injuredSlots, []) === B.player.id);
  const both = initialSubSelection({ ...base, preselectSuggestion: true, slots: injuredSlots, preselectOutId: B.player.id });
  check('Bant ve sakatlık birlikteyse bant çifti önceliklidir (tek açılış kuralı)', both.outId === resolved!.out.player.id && both.inId === resolved!.incoming.id);
}

// Kart modelleri: her alan mevcut oyun verisinden gelir.
{
  const index = slots.indexOf(A);
  const card = pitchCardModel(A, index, rows, []);
  check('Saha kartı: forma no, ad, görev, canlı maç notu ve kondisyon doğru oyuncudan gelir', card.id === A.player.id && card.name === A.player.name && card.shirt === (A.player.kitNumber ?? index + 1)
    && card.rating === liveMatchRating(A, rows).toFixed(1) && card.fitness === Math.round(A.liveFitness) && card.band === fitnessBand(A.liveFitness) && !card.queued && !card.injured && card.yellow === A.yellows > 0,
    `#${card.shirt} ${card.name} · ${card.roleLabel} · ${card.rating} · %${card.fitness}`);
  const numbered = pitchCardModel(slot(A, { player: player(A.player, { kitNumber: 77 }) }), index, rows, []);
  const flagged = pitchCardModel(slot(A, { injured: true, yellows: 1 }), index, rows, [{ outId: A.player.id, inId: bench[0].id }]);
  check('Saha kartı: kayıtlı forma numarası önceliklidir; sakat, sarı kart ve sırada durumları işaretlenir', numbered.shirt === 77 && flagged.injured && flagged.yellow && flagged.queued && !flagged.red && pitchCardModel(slot(A, { sentOff: true }), index, rows, []).red);
  const moved = pitchCardModel(slot(A, { slotGroup: A.player.group === 'ST' ? 'WG' : 'ST' }), index, rows, []);
  check('Saha kartı: maç görevi doğal mevkiden farklıysa ikisi de verilir', card.naturalDiffers === (A.player.group !== A.slotGroup) && moved.naturalDiffers && moved.roleLabel !== moved.naturalLabel);
  const p = incomingForA;
  const idle = benchCardModel(p, null, none, 'match-flow-v8', []);
  const paired = benchCardModel(p, A, none, 'match-flow-v8', []);
  check('Yedek kartı: GEN, giriş kondisyonu, form ve maç ritmi oyuncunun kendi verisidir; uyum yalnız çıkış seçiliyken hesaplanır', idle.gen === p.ratings.gen && idle.entryFitness === Math.round(p.fitness) && idle.form === Math.round(p.form) && idle.sharpness === Math.round(p.sharpness)
    && idle.fit === null && idle.fitExplanation === null && idle.roleLabel === null && paired.fit === subFit(p, A.slotGroup) && !!paired.fitExplanation && !!paired.roleLabel && !idle.needleApproved && !idle.riskLimit,
    `${p.name} · GEN ${idle.gen} · %${idle.entryFitness} · ${paired.fit}`);
  const hurt = player(p, { injuredDays: 6, fitness: 92 });
  const risk = new Set([p.id]);
  const v8 = benchCardModel(hurt, A, risk, 'match-flow-v8', []), v7 = benchCardModel(hurt, A, risk, 'match-flow-v7', []), unapproved = benchCardModel(hurt, A, none, 'match-flow-v8', []);
  check('İğne onaylı sakat yedek: v8 kuralında giriş kondisyonu %50 ile sınırlanır, eski kuralda değişmez', v8.needleApproved && v8.riskLimit && v8.entryFitness === 50 && v8.band === 'low' && v7.needleApproved && !v7.riskLimit && v7.entryFitness === 92 && !unapproved.needleApproved && unapproved.entryFitness === 92);
  check('Sıradaki yedek işaretlenir; forma numarası yoksa uydurulmaz', benchCardModel(p, A, none, 'match-flow-v8', [{ outId: 'x', inId: p.id }]).queued && benchCardModel(player(p, { kitNumber: undefined }), A, none, 'match-flow-v8', []).shirt === null && benchCardModel(player(p, { kitNumber: 17 }), A, none, 'match-flow-v8', []).shirt === 17);
  const cards = bench.map((b) => benchCardModel(b, A, none, 'match-flow-v8', bench[0] ? [{ outId: 'x', inId: bench[0].id }] : []));
  const counts = benchFitCounts(cards);
  check('Uyum sayımı yedek sırasını ve sayısını değiştirmez; sıradaki yedek sayılmaz', cards.map((c) => c.id).join() === bench.map((b) => b.id).join() && counts['Doğal'] + counts['Yakın'] + counts['Uyumsuz'] === bench.length - 1,
    `${counts['Doğal']} doğal · ${counts['Yakın']} yakın · ${counts['Uyumsuz']} uyumsuz`);
}

// Özet: değerler doğru oyuncudan gelir; tahmin yalnız motorun gerçek öneri çiftinde görünür.
{
  const shared = { slots, bench, playerRows: rows, riskIds: none, ruleset: 'match-flow-v8' as const, pending: [], suggestion: resolved };
  const outId = resolved!.out.player.id, inId = resolved!.incoming.id;
  const empty = subSummaryModel({ ...shared, pair: { outId: null, inId: null } });
  check('Boş özet tek durumdur: oyuncu ve tahmin yok', empty.state === 'empty' && !empty.out && !empty.incoming && !empty.estimate && subSummarySentence(empty) === '');
  const onlyOut = subSummaryModel({ ...shared, pair: { outId, inId: null } }), onlyIn = subSummaryModel({ ...shared, pair: { outId: null, inId } });
  check('Tek taraflı seçimde tahmin gösterilmez; yalnız yedek seçiliyken uyum hesaplanmaz', onlyOut.state === 'out' && !onlyOut.estimate && onlyIn.state === 'in' && !onlyIn.estimate && onlyIn.incoming?.fit === null);
  const pair = subSummaryModel({ ...shared, pair: { outId, inId } });
  const outSlot = slots.find((s) => s.player.id === outId)!, inPlayer = bench.find((b) => b.id === inId)!;
  check('Öneri çiftinde isim, maç notu, GEN ve kondisyon doğru oyunculardan gelir', pair.state === 'pair' && pair.suggestedPair && pair.out?.name === outSlot.player.name && pair.out.rating === liveMatchRating(outSlot, rows).toFixed(1) && pair.out.fitness === Math.round(outSlot.liveFitness)
    && pair.incoming?.name === inPlayer.name && pair.incoming.gen === inPlayer.ratings.gen && pair.incoming.entryFitness === Math.round(inPlayer.fitness) && pair.incoming.fit === subFit(inPlayer, outSlot.slotGroup),
    `${pair.out?.name} ${pair.out?.rating}/%${pair.out?.fitness} → ${pair.incoming?.name} GEN ${pair.incoming?.gen}/%${pair.incoming?.entryFitness}`);
  check('Tahmini takım profili yalnız motorun kararındaki sayıları biçimlendirir', pair.estimate?.attack === formatProfileDelta(decision.attackChange) && pair.estimate.defence === formatProfileDelta(decision.defenceChange)
    && formatProfileDelta(0.64) === '+0.6' && formatProfileDelta(-0.25) === '-0.3' && formatProfileDelta(0) === '+0.0', `hücum ${pair.estimate?.attack} · savunma ${pair.estimate?.defence}`);
  const otherIn = bench.find((b) => b.id !== inId)!.id, otherOut = outfield.find((s) => s.player.id !== outId)!.player.id;
  const manual = [subSummaryModel({ ...shared, pair: { outId, inId: otherIn } }), subSummaryModel({ ...shared, pair: { outId: otherOut, inId } }), subSummaryModel({ ...shared, pair: { outId: otherOut, inId: otherIn } }), subSummaryModel({ ...shared, suggestion: null, pair: { outId, inId } })];
  check('Elle seçilen çiftte (ve öneri kapalıyken) hücum/savunma farkı üretilmez', manual.every((model) => model.state === 'pair' && !model.suggestedPair && model.estimate === null));
  const scorer = { ...rows, [outId]: { ...rows[outId], g: 1, a: 0, shots: 3 } };
  const facts = subSummaryModel({ ...shared, playerRows: scorer, pair: { outId, inId } });
  const quiet = subSummaryModel({ ...shared, playerRows: { ...rows, [outId]: { ...rows[outId], g: 0, a: 0, shots: 0 } }, pair: { outId, inId } });
  check('Maç katkısı yalnız motorun kaydettiği sıfırdan büyük sayılarla yazılır', facts.outFacts.join(' · ') === 'Gol 1 · Şut 3' && quiet.outFacts.length === 0);
  const sentence = subSummarySentence(pair);
  check('Ekran okuyucu cümlesi aynı modelden kurulur ve tahminin garanti olmadığını söyler', sentence.includes(pair.out!.name) && sentence.includes(pair.incoming!.name) && sentence.includes(`maç notu ${pair.out!.rating}`) && sentence.includes(`genel puan ${pair.incoming!.gen}`) && /garanti değildir/.test(sentence)
    && !/garanti/.test(subSummarySentence(manual[0])) && /henüz seçilmedi/.test(subSummarySentence(onlyOut)));
}

// Zamanlama notu ve tekrar dokunuş koruması.
{
  const ready = subTimingNote({ canSubstitute: true, subsLeft: 5, windowsLeft: 3, pendingCount: 0 }), stacked = subTimingNote({ canSubstitute: true, subsLeft: 4, windowsLeft: 3, pendingCount: 1 });
  check('Onay açıkken not, komutun hemen değil uygun ilk durakta uygulandığını söyler', ready.tone === 'ready' && /hemen uygulamaz/.test(ready.text) && /uygun ilk durakta/.test(ready.text) && stacked.tone === 'ready' && /sıradakilerle birlikte/.test(stacked.text));
  check('Onay kapalıyken neden kısa ve tek cümledir', subTimingNote({ canSubstitute: false, subsLeft: 0, windowsLeft: 2, pendingCount: 0 }).text === 'Değişiklik hakkı kalmadı; onay kapalı.'
    && subTimingNote({ canSubstitute: false, subsLeft: 0, windowsLeft: 2, pendingCount: 5 }).text === 'Kalan hakların tamamı sırada; yeni onay kapalı.'
    && subTimingNote({ canSubstitute: false, subsLeft: 2, windowsLeft: 0, pendingCount: 0 }).text === 'Değişiklik durağı kalmadı; onay kapalı.'
    && subTimingNote({ canSubstitute: false, subsLeft: 2, windowsLeft: 1, pendingCount: 0, unavailableNotice: 'Eski maç kuralları korunuyor' }).text === 'Onay şu an kapalı.');
  const tap = { detail: 1, clientX: 280, clientY: 750, timeStamp: 1000 };
  const origin = tapOrigin(tap);
  check('Aynı noktaya gelen hızlı ikinci dokunuş tekrar sayılır', !!origin && isRepeatTap({ ...tap, timeStamp: 1001 }, origin) && isRepeatTap({ detail: 1, clientX: 280 + REPEAT_TAP_RADIUS, clientY: 750, timeStamp: 1000 + REPEAT_TAP_MS - 1 }, origin));
  check('Uzak, geç ya da koordinatsız (klavye/yardımcı teknoloji) tıklama tekrar sayılmaz', !isRepeatTap({ detail: 1, clientX: 280 + REPEAT_TAP_RADIUS + 1, clientY: 750, timeStamp: 1010 }, origin) && !isRepeatTap({ ...tap, timeStamp: 1000 + REPEAT_TAP_MS }, origin)
    && !isRepeatTap({ ...tap, timeStamp: 990 }, origin) && !isRepeatTap({ detail: 0, clientX: 0, clientY: 0, timeStamp: 1001 }, origin) && !isRepeatTap({ ...tap, timeStamp: 1001 }, null) && tapOrigin({ detail: 0, clientX: 0, clientY: 0, timeStamp: 5 }) === null);
}

check('Yardımcılar yalnız okur: motor komut günlüğü ve kadro değişmez', session.getCommandLog().length === commandsBefore && session.getCommandLogHash() === hashBefore && session.getSlots(side).length === slots.length && session.getBench(side).length === bench.length);

console.log(`\nDEĞİŞİKLİK KARAR MASASI YARDIMCILARI: ${passed}/${passed + failed}`);
if (failed) process.exitCode = 1;

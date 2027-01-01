// Targeted checks for the pure visual helpers added by the visual revision (pitch token, route arrows).
import { pitchArrowHead, pitchCurveSamples, pitchFitnessBand, pitchInjuryPresentation, pitchRenderScale } from '../src/components/assets/pitchPresentation';

let passed = 0, failed = 0;
const check = (name: string, ok: boolean) => { ok ? passed++ : failed++; console.log(`${ok ? '✅' : '❌'} ${name}`); };

check('Kondisyon ≥80 yeşil (sağlıklı)', pitchFitnessBand(80) === 'healthy' && pitchFitnessBand(100) === 'healthy');
check('Kondisyon 60–79 sarı (dikkat)', pitchFitnessBand(79.9) === 'watch' && pitchFitnessBand(60) === 'watch');
check('Kondisyon <60 kırmızı (yorgun)', pitchFitnessBand(59.9) === 'tired' && pitchFitnessBand(0) === 'tired');
check('Eksik kondisyon yorgun sayılır, sağlıklı görünmez', pitchFitnessBand(Number.NaN) === 'tired');

check('Sakat oyuncu soluk ve rozetli çizilir', (() => { const r = pitchInjuryPresentation({ injured: true }); return r.drawn && r.badge && r.alpha < 1 && r.alpha > 0; })());
check('Sağlam oyuncu tam opaklıkta, rozetsiz', (() => { const r = pitchInjuryPresentation({ injured: false }); return r.drawn && !r.badge && r.alpha === 1; })());
check('Kırmızı çıkan oyuncu sahada çizilmez', !pitchInjuryPresentation({ sentOff: true }).drawn);

check('Retina ölçeği 1x ekranda 1 kalır', pitchRenderScale(1) === 1);
check('Retina ölçeği 2x ekranda 2 olur', pitchRenderScale(2) === 2);
check('Retina ölçeği üst sınırı 2 ile sınırlı', pitchRenderScale(3) === 2);
check('Geçersiz piksel oranı 1 sayılır', pitchRenderScale(Number.NaN) === 1 && pitchRenderScale(undefined) === 1 && pitchRenderScale(0.5) === 1);

const curve = pitchCurveSamples([{ x: 10, y: 10 }, { x: 60, y: 20 }, { x: 60, y: 80 }], 8, 0.1);
check('Eğri ilk ve son kayıtlı noktada biter', curve[0].x === 10 && curve[0].y === 10 && curve[curve.length - 1].x === 60 && curve[curve.length - 1].y === 80);
check('Eğri örnek sayısı segment*perSegment+1', curve.length === 2 * 8 + 1);
check('Tek nokta eğrisi değişmez', pitchCurveSamples([{ x: 1, y: 2 }]).length === 1);
const straight = pitchCurveSamples([{ x: 0, y: 0 }, { x: 100, y: 0 }], 4, 0);
check('bow=0 düz çizgidir', straight.every((p) => Math.abs(p.y) < 1e-9));

const arrow = pitchArrowHead({ x: 0, y: 0 }, { x: 10, y: 0 }, 2);
check('Ok ucu hedef noktadır', arrow.length === 3 && arrow[0].x === 10 && arrow[0].y === 0);
check('Ok arkası hedefin gerisindedir', arrow[1].x < 10 && arrow[2].x < 10);
check('Sıfır uzunlukta ok çizilmez', pitchArrowHead({ x: 3, y: 3 }, { x: 3, y: 3 }, 2).length === 0);

console.log(`\nGÖRSEL YARDIMCILAR: ${passed}/${passed + failed}`);
process.exit(failed ? 1 : 0);

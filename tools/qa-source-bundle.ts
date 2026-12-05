// HM26 — Statik QA yardımcıları: bölünmüş ekran dosyalarını tek metin olarak okur.
// Market ve LiveMatch alt bileşenlere ayrıldığında eski tek-dosya okumaları yanlış negatif veriyordu;
// bu liste ana dosyayla birlikte ayrılmış parçaları da kapsar. Eksik dosya okunurken hata verir.
import { readFileSync } from 'node:fs';

export const MARKET_SOURCES = [
  'screens/Market.tsx',
  'screens/market/MarketPlayerRow.tsx',
  'screens/market/MarketSideTabs.tsx',
  'screens/market/OfferFlow.tsx',
];

export const LIVE_MATCH_SOURCES = [
  'screens/LiveMatch.tsx',
  'components/match/LiveSubPicker.tsx',
  'components/match/LiveMatchCharts.tsx',
  'components/match/matchPositionDetails.ts',
];

export function readSourceBundle(files: string[]): string {
  return files.map((file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')).join('\n');
}

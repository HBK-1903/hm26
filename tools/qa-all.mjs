// HM26: sıralı tam regresyon otomasyonu. Build/core/stress/features ve her UI E2E'yi tek akışta çalıştırır.
// Kullanım: npm run qa:all
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { qaChildStatus, qaFailureAnnotation } from './qa-child-status.mjs';
import { checkQaPreviewBuild, readQaPreviewLogTail, startQaPreview, stopQaPreview } from './qa-preview.mjs';

const root = process.cwd();
const reportPath = `${root}/QA-AUTOMATION-LATEST.md`;
const rows = [];
let previewProcess = null;
let previewError = '';
// Preserve diagnostic content while avoiding trailing whitespace in generated Markdown.
const clean = (s = '') => s.replace(/\u001b\[[0-9;]*m/g, '').replace(/[\t ]+$/gm, '').trim();
const stamp = new Date().toISOString();

function run(name, command, args, timeout = 300_000, extraEnv = {}) {
  console.log(`\n${'='.repeat(74)}\n[QA ${rows.length + 1}] ${name}\n$ ${command} ${args.join(' ')}\n${'='.repeat(74)}`);
  const res = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, HM26_BASE_URL: 'http://localhost:4173', ...extraEnv } });
  const stdout = clean(res.stdout ?? '');
  const stderr = clean(res.stderr ?? '');
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  // A signal-terminated or timed-out child has no exit status; it must never
  // be reported as a successful QA stage.
  const { code, error } = qaChildStatus(res);
  // Önizleme sunucusu çalışıyorsa ve aşama başarısızsa, sunucunun son log satırları da rapora girer.
  const previewTail = code !== 0 && previewProcess ? readQaPreviewLogTail(root) : '';
  rows.push({ name, code, stdout, stderr: previewTail ? `${stderr}\n--- önizleme sunucusu logu (son satırlar) ---\n${previewTail}`.trim() : stderr, error });
  console.log(`[${code === 0 ? 'PASS' : 'FAIL'}] ${name} (exit ${code})`);
  return code === 0;
}

async function ensurePreview() {
  const origin = 'http://127.0.0.1:4173';
  let checked = await checkQaPreviewBuild(root, origin);
  if (checked.ok) { console.log('\n[QA] Mevcut :4173 preview index ve service worker güncel dist ile aynı.'); return true; }
  // Never silently test a different app/build already occupying the port.
  if (checked.reachable) { previewError = checked.reason; console.error(`\n[QA] Mevcut :4173 preview uyumsuz: ${checked.reason}`); return false; }
  previewProcess = startQaPreview(root);
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    checked = await checkQaPreviewBuild(root, origin, 1000);
    if (checked.ok) { console.log('\n[QA] Preview :4173 başlatıldı; index ve service worker güncel dist ile aynı.'); return true; }
    if (checked.reachable) { previewError = checked.reason; console.error(`\n[QA] Preview uyumsuz: ${checked.reason}`); return false; }
  }
  previewError = checked.reason;
  return false;
}

try {
  if (!existsSync(`${root}/node_modules/.bin/tsc`)) run('Install locked dependencies', 'npm', ['ci'], 300_000);
  run('QA runner exit, signal and timeout handling', process.execPath, ['tools/qa-child-status.test.mjs'], 60_000);
  run('Browser save readiness handles delay and stale data', process.execPath, ['tools/qa-browser-save.test.mjs'], 60_000);
  const buildReady = run('Production build + TypeScript + offline manifest', 'npm', ['run', 'build'], 300_000);
  if (buildReady) run('Bundle budget: cold-start JS/CSS, entry, lazy Phaser and Wizard split', 'npm', ['run', 'qa:bundle-budget'], 60_000);
  run('QA preview server startup and cleanup', process.execPath, ['tools/qa-preview.test.mjs'], 60_000);
  run('PWA headers, manifest, icons and update lifecycle', 'npm', ['run', 'qa:pwa'], 120_000);
  run('Content-derived service-worker build identity', 'npm', ['run', 'qa:sw-manifest'], 60_000);
  run('Save integrity, legacy migration and transaction conflicts (jsdom)', 'npm', ['run', 'qa:save-integrity'], 120_000);
  run('Career continuity, recovery, training and match health (jsdom)', 'npm', ['run', 'qa:career-continuity'], 180_000);
  run('Club investment, stadium income and jobless continuity (jsdom)', 'npm', ['run', 'qa:club-continuity'], 180_000);
  run('Squad planning, recommendation evidence and ownership (jsdom)', 'npm', ['run', 'qa:squad-planning'], 180_000);
  run('Support staff presentation: read-only squad section and live strip (no save or engine coupling)', 'npm', ['run', 'qa:staff-presentation'], 120_000);
  run('Career opportunities, confirmation and recorded timeline (jsdom)', 'npm', ['run', 'qa:career-opportunities'], 180_000);
  run('Manager trophy evidence across dismissal and club moves (jsdom)', 'npm', ['run', 'qa:trophy-evidence'], 180_000);
  run('Domestic cup progression, final and legacy recovery (jsdom)', 'npm', ['run', 'qa:domestic-cup'], 180_000);
  run('Loan ownership and original wage across season and reload (jsdom)', 'npm', ['run', 'qa:loan-continuity'], 180_000);
  run('Transfer, swap, sale, renewal and wage-cap consistency (jsdom)', 'npm', ['run', 'qa:transfer-consistency'], 180_000);
  run('Free agents, youth and roster continuity over seasons (jsdom)', 'npm', ['run', 'qa:player-season-continuity'], 180_000);
  run('Budget precision and batched academy/finance transactions (jsdom)', 'npm', ['run', 'qa:economy-precision'], 180_000);
  run('Club economy ceilings, cash flow and bounded opening projections', 'npm', ['run', 'qa:club-economy'], 180_000);
  run('Legacy cash, FFP and promotion/relegation club economy (jsdom)', 'npm', ['run', 'qa:club-economy:continuity'], 180_000);
  run('League wage balance and pre-change generation baselines', 'npm', ['run', 'qa:wage-balance'], 180_000);
  run('Legacy wages, unsigned candidate quotes and promotion continuity (jsdom)', 'npm', ['run', 'qa:wage-continuity'], 180_000);
  run('Versioned tactics, legacy replay and paired samples', 'npm', ['run', 'qa:tactics-v2'], 180_000);
  run('Substitution AI, decisions and versioned replay', 'npm', ['run', 'qa:ai-manager'], 180_000);
  run('Substitution queues, injury fitness and historical replay', 'npm', ['run', 'qa:substitution-continuity'], 180_000);
  run('Substitution decision desk view models (suggestion marks, position fit, summary, repeat-tap guard)', 'npm', ['run', 'qa:sub-decision'], 60_000);
  run('Substitution AI paired sample and legal decisions', 'npm', ['run', 'qa:ai-manager:sample'], 180_000);
  run('Cross-stage confirmation and repeated gesture guard (jsdom)', 'npm', ['run', 'qa:cinematic:guard'], 60_000);
  run('Project-local security skill installation checks (not an audit)', 'npm', ['run', 'qa:security-skill'], 60_000);
  run('Security skill finding and coverage validator unit tests (not an audit)', 'npm', ['run', 'qa:security-skill:validators'], 60_000);
  run('Agency development role installation checks (not independent agents)', 'npm', ['run', 'qa:agency-roles'], 60_000);
  run('Backup reminder rules: threshold, season change and shown-once marker', 'npm', ['run', 'qa:backup-reminder'], 60_000);
  run('First match plan summary from real squad and plan data', 'npm', ['run', 'qa:first-plan-summary'], 60_000);
  run('First match plan tactic undo rules (day, league match, job search)', 'npm', ['run', 'qa:tactic-undo'], 60_000);

  const core = [
    ['Core integrity / serialization QA (11 tests)', ['tsx', 'tools/qa.ts']],
    ['Save-slot season metadata and legacy compatibility QA', ['tsx', 'tools/qa-save-metadata.ts']],
    ['Stress and broad feature QA (37 tests)', ['tsx', 'tools/qa-extended.ts']],
    ['Goalkeeper/stat consistency QA', ['tsx', 'tools/qa8-faza.ts']],
    ['Assets and brand manifest QA', ['tsx', 'tools/qa9-logopack.ts']],
    ['Live engine parity (300 matches)', ['tsx', 'tools/parity.ts']],
    ['Quick-match score/event consistency (KZP patch regression)', ['tsx', 'tools/qa-match-core-challenge-score.ts']],
    ['Match insight evidence QA (60 deterministic results)', ['tsx', 'tools/qa-match-core-evidence-insights.ts']],
    ['League/cup balance simulation (4,000 matches)', ['tsx', 'tools/masssim.ts']],
    ['Medical, protest, penalty, shout and telemetry QA', ['tsx', 'tools/qa-features-v099.ts']],
    ['Pitch Wave 1 geometry and goal-line clearance QA (6 checks)', ['tsx', 'tools/qa-pitch-v0912.ts']],
    ['Pitch formation, team colors and motion cadence', ['tsx', 'tools/qa-pitch-motion.ts']],
    ['Transient possession trace, cue matching and replay', ['tsx', 'tools/qa-possession-animation.ts']],
    ['Twenty-four pre-animation deterministic match baselines', ['tsx', 'tools/qa-possession-baseline.ts']],
    ['Live engine projection and speed parity', ['tsx', 'tools/qa-live-projection-wave10.ts']],
    ['Shared UI notification timing', ['tsx', 'tools/qa-ui-smoothness.tsx']],
    ['New career advanced world settings', ['tsx', 'tools/qa-career-world.tsx']],
    ['Stadium arrival choreography and timeline', ['tsx', 'tools/qa-arrival-timeline.ts']],
    ['Match walkout choreography and timeline', ['tsx', 'tools/qa-match-walkout.ts']],
    ['Live match scenes, evidence and stadium identity', ['tsx', 'tools/qa-live-moments.ts']],
    ['Recorded highlight route interpolation', ['tsx', 'tools/qa-highlight-motion.ts']],
    ['Match presentation phase 1: recorded shot and replay facts', ['tsx', 'tools/qa-match-presentation-phase1.ts']],
    ['Written match commentary, score context and replay', ['tsx', 'tools/qa-match-commentary.ts']],
    ['Match presentation phase 2: ordered broadcast and recovery', ['tsx', 'tools/qa-match-presentation-phase2.ts']],
    ['Transfer presentation rules, voices and local artwork', ['tsx', 'tools/qa-transfer-scene.ts']],
    ['Written transfer dialogue, context and recordings', ['tsx', 'tools/qa-transfer-written.ts']],
    ['Offline crowd audio graph, controls and lifecycle', ['tsx', 'tools/qa-atmosphere-audio.ts']],
    ['Newsroom saved-evidence regression', ['tsx', 'tools/qa-newsroom-wave13.ts']],
    ['Market refresh, shortlist and press-room links', ['tsx', 'tools/qa-market-improvements.ts']],
    ['Live moment animation principles: timing, easing, vertical ball, shot close-up camera, full-time discs, sub-desk focus', ['tsx', 'tools/qa-animation-principles.ts']],
  ];
  for (const [name, args] of core) run(name, 'npx', ['--yes', ...args], name.includes('simulation') ? 300_000 : 180_000);

  // Feature-specific suites that used to be runnable only individually.
  // Include the remaining named QA scripts as well as their UI counterparts;
  // a full run must not silently omit the older data-level regressions.
  const focused = [
    ['Wave 0: corrections and club history', 'qa:wave0'],
    ['Wave 1: player analytics', 'qa:wave1'],
    ['Wave 2: tactical familiarity', 'qa:wave2'],
    ['Wave 3: squad and rotation', 'qa:wave3'],
    ['Wave 4: cohesion and match samples', 'qa:wave4'],
    ['Wave 5: match-day decisions', 'qa:wave5'],
    ['Wave 6: team statistics', 'qa:wave6'],
    ['Wave 7: supporter atmosphere', 'qa:wave7'],
    ['Match and career analytics', 'qa:analytics'],
    ['Scout and press-profile data', 'qa:scout'],
    ['Match preparation and league analytics data', 'qa:cwave'],
    ['Match finish stress and seed invariants', 'qa:match-finish:stress'],
    ['Paper theme and offline UI contracts', 'qa:ui:wave9'],
    ['MatchCore event/reducer contracts', 'qa:match-core'],
    ['Production simulation isolation, legacy adapter and replay', 'qa:production-core'],
    ['MatchCore state and deterministic input', 'qa:match-core:wave2'],
    ['MatchCore live/instant and replay parity', 'qa:match-core:wave3'],
    ['Live-match checkpoint, decisions and deterministic replay', 'qa:live:checkpoint'],
    ['MatchCore shot and VAR consistency', 'qa:match-core:wave4'],
    ['MatchCore time, fatigue and player minutes', 'qa:match-core:wave5'],
    ['MatchCore injuries and substitutions', 'qa:match-core:wave6'],
    ['MatchCore referees and set pieces', 'qa:match-core:wave7'],
    ['MatchCore tactics and AI decisions', 'qa:match-core:wave8'],
    ['Versioned possession rules, historical golden replays and v4 causality', 'qa:match-rules:phase3'],
    ['Versioned possession rules and paired press/balance samples', 'qa:match-rules:phase3:balance'],
    ['Match flow v5–v8: event causality, checkpoint and observations', 'qa:match-flow:v5'],
    ['Versioned goalkeeper availability, attribution and replay (v7)', 'qa:keeper:v7'],
    ['Match flow v5/v6: paired balance and tactical trade-offs', 'qa:match-flow:v5:balance'],
    ['Goal pace, randomness and causal score calibration (6,480 matches)', 'qa:goal-calibration'],
    ['League and favorite balance simulation (10,000 matches)', 'qa:match-core:wave8:balance'],
    ['Challenge balance simulation (15,000 matches)', 'qa:match-core:challenge-balance'],
    ['Transfer negotiation and resale clauses', 'qa:transfer:wave11'],
    ['Academy recruitment and limits', 'qa:academy:wave12'],
    ['Club culture and financial decisions', 'qa:culture:wave14'],
    ['Board budget approval, refusal, limits and durable save', 'qa:board-budget'],
    ['International competition progression', 'qa:international:wave15'],
    ['AI appearances, score fingerprint, ratings and legacy saves', 'qa:ai-appearances'],
    ['Classic interviews and outcomes', 'qa:interview'],
    ['GameProvider played-fixture and durable save', 'qa:store-fixture'],
  ];
  for (const [name, script] of focused) run(name, 'npm', ['run', script], name.includes('simulation') ? 300_000 : 180_000);

  run('Transfer negotiation and save integration (jsdom)', 'npm', ['run', 'qa:transfer:scene:ui'], 180_000);
  run('Sale negotiation, settlement and save integration (jsdom)', 'npm', ['run', 'qa:sale:ui'], 180_000);
  run('Generated incoming offers, empty buyer pool and sale (jsdom)', 'npm', ['run', 'qa:incoming-offers'], 180_000);
  run('Market potential, rotation, match plan and legacy saves (jsdom)', 'npm', ['run', 'qa:market-squad:ui'], 180_000);
  run('Contract renewal and recorded match highlights (jsdom)', 'npm', ['run', 'qa:renewal-highlights:ui'], 180_000);
  run('Live reactions, player comparison and weekly paper (jsdom)', 'npm', ['run', 'qa:atmosphere-paper:ui'], 180_000);
  run('Match arrival, award, training and career story (jsdom)', 'npm', ['run', 'qa:career-scenes:ui'], 180_000);
  run('Optional match broadcast, selected lineup and walkout (jsdom)', 'npm', ['run', 'qa:match-broadcast'], 180_000);
  run('Newsroom and fan atmosphere regression (jsdom)', 'npm', ['run', 'qa:wave7:ui'], 180_000);
  run('Tactics editor regression (jsdom)', 'npm', ['run', 'qa:wave2:ui'], 180_000);
  run('Squad rotation and health regression (jsdom)', 'npm', ['run', 'qa:wave3:ui'], 180_000);
  run('Matchday preparation regression (jsdom)', 'npm', ['run', 'qa:wave5:ui'], 180_000);
  run('Batched halftime event and decision flow (jsdom)', 'npm', ['run', 'qa:live:halftime'], 300_000);
  run('Injury treatment and return do not repeat decisions (jsdom)', 'npm', ['run', 'qa:match-finish'], 180_000, { HM26_INJURY_DECISION_TEST: '1' });
  run('Match finish, last-whistle reaction and manual interview (jsdom)', 'npm', ['run', 'qa:match-finish'], 180_000, { HM26_FINAL_BATCH: 'card' });
  run('Cancelled goal live presentation, audio and match finish (jsdom)', 'npm', ['run', 'qa:match-finish'], 180_000, { HM26_CANCELLED_GOAL: '1' });
  run('Match finish recovery after simulated engine failure (jsdom)', 'npm', ['run', 'qa:match-finish'], 180_000, { HM26_FAULT: 'finish' });
  run('Matchday progression and end-day regression (jsdom)', 'npm', ['run', 'qa:dayflow'], 180_000);
  for (const [name, script] of [
    ['Team insights and statistics UI (jsdom)', 'qa:wave6:ui'],
    ['Player analytics and match history UI (jsdom)', 'qa:analytics:ui'],
    ['Scout, interview and press profile UI (jsdom)', 'qa:scout:ui'],
    ['News and career analytics UI (jsdom)', 'qa:fixwave:ui'],
    ['Match preparation and league analytics UI (jsdom)', 'qa:cwave:ui'],
  ]) run(name, 'npm', ['run', script], 180_000);

  const browserProbe = spawnSync(process.execPath, ['-e', "import('playwright').then(({ chromium }) => console.log(chromium.executablePath()))"], { cwd: root, encoding: 'utf8' });
  const chromiumExecutable = clean(browserProbe.stdout ?? '').split('\n').filter(Boolean).at(-1) ?? '';
  const headlessShell = chromiumExecutable.replace(/\/chromium-(\d+)\/chrome-linux64\/chrome$/, '/chromium_headless_shell-$1/chrome-headless-shell-linux64/chrome-headless-shell');
  if (!chromiumExecutable || !existsSync(chromiumExecutable) || (headlessShell && !existsSync(headlessShell))) {
    run('Install Playwright Chromium runtime', 'npx', ['--yes', 'playwright', 'install', 'chromium'], 600_000);
  }

  const runtimeTargets = [chromiumExecutable, headlessShell].filter((p) => p && existsSync(p));
  const missingLibraries = runtimeTargets.some((target) => {
    const result = spawnSync('ldd', [target], { encoding: 'utf8' });
    return /not found/.test(`${result.stdout ?? ''}\n${result.stderr ?? ''}`);
  });
  if (missingLibraries) run('Install Chromium system libraries', 'npx', ['--yes', 'playwright', 'install-deps', 'chromium'], 600_000);

  const browserReady = run('Playwright Chromium launch smoke test', process.execPath, ['--input-type=module', '-e', "import { chromium } from 'playwright'; const browser = await chromium.launch(); await browser.close();"], 60_000);
  const previewReady = buildReady && browserReady && await ensurePreview();
  if (!browserReady) rows.push({ name: 'Playwright UI E2Es (browser launch blocked)', code: 1, stdout: '', stderr: 'Chromium launch smoke test failed; see its captured diagnostics above.' });
  else if (!buildReady) rows.push({ name: 'Playwright UI E2Es (build failed)', code: 1, stdout: '', stderr: 'Production build failed; browser tests were not run against stale dist.' });
  else if (!previewReady) rows.push({ name: 'Playwright preview server', code: 1, stdout: '', stderr: `Preview not usable: ${previewError || 'could not start or reach http://127.0.0.1:4173'}` });
  else {
    const ui = [
      ['Delayed career save readiness E2E', 'tools/e2e-career-save-readiness.mjs'],
      ['Cold start keeps Phaser out of the splash and screen navigation E2E', 'tools/e2e-cold-start.mjs'],
      ['Cold start on mid-range emulation (CPU 4x, 12 Mbps; informational timings) E2E', 'tools/e2e-cold-start.mjs', { HM26_PROFILE: 'midrange' }],
      ['Offline first-open shell and hashed bundles E2E', 'tools/e2e-offline-v0911.mjs'],
      ['Quick result to read-only match report E2E', 'tools/e2e-quick-report.mjs'],
      ['First career plan summary from real squad and tactics review E2E', 'tools/e2e-first-plan-summary.mjs'],
      ['First career plan tactic undo from Merkez E2E', 'tools/e2e-tactic-undo.mjs'],
      ['Backup reminder card and export-cleared marker E2E', 'tools/e2e-backup-reminder.mjs'],
      ['Critical inbox card E2E', 'tools/e2e-critical-inbox.mjs'],
      ['Wage ceiling card E2E', 'tools/e2e-wage-ceiling-card.mjs'],
      ['New career advanced world settings and save E2E', 'tools/e2e-career-world.mjs'],
      ['Embedded asset rendering E2E', 'tools/e2e-assets.mjs'],
      ['Icon system E2E', 'tools/e2e-icons.mjs'],
      ['Statistics and career history E2E', 'tools/e2e-stats.mjs'],
      ['Complete statistics and league rankings E2E (320px and 390px)', 'tools/e2e-ranking.mjs'],
      ['Full tactical roster, league names and ratings E2E (320px and 390px)', 'tools/e2e-roster-league.mjs'],
      ['Bench, global market and complete records E2E (320px and 390px)', 'tools/e2e-new-features.mjs'],
      ['Live-match resume, decisions, backup and failure E2E', 'tools/e2e-live-resume.mjs'],
      ['Live-match recorded injuries and red-card health E2E', 'tools/e2e-live-health.mjs'],
      ['Multi-season archive and newsroom E2E (320px and 390px)', 'tools/e2e-season-archive.mjs'],
      ['Stacked dialogs, focus, pause and clinic E2E (320px and 390px)', 'tools/e2e-layered-dialogs.mjs'],
      ['Production service worker offline live-match resume E2E', 'tools/e2e-offline-live.mjs'],
      ['Production splash, saved comfort and offline quick-continue E2E', 'tools/e2e-splash.mjs'],
      ['Substitution AI advice, confirmation and recovery E2E', 'tools/e2e-ai-manager.mjs'],
      ['Quick-substitution band and substitution decision desk E2E (320px, 390px and 844x390)', 'tools/e2e-quick-sub-band.mjs'],
      ['Live screen readability E2E: scoreboard, club names, metric bars, event band (320px to 768px tablet)', 'tools/e2e-live-readability.mjs'],
      ['Injury decisions, queued substitutions and risky reserves E2E', 'tools/e2e-substitution-continuity.mjs'],
      ['Save-slot delete flow E2E', 'tools/e2e-slots.mjs'],
      ['Unreadable save slots, retry and stale-delete E2E (320px and 390px)', 'tools/e2e-slot-failures.mjs'],
      ['Backup, storage failure, legacy migration and stale-tab E2E (390px)', 'tools/e2e-save-integrity.mjs'],
      ['Backup, storage failure, legacy migration and stale-tab E2E (320px)', 'tools/e2e-save-integrity.mjs', { HM26_VIEWPORT_WIDTH: '320' }],
      ['Board budget approval and reload on migrated career E2E (390px)', 'tools/e2e-board-budget.mjs'],
      ['Board budget approval and reload on migrated career E2E (320px)', 'tools/e2e-board-budget.mjs', { HM26_VIEWPORT_WIDTH: '320' }],
      ['Club economy, signing and monthly cash flow E2E (320px and 390px)', 'tools/e2e-club-economy.mjs'],
      ['Domestic cup recovery, archive and offline season closure E2E (320px and 390px)', 'tools/e2e-domestic-cup-recovery.mjs', { HM26_OFFLINE: '1' }],
      ['Club stadium, career opportunities and squad planning E2E (320px and 390px)', 'tools/e2e-club-career-planning.mjs'],
      ['Service-worker two-release and offline isolation E2E', 'tools/e2e-sw-update.mjs'],
      ['Save-before-update and multi-tab game update E2E', 'tools/e2e-update-game.mjs'],
      ['Full profile → starting XI E2E', 'tools/e2e-xi-full.mjs'],
      ['Out-of-position warning E2E', 'tools/e2e-xi-warn.mjs'],
      ['Bench-first tactical flow E2E', 'tools/e2e-benchfirst.mjs'],
      ['Medical/mentoring/trade E2E', 'tools/e2e-features-v099.mjs'],
      ['Transfer theatre, signing and offline media E2E', 'tools/e2e-transfer-scene.mjs'],
      ['Wage balance, legacy shortlist/academy and offline signing E2E (320px and 390px)', 'tools/e2e-wage-balance.mjs'],
      ['Full-screen negotiation and interview cinematics E2E', 'tools/e2e-cinematic-scenes.mjs'],
      ['Theme contrast, comfort settings and responsive layouts E2E', 'tools/e2e-theme-visual.mjs'],
      ['iPhone 13 and responsive match-day device emulation E2E', 'tools/e2e-matchday-iphone.mjs'],
      ['Match report to hub repeated-gesture and durable-save E2E', 'tools/e2e-match-report-transition.mjs'],
      ['Match report repeat-gesture and durable-save E2E (React StrictMode)', 'tools/e2e-match-report-transition.mjs', { HM26_REACT_STRICT: '1' }],
      ['Market potential, rotation and sale negotiation E2E', 'tools/e2e-market-squad-polish.mjs'],
      ['Loan terms, responsive sheet and durable acceptance E2E', 'tools/e2e-loan.mjs'],
      ['Contract renewal and recorded match highlights E2E', 'tools/e2e-renewal-highlights.mjs'],
      ['Live reactions, player comparison and weekly paper E2E', 'tools/e2e-atmosphere-comparison-paper.mjs'],
      ['Match arrival, award, training and career story E2E', 'tools/e2e-career-scenes.mjs'],
      ['Stadium arrival timeline, replay and motion controls E2E (320px and 390px)', 'tools/e2e-arrival-scene.mjs'],
      ['Optional match broadcast, audio and direct paths E2E (dev fixture)', 'tools/e2e-match-broadcast.mjs'],
      ['Match walkout timeline, audio and motion controls E2E (dev fixture)', 'tools/e2e-match-walkout.mjs'],
      ['Live stadium, event scenes and trophy ceremony E2E (dev fixture)', 'tools/e2e-live-moments.mjs'],
      ['Themed animations and motion accessibility E2E (320px and 390px)', 'tools/e2e-animation-scenes.mjs'],
      ['Live moment close-up framing, full-time discs and shot camera E2E (dev fixture)', 'tools/e2e-moment-framing.mjs'],
      ['Live moment ball flight, continuity and motion frames E2E (dev fixture)', 'tools/e2e-animation-frames.mjs'],
      ['Market filters and live tactic flow E2E (390px)', 'tools/e2e-v099.mjs'],
      ['Market filters and live tactic flow E2E (320px)', 'tools/e2e-v099.mjs', { HM26_VIEWPORT_WIDTH: '320' }],
      ['Injury treatment and return E2E (320px home, 390px away)', 'tools/e2e-injury-decision.mjs'],
      ['Live scorebug, feed, accessible Phaser pitch and action E2E (v0.9.12)', 'tools/e2e-live-v0911.mjs'],
      ['Deterministic Phaser motion and pause E2E', 'tools/e2e-pitch-motion.mjs'],
      ['Phaser possession animation and motion controls E2E', 'tools/e2e-possession-animation.mjs'],
      ['Real live possession, interruptions and recovery E2E', 'tools/e2e-possession-live.mjs', { HM26_POSSESSION_LIVE_SCENARIO: '' }],
      ['Production offline possession and checkpoint E2E', 'tools/e2e-possession-production.mjs'],
      ['Recorded highlight playback E2E (phase 1)', 'tools/e2e-phase1-highlights.mjs'],
      ['Recorded live match presentation E2E (phase 1)', 'tools/e2e-phase1-live.mjs'],
      ['Ordered broadcast, checkpoints and fallback E2E (phase 2)', 'tools/e2e-phase2-broadcast.mjs'],
      ['Genuine current-rules possession, live cues, analysis, quick result and archive E2E (phase 3)', 'tools/e2e-phase3-possession.mjs'],
      ['PWA offline shell + cached bundles E2E (v0.9.12)', 'tools/e2e-offline-v0911.mjs'],
    ];
    for (const [name, script, extraEnv] of ui) run(name, process.execPath, [script],
      ['tools/e2e-phase2-broadcast.mjs', 'tools/e2e-atmosphere-comparison-paper.mjs'].includes(script) ? 360_000 : 240_000, extraEnv);
  }
} catch (error) {
  rows.push({ name: 'QA automation runner', code: 1, stdout: '', stderr: String(error) });
} finally {
  await stopQaPreview(previewProcess);
  const pass = rows.filter((row) => row.code === 0).length;
  const fail = rows.length - pass;
  const failingStages = rows.filter((row) => row.code !== 0).map((row) => row.name);
  const report = [
    '# HM26 — Sıralı Otomatik QA',
    `**Çalıştırma:** ${stamp}`,
    `**Sonuç:** ${pass}/${rows.length} geçti · ${fail} başarısız`,
    '',
    '| # | Aşama | Sonuç |',
    '|---:|---|---|',
    ...rows.map((row, i) => `| ${i + 1} | ${row.name.replaceAll('|', '\\|')} | ${row.code === 0 ? '✅ PASS' : '❌ FAIL'} |`),
    '',
    '## Bulgular ve açık işler',
    `- **Bu koşudaki testler:** ${fail === 0 ? 'tüm aşamalar geçti; test kapsamı dışındaki kusurlar ayrıca incelenmelidir.' : `başarısız aşamalar: ${failingStages.join(', ')}.`}`,
    '- **Otomasyon düzeltmesi:** eski E2E betiklerindeki :3001 adresleri ortak `HM26_BASE_URL` ile :4173 preview adresine alındı; yeniden koşuda ilgili akışlar geçti.',
    '- **Tarayıcı ortamı:** Chromium indirme ve paylaşımlı sistem kütüphanelerini kontrol etme/kurma adımları ile launch smoke testi otomasyona eklendi.',
    '- **Ek kapsam:** maç çekirdeği, klasik röportajlar, transfer/akademi/kulüp kültürü/uluslararası kupa ve ek arayüz testleri de artık bu sıraya dahildir.',
    '- **Yönetim bütçesi:** mevcut güven, lig performansı ve mali verilere dayalı onay/ret; sezon başına tek onay, redden sonra 30 günlük bekleme ve kayıt/yeniden açma testleri kapsamdadır.',
    '- **Maç çekirdeği:** canlı ve hızlı maçlar callback içermeyen, kopyalanmış girdi kullanan ortak üretim çekirdeğinde çalışır; eski oturum ve komut tekrar oynatma yolları uyumluluk adaptörleriyle korunur.',
    '- **Denge:** ayrı normal lig ve favori ev/deplasman senaryoları 15.000 ve 10.000 maçta, gol temposu/rastlantısallık ayarları 6.480 maçta izlenir. `QA-MATCH-BALANCE.md` ana maç çekirdeğini karşılaştırır; ayrı, sonuç odaklı AI fikstür simülasyonunun takım başına 6 gol tavanı sürmektedir.',
    '- **AI katılımı:** yeni sonuç odaklı AI maçlarında yalnız seçilen ilk 11 sayılır; değişiklik ve reyting üretilmez. Eski maçlarda oyuncu katılım geçmişi bulunmadığından eski hatalı sayılar geriye dönük uydurulmaz. Skor RNG parmak izi, tüm müsabakalar, puanlı maçlar ve gerçek v2 kayıt test edilir.',
    '- **Kadro ve lig:** ilk 11 dışındaki tüm oyunculara erişim, gerçek maçın en fazla 9 yedeği, tam kulüp adları/form ve 320/390 px açık/koyu tema Chromium ile sınanır.',
    '- **Uyarılar:** `qa-extended` 100 maçlık küçük örneklemde istatistiksel uyarılar üretebilir; her koşunun çıktısı aşağıdadır. Build Phaser lazy-chunk boyut uyarısı verir; Phaser maç ekranında lazy-load edilir.',
    '- **Dağıtım:** bu koşu yerel build/QA’dır; üretime deployment yapılmadı.',
    '',
    ...rows.flatMap((row, i) => [
      `## ${i + 1}. ${row.name}`,
      `Exit: ${row.code}`,
      row.error ? `\nRunner error: ${row.error}` : '',
      row.stdout ? `\n\`\`\`text\n${row.stdout.slice(-18000)}\n\`\`\`` : '',
      row.stderr ? `\nStderr:\n\`\`\`text\n${row.stderr.slice(-5000)}\n\`\`\`` : '',
      '',
    ]),
  ].filter(Boolean).join('\n');
  writeFileSync(reportPath, `${report}\n`);
  console.log(`\nQA report: ${reportPath}\n${pass}/${rows.length} stages passed; ${fail} failed.`);
  if (fail && process.env.GITHUB_ACTIONS === 'true') {
    for (const row of rows.filter((item) => item.code !== 0)) console.error(qaFailureAnnotation(row));
  }
  if (fail) process.exitCode = 1;
}

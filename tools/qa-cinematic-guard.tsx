// Cross-stage action guard: use real DOM events with controlled timestamps so
// browsers that reset click.detail, keyboard activation and repeats are covered.
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { CinematicActionGuard, actionOrigin, type ActionOrigin } from '../src/components/cinematic/Cinematic';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { url: 'http://localhost/' });
(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
(globalThis as any).HTMLElement = dom.window.HTMLElement;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const root = createRoot(dom.window.document.getElementById('root')!);
let activations = 0, blocks = 0, passed = 0;
const failures: string[] = [];
const check = (name: string, condition: boolean) => { if (condition) passed++; else failures.push(name); console.log(`${condition ? '✅' : '❌'} ${name}`); };
const render = async (previousAction: ActionOrigin | null, blockMultiClick = true) => {
  await act(async () => root.render(<CinematicActionGuard previousAction={previousAction} blockMultiClick={blockMultiClick} onBlocked={() => { blocks++; }}>
    <button type="button" onClick={() => { activations++; }}>Kaydet</button>
  </CinematicActionGuard>));
};
const mouse = (detail: number, clientX: number, clientY: number, timeStamp: number) => {
  const event = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX, clientY });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  return event;
};
const click = async (detail: number, x: number, y: number, time: number) => {
  const event = mouse(detail, x, y, time);
  await act(async () => { dom.window.document.querySelector('button')!.dispatchEvent(event); });
  return event.defaultPrevented;
};
const key = async (name: string, repeat: boolean) => {
  const event = new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: name, repeat });
  await act(async () => { dom.window.document.querySelector('button')!.dispatchEvent(event); });
  return event.defaultPrevented;
};

const origin = { x: 100, y: 100, at: 1000 };
await render(origin);
check('Farklı ekranda detail=1 olsa bile yakın ve hızlı tekrar engellenir', await click(1, 110, 110, 1400) && activations === 0 && blocks === 1);
check('Sıfırlanmış detail=0 ama dokunma koordinatları varsa tekrar engellenir', await click(0, 100, 100, 1550) && activations === 0 && blocks === 2);
check('600 ms dolduktan sonraki yeni dokunuş çalışır', !(await click(1, 100, 100, 1600)) && activations === 1);
check('Farklı konumdaki hızlı bilinçli dokunuş çalışır', !(await click(1, 180, 100, 1100)) && activations === 2);
check('Koordinatsız klavye/erişilebilirlik tıklaması anında çalışır', !(await click(0, 0, 0, 1100)) && activations === 3);
check('Tarayıcının çift tıklama olayı önceki korumayı korur', await click(2, 200, 200, 2000) && activations === 3 && blocks === 3);
check('Basılı Enter ve Space yeni kararı tetikleyemez', await key('Enter', true) && await key(' ', true));
check('Yeni Enter ve diğer tuşlar engellenmez', !(await key('Enter', false)) && !(await key('Tab', true)));
const keyboardOrigin = actionOrigin(mouse(0, 0, 0, 1000) as unknown as React.MouseEvent);
const pointerOrigin = actionOrigin(mouse(0, 7, 9, 1234) as unknown as React.MouseEvent);
check('Geçiş kaynağı koordinatsız tıklamayı değil sıfır detail’li dokunmayı saklar', keyboardOrigin === null && pointerOrigin?.x === 7 && pointerOrigin?.y === 9 && pointerOrigin?.at === 1234);
await render(null);
check('Önceki dokunma yoksa tek tıklama gecikmeden çalışır', !(await click(1, 100, 100, 1100)) && activations === 4);
check('Önceki dokunma yokken de çift tıklama engeli korunur', await click(2, 100, 100, 1200) && activations === 4 && blocks === 4);
await render(origin, false);
check('Ayrı konumdaki hızlı seçim, tarayıcı detail=2 verse bile çalışır', !(await click(2, 180, 100, 1150)) && activations === 5);
check('Konum geçmişi kullanılırken detail=2 aynı noktadaki tekrarı engeller', await click(2, 100, 100, 1150) && activations === 5 && blocks === 5);
await render(null, false);
check('Yeniden açılan raporda eski detail=2 ilk kaydı engellemez', !(await click(2, 100, 100, 1200)) && activations === 6);
check('İzlenen geçmiş yokken koordinatsız erişilebilir onay da çalışır', !(await click(0, 0, 0, 1200)) && activations === 7);
await act(async () => root.unmount());
dom.window.close();
console.log(`\nCINEMATIC-ACTION-GUARD: ${passed} geçti, ${failures.length} başarısız`);
if (failures.length) process.exitCode = 1;

// QA stub'ı: jsdom ortamında gerçek PhaserPitch yerine sade bileşen (qa-live-loader.mjs ile yönlendirilir).
import React from 'react';
export function PhaserPitch(props: any) {
  React.useEffect(() => { props.onReady?.(true); }, [props.onReady]);
  React.useEffect(() => {
    const sequence = props.event?.sequence;
    if (sequence === undefined || sequence <= 0) return;
    props.onEventPresented?.(sequence);
    props.onEventResolved?.(sequence);
  }, [props.event?.sequence, props.onEventPresented, props.onEventResolved]);
  return React.createElement('div', { 'aria-label': 'pitch-stub', 'data-stub': true, 'data-event-kind': props.event?.kind ?? '' });
}
export default PhaserPitch;

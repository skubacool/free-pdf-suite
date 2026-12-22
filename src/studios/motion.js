// Movement for Design Studio objects: how each one arrives, and drawing any moment of a page.
import { T } from './appkit.js';

export const EFFECTS = [['none', T('None', 'ไม่มี')], ['fade', T('Fade in', 'ค่อย ๆ ปรากฏ')], ['up', T('Rise up', 'เลื่อนขึ้น')], ['left', T('Slide from left', 'เลื่อนจากซ้าย')], ['right', T('Slide from right', 'เลื่อนจากขวา')], ['zoom', T('Grow', 'ขยายเข้า')], ['pop', T('Pop', 'เด้งเข้า')], ['spin', T('Turn in', 'หมุนเข้า')]];
const ease = (x) => 1 - (1 - x) ** 3, back = (x) => 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;

/** Put every object where it should be at time t. t = Infinity restores the finished layout. */
export function pose(list, t, w, h) {
  for (const o of list) {
    const b = o._rest || (o._rest = { left: o.left, top: o.top, opacity: o.opacity, scaleX: o.scaleX, scaleY: o.scaleY, angle: o.angle }), e = o.anim;
    o.set(b);
    if (t === Infinity) { delete o._rest; o.setCoords(); continue; }
    if (e && e !== 'none') {
      const x = Math.max(0, Math.min(1, (t - (o.delay || 0)) / (o.dur || 0.7))), k = ease(x);
      if (e === 'up') o.top = b.top + (1 - k) * Math.min(w, h) * 0.12;
      if (e === 'left') o.left = b.left - (1 - k) * w * 0.3;
      if (e === 'right') o.left = b.left + (1 - k) * w * 0.3;
      if (e === 'zoom' || e === 'pop' || e === 'spin') {
        const z = Math.max(0.001, e === 'pop' ? back(x) : k), p = o.getCenterPoint();
        o.set({ scaleX: b.scaleX * z, scaleY: b.scaleY * z, angle: b.angle + (e === 'spin' ? (1 - k) * -120 : 0) }); o.setPositionByOrigin(p, 'center', 'center');
      }
      o.opacity = b.opacity * Math.min(1, k * 1.4);
    }
    o.setCoords();
  }
}
export const settleTime = (list) => Math.max(0.5, ...list.map((o) => (o.anim && o.anim !== 'none' ? (o.delay || 0) + (o.dur || 0.7) : 0)));

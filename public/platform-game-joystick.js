'use strict';

/* Virtual joystick input for the platform game. It owns pointer capture and normalized analog state. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.PlatformGameJoystick = { create: factory };
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPlatformGameJoystick({
  joystick,
  handle,
  canInteract = () => true,
  onUnlock = () => {},
} = {}) {
  let active = false;
  let x = 0;
  let y = 0;
  let pointerId = null;

  const maxRadiusOf = () => Math.max(22, joystick.getBoundingClientRect().width * 0.34);

  function update(clientX, clientY) {
    const rect = joystick.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const maxRadius = maxRadiusOf();
    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance > maxRadius) {
      dx = (dx / distance) * maxRadius;
      dy = (dy / distance) * maxRadius;
    }

    handle.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    x = dx / maxRadius;
    y = dy / maxRadius;
  }

  function reset() {
    active = false;
    x = 0;
    y = 0;
    pointerId = null;
    if (handle?.style) handle.style.transform = 'translate(-50%, -50%)';
  }

  function state() {
    return { active, x, y };
  }

  function bind() {
    if (!joystick?.addEventListener || !handle?.style) return false;

    joystick.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      if (!canInteract()) return;
      onUnlock();
      active = true;
      pointerId = event.pointerId;
      joystick.setPointerCapture(event.pointerId);
      update(event.clientX, event.clientY);
    });

    joystick.addEventListener('pointermove', (event) => {
      if (!active || event.pointerId !== pointerId) return;
      event.preventDefault();
      update(event.clientX, event.clientY);
    });

    const release = (event) => {
      if (event.pointerId !== pointerId) return;
      reset();
    };
    joystick.addEventListener('pointerup', release);
    joystick.addEventListener('pointercancel', release);
    joystick.addEventListener('lostpointercapture', reset);
    joystick.addEventListener('contextmenu', (event) => event.preventDefault());
    return true;
  }

  return Object.freeze({ bind, reset, state });
});

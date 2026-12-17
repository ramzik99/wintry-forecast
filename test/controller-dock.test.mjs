import test from 'node:test';
import assert from 'node:assert/strict';
import { mountControllerDock } from '../src/controllerDock.mjs';

test('a nested mobile timeline slot does not repeatedly reinsert the dock', () => {
  const globals = ['document', 'window', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame'];
  const saved = Object.fromEntries(globals.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const originalHost = { closest: () => null, style: { getPropertyValue: () => '', getPropertyPriority: () => '', removeProperty() {} } };
  const controls = { parentElement: originalHost, addEventListener() {}, removeEventListener() {}, style: { setProperty() {} }, classList: { toggle() {} } };
  const nestedParent = {};
  let insertions = 0, onMutation, onFrame, observerDisconnected = false;
  const slot = { insertAdjacentElement(position, element) {
    assert.equal(position, 'afterend');
    assert.equal(element, controls);
    insertions++;
    controls.parentElement = nestedParent;
    this.nextElementSibling = controls;
  } };
  const host = { querySelector: () => slot };
  const body = { appendChild: () => assert.fail('Dock should be placed next to the native timeline') };
  try {
    Object.assign(globalThis, {
      document: { body, documentElement: {}, querySelector: () => host },
      window: { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) },
      MutationObserver: class {
        constructor(cb) { onMutation = cb; }
        observe() {}
        disconnect() { observerDisconnected = true; }
      },
      requestAnimationFrame: cb => { onFrame = cb; return 1; },
      cancelAnimationFrame() {},
    });
    const dispose = mountControllerDock(controls);
    assert.equal(insertions, 1);
    onMutation();
    onFrame();
    assert.equal(insertions, 1, 'A mutation should not move an already correctly placed dock');
    slot.nextElementSibling = {};
    onMutation();
    onFrame();
    assert.equal(insertions, 2, 'The dock should move back if Windy changes the timeline');
    dispose();
    assert.equal(observerDisconnected, true);
  } finally {
    for (const key of globals) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else delete globalThis[key];
    }
  }
});

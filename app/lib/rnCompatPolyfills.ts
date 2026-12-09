import * as ReactNative from 'react-native';

/**
 * React Native 0.88+ compatibility shims for third-party packages (e.g. @react-navigation/stack)
 * that still reference removed RN core APIs (`StyleSheet.absoluteFillObject`, `InteractionManager`).
 *
 * This module must be imported at the very top of `index.ts` before `App` so it runs before
 * hoisted ES imports of navigation and UI libraries.
 */

const { StyleSheet } = ReactNative;

if (!('absoluteFillObject' in StyleSheet) || !StyleSheet.absoluteFillObject) {
  (StyleSheet as unknown as { absoluteFillObject: typeof StyleSheet.absoluteFill }).absoluteFillObject =
    StyleSheet.absoluteFill;
}

let nextInteractionHandle = 1;

function scheduleIdleTask(cb: () => void): () => void {
  const g = globalThis as unknown as {
    requestIdleCallback?: (fn: () => void) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof g.requestIdleCallback === 'function') {
    const id = g.requestIdleCallback(cb);
    return () => {
      if (typeof g.cancelIdleCallback === 'function') {
        g.cancelIdleCallback(id);
      }
    };
  }
  const timer = setTimeout(cb, 0);
  return () => clearTimeout(timer);
}

const interactionManagerShim = {
  Events: {
    interactionStart: 'interactionStart',
    interactionComplete: 'interactionComplete',
  },
  createInteractionHandle(): number {
    return nextInteractionHandle++;
  },
  clearInteractionHandle(_handle: number): void {
    // No-op in RN 0.88+
  },
  setDeadline(_deadline: number): void {
    // No-op in RN 0.88+
  },
  runAfterInteractions(task?: (() => unknown) | { name?: string; gen: () => Promise<unknown> }) {
    let cancelled = false;
    let cancelScheduled: (() => void) | null = null;

    const promise = new Promise<void>((resolve, reject) => {
      cancelScheduled = scheduleIdleTask(() => {
        if (cancelled) {
          resolve();
          return;
        }
        try {
          if (typeof task === 'function') {
            task();
            resolve();
          } else if (task && typeof task.gen === 'function') {
            Promise.resolve(task.gen()).then(() => resolve(), reject);
          } else {
            resolve();
          }
        } catch (err) {
          reject(err);
        }
      });
    });

    return {
      then: promise.then.bind(promise),
      done: (onFulfilled?: () => void, onRejected?: (err: unknown) => void) => {
        promise.then(onFulfilled, onRejected);
      },
      cancel: () => {
        cancelled = true;
        cancelScheduled?.();
      },
    };
  },
};

// Use `require('react-native')` directly so we mutate the exact CJS module.exports object
// that third-party packages like `@react-navigation/stack` import from.
const rnModule = require('react-native') as Record<string, unknown>;
const existingDesc = Object.getOwnPropertyDescriptor(rnModule, 'InteractionManager');
if (!existingDesc || typeof existingDesc.get === 'function' || !existingDesc.value) {
  try {
    Object.defineProperty(rnModule, 'InteractionManager', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: interactionManagerShim,
    });
  } catch {
    // Ignore if module exports object is frozen in an unusual runtime.
  }
}

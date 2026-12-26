/**
 * Renders React trees in Jest with the renderer that ships inside react-native, so render
 * counts can be tested without adding a test renderer. Native views are blank stubs.
 *
 * A test using this needs, at the top of its file:
 *
 *   jest.mock('react-native/setup-env', () => ({}));
 *   jest.mock('react-native/react-private-interface', () => require('./support/fabric').privateInterface);
 */
import { createElement, type ReactElement, type ReactNode } from 'react';

const globals = globalThis as unknown as { __DEV__: boolean; IS_REACT_ACT_ENVIRONMENT: boolean };
globals.__DEV__ = true;
globals.IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => undefined;
const node = () => ({});

export const privateInterface = {
  ReactNativeViewConfigRegistry: {
    get: (name: string) => ({ uiViewClassName: name, validAttributes: {}, bubblingEventTypes: {}, directEventTypes: {} }),
    customDirectEventTypes: {},
  },
  fabricUIManager: {
    createNode: node,
    cloneNode: node,
    cloneNodeWithNewChildren: node,
    cloneNodeWithNewProps: node,
    cloneNodeWithNewChildrenAndProps: node,
    createChildSet: () => [],
    appendChild: noop,
    appendChildToSet: noop,
    completeRoot: noop,
    registerEventHandler: noop,
    unstable_DefaultEventPriority: 16,
    unstable_DiscreteEventPriority: 1,
    unstable_ContinuousEventPriority: 4,
    unstable_IdleEventPriority: 268435456,
    unstable_getCurrentEventPriority: () => 16,
  },
  createPublicInstance: () => ({ focus: noop, blur: noop, scrollTo: noop, scrollToEnd: noop, measure: noop }),
  createPublicTextInstance: node,
  createPublicRootInstance: node,
  createAttributePayload: () => null,
  diffAttributePayloads: () => null,
  dispatchNativeEvent: noop,
  getNodeFromPublicInstance: node,
  getNativeTagFromPublicInstance: () => 1,
  ReactNativeFeatureFlags: {},
  RawEventEmitter: { emit: noop },
  ReactFiberErrorDialog: { showErrorDialog: () => true },
};

/** A native view that only holds its children. `Text` must be used for strings. */
export function host(type: 'RCTView' | 'RCTText') {
  return function Host(props: { children?: ReactNode }) {
    return createElement(type, null, props.children);
  };
}

let nextRoot = 11;

export function render(element: ReactElement): { update: (next: ReactElement) => Promise<void>; unmount: () => Promise<void>; mounted: Promise<void> } {
  const renderer = require('react-native/Libraries/Renderer/implementations/ReactFabric-dev');
  const { act } = require('react') as typeof import('react');
  const root = nextRoot;
  nextRoot += 10;
  const draw = (next: ReactElement | null) =>
    act(async () => {
      renderer.render(next, root, null, true, {
        onUncaughtError: (error: unknown) => {
          throw error;
        },
      });
    });
  return { mounted: draw(element), update: draw, unmount: () => draw(null) };
}

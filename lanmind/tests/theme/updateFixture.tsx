import React, { useState } from 'react';
import { AboutUpdates, AppUpdates, type UpdateClient, type UpdateStatus } from '../../src/components/AppUpdates';

let resolveCheck: ((result: UpdateStatus) => void) | undefined;
let emit: ((status: UpdateStatus) => void) | undefined;
let fail: (() => void) | undefined;
const calls: string[] = [];
const client: UpdateClient = {
  check(notify) {
    calls.push('check');
    emit = notify;
    return new Promise(resolve => { resolveCheck = resolve; });
  },
  install(ticket) {
    calls.push(`install:${ticket}`);
    return new Promise((_, reject) => { fail = () => reject(new Error('install failed')); });
  },
};

export function UpdateFixture() {
  const [enabled, setEnabled] = useState(true);
  Object.assign(window, { updateTest: {
    calls, setEnabled, fail: () => fail?.(), progress: (s: UpdateStatus) => emit?.(s),
    result: (s: UpdateStatus) => resolveCheck?.(s),
  } });
  return <AppUpdates enabled={enabled} client={client}>
    <div data-testid="about" className="mx-auto max-w-xl p-6"><AboutUpdates /></div>
  </AppUpdates>;
}

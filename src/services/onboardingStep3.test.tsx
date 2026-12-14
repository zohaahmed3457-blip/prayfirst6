import assert from 'node:assert/strict';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OnboardingFlow } from '../components/OnboardingFlow.tsx';
import { createDefaultProfile } from './firestoreService.ts';
import type { InstalledAppsResult } from './nativeAndroidBridge.ts';
import { computeDailySchedule } from './prayerEngine.ts';
import type { CalculationMethodId, MadhabId, UserProfile } from '../types/prayfirst.ts';

class MiniNode {
  nodeType: number;
  nodeName: string;
  tagName: string;
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];
  ownerDocument: MiniDocument;
  textContentValue = '';
  attrs: Record<string, string> = {};
  style: Record<string, string> = {};
  listeners: Record<string, Array<(ev: MiniEvent) => void>> = {};
  _value = '';
  defaultValue = '';
  selected = false;
  defaultSelected = false;
  checked = false;
  disabled = false;
  multiple = false;
  type = '';
  oninput: unknown = null;
  namespaceURI = 'http://www.w3.org/1999/xhtml';

  constructor(nodeType: number, name: string, doc: MiniDocument) {
    this.nodeType = nodeType;
    this.nodeName = name;
    this.tagName = name;
    this.ownerDocument = doc;
  }

  get value(): string {
    return this._value;
  }
  set value(v: string) {
    this._value = String(v);
  }
  get options(): MiniNode[] {
    return this.childNodes.filter((c) => c.tagName === 'OPTION');
  }
  get firstChild(): MiniNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): MiniNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i >= 0 ? (this.parentNode.childNodes[i + 1] ?? null) : null;
  }
  get textContent(): string {
    return this.nodeType === 3
      ? this.textContentValue
      : this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    if (this.nodeType === 3) {
      this.textContentValue = String(v);
      return;
    }
    if (v) {
      const text = new MiniNode(3, '#text', this.ownerDocument);
      text.textContentValue = String(v);
      text.parentNode = this;
      this.childNodes = [text];
    } else {
      this.childNodes = [];
    }
  }
  get nodeValue(): string {
    return this.textContentValue;
  }
  set nodeValue(v: string) {
    this.textContentValue = String(v);
  }
  appendChild(c: MiniNode): MiniNode {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    this.childNodes.push(c);
    return c;
  }
  insertBefore(c: MiniNode, ref: MiniNode | null): MiniNode {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(c);
    else this.childNodes.splice(i, 0, c);
    return c;
  }
  removeChild(c: MiniNode): MiniNode {
    const i = this.childNodes.indexOf(c);
    if (i >= 0) this.childNodes.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = String(v);
    if (k === 'value') this.value = String(v);
    if (k === 'type') this.type = String(v);
  }
  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null;
  }
  removeAttribute(k: string): void {
    delete this.attrs[k];
  }
  addEventListener(type: string, fn: (ev: MiniEvent) => void): void {
    (this.listeners[type] ||= []).push(fn);
  }
  removeEventListener(type: string, fn: (ev: MiniEvent) => void): void {
    this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn);
  }
  dispatchEvent(ev: MiniEvent): boolean {
    ev.target = ev.target || this;
    let cur: MiniNode | null = this;
    while (cur && !ev._stopped) {
      ev.currentTarget = cur;
      for (const fn of [...(cur.listeners[ev.type] || [])]) {
        fn.call(cur, ev);
      }
      cur = ev.bubbles ? cur.parentNode : null;
    }
    return true;
  }
  findAll(pred: (n: MiniNode) => boolean, out: MiniNode[] = []): MiniNode[] {
    if (pred(this)) out.push(this);
    for (const c of this.childNodes) c.findAll(pred, out);
    return out;
  }
  focus(): void {}
  blur(): void {}
  contains(other: MiniNode | null): boolean {
    let c = other;
    while (c) {
      if (c === this) return true;
      c = c.parentNode;
    }
    return false;
  }
}

class MiniEvent {
  type: string;
  bubbles: boolean;
  cancelable: boolean;
  _stopped = false;
  target: MiniNode | null = null;
  currentTarget: MiniNode | null = null;
  constructor(type: string, opts: { bubbles?: boolean; cancelable?: boolean } = {}) {
    this.type = type;
    this.bubbles = Boolean(opts.bubbles);
    this.cancelable = Boolean(opts.cancelable);
  }
  preventDefault(): void {}
  stopPropagation(): void {
    this._stopped = true;
  }
}

interface MiniDocument {
  nodeType: number;
  nodeName: string;
  visibilityState: 'visible' | 'hidden';
  defaultView: unknown;
  activeElement: MiniNode | null;
  documentElement: MiniNode;
  body: MiniNode;
  createElement(tag: string): MiniNode;
  createElementNS(_ns: string, tag: string): MiniNode;
  createTextNode(t: string): MiniNode;
  createComment(t: string): MiniNode;
  addEventListener(t: string, f: (ev: MiniEvent) => void): void;
  removeEventListener(t: string, f: (ev: MiniEvent) => void): void;
}

function installMiniDom() {
  const docListeners: Record<string, Array<(ev: MiniEvent) => void>> = {};
  const winListeners: Record<string, Array<(ev: MiniEvent) => void>> = {};
  const doc = {
    nodeType: 9,
    nodeName: '#document',
    visibilityState: 'visible' as 'visible' | 'hidden',
    defaultView: null as unknown,
    activeElement: null as MiniNode | null,
    oninput: null as unknown,
    documentElement: null as unknown as MiniNode,
    body: null as unknown as MiniNode,
    createElement(tag: string) {
      return new MiniNode(1, tag.toUpperCase(), doc);
    },
    createElementNS(_ns: string, tag: string) {
      return new MiniNode(1, tag.toUpperCase(), doc);
    },
    createTextNode(t: string) {
      const n = new MiniNode(3, '#text', doc);
      n.textContentValue = String(t);
      return n;
    },
    createComment(t: string) {
      const n = new MiniNode(8, '#comment', doc);
      n.textContentValue = String(t);
      return n;
    },
    addEventListener(t: string, f: (ev: MiniEvent) => void) {
      (docListeners[t] ||= []).push(f);
    },
    removeEventListener(t: string, f: (ev: MiniEvent) => void) {
      docListeners[t] = (docListeners[t] || []).filter((x) => x !== f);
    },
  };
  doc.documentElement = new MiniNode(1, 'HTML', doc);
  doc.body = new MiniNode(1, 'BODY', doc);
  doc.documentElement.appendChild(doc.body);

  class FakeIFrame {}
  const win = {
    document: doc,
    navigator: { userAgent: 'node-test' },
    location: { hostname: 'localhost' },
    addEventListener(t: string, f: (ev: MiniEvent) => void) {
      (winListeners[t] ||= []).push(f);
    },
    removeEventListener(t: string, f: (ev: MiniEvent) => void) {
      winListeners[t] = (winListeners[t] || []).filter((x) => x !== f);
    },
    dispatchWindowEvent(type: string) {
      const ev = new MiniEvent(type);
      for (const fn of [...(winListeners[type] || [])]) fn(ev);
    },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    HTMLElement: MiniNode,
    Element: MiniNode,
    Node: MiniNode,
    HTMLIFrameElement: FakeIFrame,
    Event: MiniEvent,
  };
  doc.defaultView = win;

  Object.assign(globalThis, {
    window: win,
    document: doc,
    Node: MiniNode,
    Element: MiniNode,
    HTMLElement: MiniNode,
    HTMLIFrameElement: FakeIFrame,
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  return { doc, win };
}

async function waitTicks(ms = 25) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function runStep3ToStep4Scenario(opts: {
  madhab: MadhabId;
  madhabLabel: string;
  method: CalculationMethodId;
  adjustments: Partial<Record<'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha', number>>;
  simulateClockTicks?: number;
}) {
  const { doc, win } = installMiniDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root = createRoot(container as unknown as Element);

  let refreshCalls = 0;
  let latestProfile: UserProfile = createDefaultProfile();
  let triggerClockTick: (() => void) | null = null;

  function ParentHarness() {
    const [profile, setProfile] = useState<UserProfile>(() => createDefaultProfile());
    const [clockTick, setClockTick] = useState(0);
    const [appsLoading, setAppsLoading] = useState(false);
    const [appsResult, setAppsResult] = useState<InstalledAppsResult>({
      isDemoCatalog: false,
      sourceLabel: 'Installed Android Apps',
      apps: [
        {
          id: 'com.google.android.youtube',
          packageName: 'com.google.android.youtube',
          name: 'YouTube',
          category: 'Video',
          launchable: true,
          installed: true,
        },
        {
          id: 'com.instagram.android',
          packageName: 'com.instagram.android',
          name: 'Instagram',
          category: 'Social',
          launchable: true,
          installed: true,
        },
      ],
    });

    latestProfile = profile;
    triggerClockTick = () => setClockTick((t) => t + 1);
    void clockTick;

    // Intentionally pass a fresh inline function every render (worst-case parent re-render)
    // to prove OnboardingFlow never enters an infinite refresh loop when entering Step 4.
    const unstableOnRefreshInstalledApps = async () => {
      refreshCalls++;
      if (refreshCalls > 15) return; // safety cap so a regression fails fast instead of hanging
      setAppsLoading(true);
      await Promise.resolve();
      setAppsResult((prev) => ({ ...prev, apps: [...prev.apps] }));
      setAppsLoading(false);
    };

    return React.createElement(OnboardingFlow, {
      profile,
      initialStep: 3,
      installedAppsResult: appsResult,
      appsLoading,
      onRefreshInstalledApps: unstableOnRefreshInstalledApps,
      onUpdateDraft: (updater) => setProfile((prev) => updater(prev)),
      onComplete: () => {},
    });
  }

  await React.act(async () => {
    root.render(React.createElement(ParentHarness));
  });

  assert.ok(container.textContent.includes('Step 3 of 7'), 'Should start on Step 3 of 7');
  assert.ok(container.textContent.includes('Prayer calculation'), 'Should render Prayer calculation heading');

  // 1. Change calculation method dropdown
  const selectEl = container.findAll((n) => n.tagName === 'SELECT' && n.attrs.id === 'onb-method')[0];
  assert.ok(selectEl, 'Calculation method select must exist');
  await React.act(async () => {
    selectEl.value = opts.method;
    selectEl.dispatchEvent(new MiniEvent('change', { bubbles: true }));
  });
  assert.equal(latestProfile.prayerSettings.method, opts.method);

  // 2. Select Madhab (Standard or Hanafi)
  const madhabBtn = container.findAll(
    (n) => n.tagName === 'BUTTON' && n.textContent.includes(opts.madhabLabel),
  )[0];
  assert.ok(madhabBtn, `Madhab button "${opts.madhabLabel}" must exist`);
  await React.act(async () => {
    madhabBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
  });
  assert.equal(latestProfile.prayerSettings.madhab, opts.madhab);

  // 3. Apply optional manual minute adjustments
  for (const [key, val] of Object.entries(opts.adjustments)) {
    const inputEl = container.findAll(
      (n) => n.tagName === 'INPUT' && n.attrs.id === `adj-${key}`,
    )[0];
    assert.ok(inputEl, `Adjustment input adj-${key} must exist`);
    await React.act(async () => {
      inputEl._value = String(val);
      const propsKey = Object.keys(inputEl).find((k) => k.startsWith('__reactProps$'));
      const reactProps = propsKey
        ? (inputEl as unknown as Record<string, { onChange?: (e: { target: MiniNode; currentTarget: MiniNode }) => void }>)[propsKey]
        : undefined;
      assert.ok(reactProps?.onChange, `Adjustment input adj-${key} must have an onChange handler`);
      reactProps.onChange({ target: inputEl, currentTarget: inputEl });
    });
    assert.equal(
      latestProfile.prayerSettings.adjustments[key as keyof typeof latestProfile.prayerSettings.adjustments],
      val,
    );
  }

  // Verify prayer schedule computes cleanly for the selected method, madhab, and adjustments
  const computed = computeDailySchedule(
    new Date('2026-12-05T08:00:00Z'),
    latestProfile.location,
    latestProfile.prayerSettings,
    latestProfile.lockSettings,
  );
  assert.equal(computed.prayers.length, 5);

  // 4. Press Continue -> MUST navigate to Step 4 of 7 without freezing or looping
  const continueBtn = container.findAll(
    (n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Continue',
  )[0];
  assert.ok(continueBtn, 'Continue button must exist on Step 3');
  assert.equal(refreshCalls, 0, 'Should not refresh installed apps while on Step 3');

  await React.act(async () => {
    continueBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
    await waitTicks(30);
  });

  assert.ok(
    container.textContent.includes('Step 4 of 7'),
    `Expected Step 4 of 7 after Continue for ${opts.madhab}, got: ${container.textContent.slice(0, 120)}`,
  );
  assert.ok(
    container.textContent.includes('Choose your protected apps'),
    'Expected Step 4 heading to render immediately',
  );
  assert.equal(
    refreshCalls,
    1,
    `Expected exactly 1 installed-apps refresh on entering Step 4 for ${opts.madhab}, got ${refreshCalls} (infinite loop regression!)`,
  );

  // 5. Simulate parent 1-second clock ticks while on Step 4 -> must NOT re-trigger refresh
  const ticks = opts.simulateClockTicks ?? 3;
  for (let i = 0; i < ticks; i++) {
    await React.act(async () => {
      triggerClockTick?.();
      await waitTicks(10);
    });
  }
  assert.equal(
    refreshCalls,
    1,
    `Parent clock ticks while on Step 4 must NOT re-trigger installed-apps refresh (got ${refreshCalls})`,
  );

  // 6. Verify window focus while on Step 4 triggers 1 explicit resume refresh
  await React.act(async () => {
    win.dispatchWindowEvent('focus');
    await waitTicks(20);
  });
  assert.equal(refreshCalls, 2, 'Resuming app window on Step 4 should trigger 1 refresh');

  // 7. Verify navigating Back to Step 3 and pressing Continue again works cleanly
  const backBtn = container.findAll(
    (n) => n.tagName === 'BUTTON' && n.attrs['aria-label'] === 'Previous step',
  )[0];
  assert.ok(backBtn, 'Back button must exist on Step 4');
  await React.act(async () => {
    backBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
    await waitTicks(15);
  });
  assert.ok(container.textContent.includes('Step 3 of 7'));

  const continueAgainBtn = container.findAll(
    (n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Continue',
  )[0];
  await React.act(async () => {
    continueAgainBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
    await waitTicks(30);
  });
  assert.ok(container.textContent.includes('Step 4 of 7'));
  assert.equal(refreshCalls, 3, 'Re-entering Step 4 should trigger 1 refresh (not a loop)');

  // 8. Verify selected Madhab, method, and adjustments persisted across navigation
  assert.equal(latestProfile.prayerSettings.madhab, opts.madhab);
  assert.equal(latestProfile.prayerSettings.method, opts.method);

  await React.act(async () => {
    root.unmount();
  });
}

async function runTests() {
  // Test 1: Standard (Shafi, Maliki, Hanbali) + ISNA + manual adjustments
  await runStep3ToStep4Scenario({
    madhab: 'shafi',
    madhabLabel: 'Standard (Shafi, Maliki, Hanbali)',
    method: 'isna',
    adjustments: { fajr: -2, dhuhr: 0, asr: 3, maghrib: 1, isha: -5 },
    simulateClockTicks: 3,
  });

  // Test 2: Hanafi + Karachi + manual adjustments
  await runStep3ToStep4Scenario({
    madhab: 'hanafi',
    madhabLabel: 'Hanafi',
    method: 'karachi',
    adjustments: { fajr: 2, dhuhr: 1, asr: 5, maghrib: -1, isha: 4 },
    simulateClockTicks: 3,
  });

  // Test 3: Hanafi with default calculation method and zero manual adjustments
  await runStep3ToStep4Scenario({
    madhab: 'hanafi',
    madhabLabel: 'Hanafi',
    method: 'muslim_world_league',
    adjustments: { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
    simulateClockTicks: 2,
  });

  console.log(
    'All PrayFirst Onboarding Step 3 -> Step 4 regression tests passed (Standard & Hanafi, method dropdown, manual adjustments, no refresh loop).',
  );
}

runTests();

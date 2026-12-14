import assert from 'node:assert/strict';
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Country } from 'country-state-city';
import { OnboardingFlow } from '../components/OnboardingFlow.tsx';
import { createDefaultProfile } from './firestoreService.ts';
import {
  cityOptionToLocationConfig,
  getAllCountries,
  getMajorCitiesForCountry,
  resolveCityByNameAndCountry,
  searchCities,
} from './locationService.ts';
import type { InstalledAppsResult } from './nativeAndroidBridge.ts';
import { CALCULATION_METHODS, computeDailySchedule } from './prayerEngine.ts';
import type { UserProfile } from '../types/prayfirst.ts';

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
    if (k === 'value') this._value = String(v);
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
  oninput: unknown;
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
  const doc: MiniDocument = {
    nodeType: 9,
    nodeName: '#document',
    visibilityState: 'visible',
    defaultView: null,
    activeElement: null,
    oninput: null,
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

  class FakeHTMLIFrameElement {}

  const win = {
    document: doc,
    HTMLIFrameElement: FakeHTMLIFrameElement,
    Event: MiniEvent,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener(t: string, f: (ev: MiniEvent) => void) {
      (winListeners[t] ||= []).push(f);
    },
    removeEventListener(t: string, f: (ev: MiniEvent) => void) {
      winListeners[t] = (winListeners[t] || []).filter((x) => x !== f);
    },
    dispatchEvent(ev: MiniEvent) {
      for (const f of [...(winListeners[ev.type] || [])]) f(ev);
      return true;
    },
  };
  doc.defaultView = win;

  const g = globalThis as unknown as Record<string, unknown>;
  g.window = win;
  g.document = doc;
  g.HTMLIFrameElement = FakeHTMLIFrameElement;
  g.IS_REACT_ACT_ENVIRONMENT = true;

  return { doc, win };
}

function invokeReactChange(node: MiniNode, nextValue: string) {
  node._value = nextValue;
  const propsKey = Object.keys(node).find((k) => k.startsWith('__reactProps$'));
  const reactProps = propsKey
    ? (node as unknown as Record<string, { onChange?: (e: { target: MiniNode; currentTarget: MiniNode }) => void }>)[propsKey]
    : undefined;
  assert.ok(reactProps?.onChange, `Expected onChange handler on <${node.tagName} id="${node.attrs.id ?? ''}">`);
  reactProps.onChange({ target: node, currentTarget: node });
}

async function waitTicks(ms = 20) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function testGlobalDatasetIntegrity() {
  const rawAll = Country.getAllCountries();
  const countries = getAllCountries();

  // 1. Every ISO country in the maintained dataset is exposed with no duplicates.
  assert.equal(countries.length, rawAll.length, 'Must expose all ISO countries from country-state-city');
  assert.ok(countries.length >= 245, `Expected full global country list, got ${countries.length}`);

  const seenCodes = new Set<string>();
  const seenNames = new Set<string>();
  for (const country of countries) {
    assert.match(country.isoCode, /^[A-Z]{2}$/, `Invalid ISO code: ${country.isoCode}`);
    assert.ok(country.name.length > 0, `Empty country name for ${country.isoCode}`);
    assert.ok(!seenCodes.has(country.isoCode), `Duplicate ISO code: ${country.isoCode}`);
    assert.ok(!seenNames.has(country.name.toLowerCase()), `Duplicate country name: ${country.name}`);
    seenCodes.add(country.isoCode);
    seenNames.add(country.name.toLowerCase());

    const majors = getMajorCitiesForCountry(country.isoCode);
    assert.ok(majors.length >= 1 && majors.length <= 3, `Expected 1..3 major cities for ${country.isoCode}, got ${majors.length}`);
    const cityLabels = new Set<string>();
    for (const city of majors) {
      assert.equal(city.countryCode, country.isoCode);
      assert.equal(city.countryName, country.name);
      assert.ok(Number.isFinite(city.latitude) && Number.isFinite(city.longitude));
      assert.ok(!cityLabels.has(city.label.toLowerCase()), `Duplicate city label "${city.label}" in ${country.isoCode}`);
      cityLabels.add(city.label.toLowerCase());
      // Valid IANA timezone check
      new Intl.DateTimeFormat('en-US', { timeZone: city.timezone }).format(new Date(0));
    }
  }
}

function testMajorCitiesExamples() {
  const expected: Record<string, string[]> = {
    PK: ['Karachi', 'Lahore', 'Islamabad'],
    US: ['New York', 'Los Angeles', 'Chicago'],
    GB: ['London', 'Manchester', 'Birmingham'],
    IN: ['Mumbai', 'Delhi', 'Bengaluru'],
    SA: ['Riyadh', 'Jeddah', 'Makkah'],
    AE: ['Dubai', 'Abu Dhabi', 'Sharjah'],
    EG: ['Cairo', 'Alexandria', 'Giza'],
    TR: ['Istanbul', 'Ankara', 'Izmir'],
    CA: ['Toronto', 'Montreal', 'Vancouver'],
    AU: ['Sydney', 'Melbourne', 'Brisbane'],
  };

  for (const [code, names] of Object.entries(expected)) {
    const majors = getMajorCitiesForCountry(code);
    assert.deepEqual(
      majors.map((c) => c.name),
      names,
      `Major cities mismatch for ${code}`,
    );
  }

  // Verify multi-timezone accuracy for US major cities
  const usMajors = getMajorCitiesForCountry('US');
  assert.equal(usMajors[0].timezone, 'America/New_York');
  assert.equal(usMajors[1].timezone, 'America/Los_Angeles');
  assert.equal(usMajors[2].timezone, 'America/Chicago');

  // Verify Pakistan timezone accuracy
  for (const pkCity of getMajorCitiesForCountry('PK')) {
    assert.equal(pkCity.timezone, 'Asia/Karachi');
  }
}

function testCitySearchAndCountryDisambiguation() {
  // Search beyond the 3 defaults in Pakistan
  const faisalabad = searchCities('Faisalabad', { countryCode: 'PK' });
  assert.ok(faisalabad.some((c) => c.name === 'Faisalabad' && c.countryCode === 'PK' && c.timezone === 'Asia/Karachi'));

  // Search alias ("Madinah" -> Medina in Saudi Arabia)
  const madinah = searchCities('Madinah', { countryCode: 'SA' });
  assert.ok(madinah.some((c) => c.countryCode === 'SA' && c.timezone === 'Asia/Riyadh'));

  // Global search while a different country is selected (find Houston while PK is selected)
  const houston = searchCities('Houston', { countryCode: 'PK', includeGlobal: true });
  assert.ok(houston.some((c) => c.name === 'Houston' && c.countryCode === 'US' && c.timezone === 'America/Chicago'));

  // Disambiguate same-named cities using country context (Hyderabad exists in both PK and IN!)
  const hydPk = resolveCityByNameAndCountry('Hyderabad', 'PK');
  const hydIn = resolveCityByNameAndCountry('Hyderabad', 'IN');
  assert.ok(hydPk && hydIn, 'Hyderabad must resolve separately for Pakistan and India');
  assert.equal(hydPk.countryCode, 'PK');
  assert.equal(hydPk.timezone, 'Asia/Karachi');
  assert.equal(hydIn.countryCode, 'IN');
  assert.equal(hydIn.timezone, 'Asia/Kolkata');
  assert.notEqual(hydPk.latitude, hydIn.latitude);

  // Search "Hyderabad" returns both with distinct labels and no duplicates
  const hydSearch = searchCities('Hyderabad', { countryCode: 'PK', includeGlobal: true });
  assert.ok(hydSearch.some((c) => c.countryCode === 'PK'));
  assert.ok(hydSearch.some((c) => c.countryCode === 'IN'));
  const labels = hydSearch.map((c) => c.label.toLowerCase());
  assert.equal(new Set(labels).size, labels.length, 'Search results must not contain duplicate labels');
}

function testPrayerTimingsUseCityCoordinatesAndTimezone() {
  const refDate = new Date('2026-12-05T12:00:00Z');
  const baseProfile = createDefaultProfile();
  const uiskSettings = { ...baseProfile.prayerSettings, method: 'karachi' as const, madhab: 'hanafi' as const };

  const karachi = getMajorCitiesForCountry('PK')[0];
  const nyc = getMajorCitiesForCountry('US')[0];
  const la = getMajorCitiesForCountry('US')[1];

  const schedKarachi = computeDailySchedule(refDate, cityOptionToLocationConfig(karachi), uiskSettings, baseProfile.lockSettings);
  const schedNyc = computeDailySchedule(refDate, cityOptionToLocationConfig(nyc), uiskSettings, baseProfile.lockSettings);
  const schedLa = computeDailySchedule(refDate, cityOptionToLocationConfig(la), uiskSettings, baseProfile.lockSettings);

  assert.equal(schedKarachi.timezone, 'Asia/Karachi');
  assert.equal(schedNyc.timezone, 'America/New_York');
  assert.equal(schedLa.timezone, 'America/Los_Angeles');

  assert.equal(schedKarachi.prayers.length, 5);
  assert.equal(schedNyc.prayers.length, 5);
  assert.equal(schedLa.prayers.length, 5);

  // Absolute Fajr instants must differ significantly across longitudes/timezones
  assert.notEqual(schedKarachi.prayers[0].time.getTime(), schedNyc.prayers[0].time.getTime());
  assert.notEqual(schedNyc.prayers[0].time.getTime(), schedLa.prayers[0].time.getTime());
}

async function testInteractiveOnboardingCountryCityAndUiskPersistence() {
  const { doc } = installMiniDom();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root = createRoot(container as unknown as Element);

  let latestProfile: UserProfile = createDefaultProfile();
  const emptyApps: InstalledAppsResult = {
    isDemoCatalog: false,
    sourceLabel: 'Installed Android Apps',
    apps: [],
  };

  function Harness() {
    const [profile, setProfile] = useState<UserProfile>(() => createDefaultProfile());
    latestProfile = profile;
    return React.createElement(OnboardingFlow, {
      profile,
      initialStep: 2,
      installedAppsResult: emptyApps,
      onRefreshInstalledApps: async () => {},
      onUpdateDraft: (updater) => setProfile((prev) => updater(prev)),
      onComplete: () => {},
    });
  }

  await React.act(async () => {
    root.render(React.createElement(Harness));
  });

  // 1. Country dropdown contains all 250 countries with ISO codes
  const countrySelect = container.findAll((n) => n.tagName === 'SELECT' && n.attrs.id === 'onb-country')[0];
  assert.ok(countrySelect, 'Country selector #onb-country must exist on Step 2');
  assert.equal(countrySelect.options.length, getAllCountries().length);
  assert.ok(countrySelect.options.some((o) => o.attrs.value === 'PK' && o.textContent.includes('Pakistan (PK)')));

  // 2. Select Pakistan -> shows Karachi, Lahore, Islamabad
  await React.act(async () => {
    invokeReactChange(countrySelect, 'PK');
  });
  assert.ok(container.textContent.includes('Karachi, Pakistan'));
  assert.ok(container.textContent.includes('Lahore, Pakistan'));
  assert.ok(container.textContent.includes('Islamabad, Pakistan'));

  // Click Islamabad -> updates location with country context & timezone
  const islamabadBtn = container.findAll((n) => n.tagName === 'BUTTON' && n.textContent.includes('Islamabad, Pakistan'))[0];
  assert.ok(islamabadBtn);
  await React.act(async () => {
    islamabadBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
  });
  assert.equal(latestProfile.location.label, 'Islamabad, Pakistan');
  assert.equal(latestProfile.location.countryCode, 'PK');
  assert.equal(latestProfile.location.countryName, 'Pakistan');
  assert.equal(latestProfile.location.cityName, 'Islamabad');
  assert.equal(latestProfile.location.timezone, 'Asia/Karachi');

  // 3. Search for a city beyond the 3 defaults (Faisalabad)
  const searchInput = container.findAll((n) => n.tagName === 'INPUT' && n.attrs.id === 'onb-city-search')[0];
  assert.ok(searchInput);
  await React.act(async () => {
    invokeReactChange(searchInput, 'Faisalabad');
  });
  assert.ok(container.textContent.includes('Faisalabad, Pakistan'));

  // 4. Advance Step 2 -> Step 3 and select UISK (karachi) + Hanafi + manual adjustment
  const continueBtn2 = container.findAll((n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Continue')[0];
  await React.act(async () => {
    continueBtn2.dispatchEvent(new MiniEvent('click', { bubbles: true }));
  });
  assert.ok(container.textContent.includes('Step 3 of 7'));

  const methodSelect = container.findAll((n) => n.tagName === 'SELECT' && n.attrs.id === 'onb-method')[0];
  assert.ok(methodSelect);
  assert.equal(methodSelect.options.length, CALCULATION_METHODS.length);
  assert.ok(methodSelect.options.some((o) => o.attrs.value === 'karachi'));

  await React.act(async () => {
    invokeReactChange(methodSelect, 'karachi');
  });
  assert.equal(latestProfile.prayerSettings.method, 'karachi');

  const hanafiBtn = container.findAll((n) => n.tagName === 'BUTTON' && n.textContent.includes('Hanafi'))[0];
  await React.act(async () => {
    hanafiBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
  });
  assert.equal(latestProfile.prayerSettings.madhab, 'hanafi');

  const asrAdj = container.findAll((n) => n.tagName === 'INPUT' && n.attrs.id === 'adj-asr')[0];
  await React.act(async () => {
    invokeReactChange(asrAdj, '3');
  });
  assert.equal(latestProfile.prayerSettings.adjustments.asr, 3);

  // 5. Navigate Step 3 -> Step 4 -> Back to Step 3 -> Back to Step 2
  const continueBtn3 = container.findAll((n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Continue')[0];
  await React.act(async () => {
    continueBtn3.dispatchEvent(new MiniEvent('click', { bubbles: true }));
    await waitTicks(20);
  });
  assert.ok(container.textContent.includes('Step 4 of 7'));
  assert.equal(latestProfile.prayerSettings.method, 'karachi');

  const backTo3 = container.findAll((n) => n.tagName === 'BUTTON' && n.attrs['aria-label'] === 'Previous step')[0];
  await React.act(async () => {
    backTo3.dispatchEvent(new MiniEvent('click', { bubbles: true }));
  });
  assert.equal(latestProfile.prayerSettings.method, 'karachi');

  const backTo2 = container.findAll((n) => n.tagName === 'BUTTON' && n.attrs['aria-label'] === 'Previous step')[0];
  await React.act(async () => {
    backTo2.dispatchEvent(new MiniEvent('click', { bubbles: true }));
  });

  // 6. Verify UISK stays selected & available when switching to USA, UK, Saudi Arabia, and Japan
  for (const [iso, expectedCity, expectedTz] of [
    ['US', 'New York, United States', 'America/New_York'],
    ['GB', 'Manchester, United Kingdom', 'Europe/London'],
    ['SA', 'Makkah, Saudi Arabia', 'Asia/Riyadh'],
    ['JP', 'Tokyo, Japan', 'Asia/Tokyo'],
  ] as const) {
    const cSelect = container.findAll((n) => n.tagName === 'SELECT' && n.attrs.id === 'onb-country')[0];
    await React.act(async () => {
      invokeReactChange(cSelect, iso);
    });
    const cityBtn = container.findAll((n) => n.tagName === 'BUTTON' && n.textContent.includes(expectedCity))[0];
    assert.ok(cityBtn, `Expected major city "${expectedCity}" for ${iso}`);
    await React.act(async () => {
      cityBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
    });
    assert.equal(latestProfile.location.countryCode, iso);
    assert.equal(latestProfile.location.timezone, expectedTz);
    // Changing country/city MUST NEVER reset UISK!
    assert.equal(latestProfile.prayerSettings.method, 'karachi', `UISK must remain selected after choosing ${iso}`);

    // Verify UISK is still present and enabled in Step 3
    const nextBtn = container.findAll((n) => n.tagName === 'BUTTON' && n.textContent.trim() === 'Continue')[0];
    await React.act(async () => {
      nextBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
    });
    const mSelect = container.findAll((n) => n.tagName === 'SELECT' && n.attrs.id === 'onb-method')[0];
    assert.equal(mSelect.options.length, CALCULATION_METHODS.length, `All methods must be shown for ${iso}`);
    const uiskOpt = mSelect.options.find((o) => o.attrs.value === 'karachi');
    assert.ok(uiskOpt && !uiskOpt.disabled, `UISK must be selectable for ${iso}`);
    assert.equal(latestProfile.prayerSettings.method, 'karachi');

    const prevBtn = container.findAll((n) => n.tagName === 'BUTTON' && n.attrs['aria-label'] === 'Previous step')[0];
    await React.act(async () => {
      prevBtn.dispatchEvent(new MiniEvent('click', { bubbles: true }));
    });
  }

  await React.act(async () => {
    root.unmount();
  });
}

async function runTests() {
  testGlobalDatasetIntegrity();
  testMajorCitiesExamples();
  testCitySearchAndCountryDisambiguation();
  testPrayerTimingsUseCityCoordinatesAndTimezone();
  await testInteractiveOnboardingCountryCityAndUiskPersistence();
  console.log(
    `All PrayFirst global country (${getAllCountries().length}), 3-major-city, city search, and worldwide UISK calculation method tests passed.`,
  );
}

void runTests();

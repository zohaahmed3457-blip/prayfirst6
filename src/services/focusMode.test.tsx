import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FocusView } from '../components/FocusView';
import { createDefaultProfile } from './firestoreService';
import {
  FOCUS_DURATION_PRESETS,
  reconcileFocusSessionsState,
  validateFocusDuration,
} from './focusModeEngine';
import { createAndroidBridge } from './nativeAndroidBridge';
import type { FocusSessionRecord, SelectableAppItem } from '../types/prayfirst';

function renderToPlainText(element: React.ReactElement): string {
  return renderToStaticMarkup(element)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function runFocusModeTests() {
  const sampleApps: SelectableAppItem[] = [
    {
      id: 'com.google.android.youtube',
      packageName: 'com.google.android.youtube',
      name: 'YouTube',
      category: 'Video',
      launchable: true,
      installed: true,
    },
    {
      id: 'com.zhiliaoapp.musically',
      packageName: 'com.zhiliaoapp.musically',
      name: 'TikTok',
      category: 'Video',
      launchable: true,
      installed: true,
    },
  ];
  const profile = createDefaultProfile();
  profile.protectedAppIds = ['com.google.android.youtube'];

  // 1. Duration presets include 15, 25, 30, 45, 60, 90 and custom validation
  assert.deepEqual([...FOCUS_DURATION_PRESETS], [15, 25, 30, 45, 60, 90]);
  assert.equal(validateFocusDuration(25).valid, true);
  assert.equal(validateFocusDuration(0).valid, false);
  assert.equal(validateFocusDuration(-10).valid, false);
  assert.equal(validateFocusDuration(481).valid, false);
  assert.equal(validateFocusDuration(12.5).valid, false);

  // 2. Inactive FocusView shows Focus Mode OFF, duration options, selected apps, and Start Focus Mode button
  const inactiveText = renderToPlainText(
    React.createElement(FocusView, {
      profile,
      sessions: [],
      isNativeAndroid: true,
      availableApps: sampleApps,
      initialDurationMinutes: 30,
      now: new Date('2026-12-01T16:00:00Z'),
      onStartSession: () => {},
      onEndSession: () => {},
    }),
  );
  assert.ok(inactiveText.includes('Focus Mode OFF'));
  for (const label of ['15m', '25m', '30m', '45m', '60m', '90m', 'Custom']) {
    assert.ok(inactiveText.includes(label), `Expected ${label} preset in FocusView`);
  }
  assert.ok(inactiveText.includes('Selected: 30 minutes'));
  assert.ok(inactiveText.includes('YouTube'));
  assert.ok(inactiveText.includes('TikTok'));
  assert.ok(inactiveText.includes('Start Focus Mode'));

  // 3. Active FocusView shows Focus Mode ON, live countdown, end time, protected apps, and Finish Focus Mode
  const activeSession: FocusSessionRecord = {
    id: 'focus_active_1',
    userId: 'u1',
    category: 'quran',
    durationMinutes: 25,
    blockedAppIds: ['com.google.android.youtube'],
    status: 'active',
    startedAtIso: '2026-12-01T16:00:00.000Z',
    expiresAtIso: '2026-12-01T16:25:00.000Z',
  };
  const activeText = renderToPlainText(
    React.createElement(FocusView, {
      profile,
      sessions: [activeSession],
      isNativeAndroid: true,
      availableApps: sampleApps,
      now: new Date('2026-12-01T16:10:00.000Z'),
      onStartSession: () => {},
      onEndSession: () => {},
    }),
  );
  assert.ok(activeText.includes('Focus Mode ON'));
  assert.ok(activeText.includes('00:15:00'));
  assert.ok(activeText.includes('YouTube'));
  assert.ok(activeText.includes('Finish Focus Mode'));

  // 4. Native bridge start/stop/state/pending events stay authoritative and never fake active if unavailable
  const unavailableBridge = createAndroidBridge(() => undefined);
  const unavailableStart = await unavailableBridge.startNativeFocusSession({
    sessionId: 'f_unavail',
    category: 'study',
    durationMinutes: 25,
    protectedPackages: ['com.google.android.youtube'],
  });
  assert.equal(unavailableStart.nativeAvailable, false);
  assert.equal(unavailableStart.active, false);

  let nativeActive = false;
  let storedNativeJson = JSON.stringify({ nativeAvailable: true, active: false });
  let storedPendingJson = '[]';
  let ackedEventId = '';

  const workingBridge = createAndroidBridge(() => ({
    startFocusSession: (payloadJson: string) => {
      const parsed = JSON.parse(payloadJson);
      nativeActive = true;
      storedNativeJson = JSON.stringify({
        nativeAvailable: true,
        active: true,
        sessionId: parsed.sessionId,
        category: parsed.category,
        durationMinutes: parsed.durationMinutes,
        protectedPackages: parsed.protectedPackages,
        startedAtIso: '2026-12-01T16:00:00.000Z',
        expiresAtIso: '2026-12-01T16:25:00.000Z',
        startedAtMs: Date.parse('2026-12-01T16:00:00.000Z'),
        expiresAtMs: Date.parse('2026-12-01T16:25:00.000Z'),
        remainingMs: 25 * 60_000,
      });
      return storedNativeJson;
    },
    stopFocusSession: () => {
      nativeActive = false;
      storedNativeJson = JSON.stringify({ nativeAvailable: true, active: false });
      return storedNativeJson;
    },
    getFocusSessionStateJson: () => storedNativeJson,
    getPendingFocusEventsJson: () => storedPendingJson,
    acknowledgePendingFocusEvent: (id: string) => {
      ackedEventId = id;
    },
  }));

  const startedNative = await workingBridge.startNativeFocusSession({
    sessionId: 'focus_native_25',
    category: 'quran',
    durationMinutes: 25,
    protectedPackages: ['com.google.android.youtube'],
  });
  assert.equal(startedNative.nativeAvailable, true);
  assert.equal(startedNative.active, true);
  assert.equal(nativeActive, true);

  // 5. Stale web 'active' session is immediately cleared if native reports inactive
  const staleCleared = reconcileFocusSessionsState({
    sessions: [activeSession],
    userId: 'u1',
    isNativeAndroid: true,
    nativeState: { nativeAvailable: false, active: false },
    nowMs: Date.parse('2026-12-01T16:05:00.000Z'),
  });
  assert.equal(staleCleared.changed, true);
  assert.equal(staleCleared.sessions[0].status, 'cancelled');

  // 6. Native overlay Finish Mode event or auto-expiry event synchronizes cleanly into WebView sessions
  storedPendingJson = JSON.stringify([
    {
      eventId: 'focus_evt_1',
      sessionId: 'focus_active_1',
      category: 'quran',
      durationMinutes: 25,
      blockedAppIds: ['com.google.android.youtube'],
      startedAtIso: '2026-12-01T16:00:00.000Z',
      endedAtIso: '2026-12-01T16:25:00.000Z',
      status: 'completed',
    },
  ]);
  const pendingEvents = await workingBridge.getPendingNativeFocusEvents();
  assert.equal(pendingEvents.length, 1);
  await workingBridge.acknowledgeNativeFocusEvent(pendingEvents[0].eventId);
  assert.equal(ackedEventId, 'focus_evt_1');

  const syncedAfterNativeExpiry = reconcileFocusSessionsState({
    sessions: [activeSession],
    userId: 'u1',
    isNativeAndroid: true,
    nativeState: { nativeAvailable: true, active: false },
    pendingEvents,
    nowMs: Date.parse('2026-12-01T16:25:01.000Z'),
  });
  assert.equal(syncedAfterNativeExpiry.changed, true);
  assert.equal(syncedAfterNativeExpiry.sessions[0].status, 'completed');
  assert.equal(syncedAfterNativeExpiry.sessions[0].endedAtIso, '2026-12-01T16:25:00.000Z');

  // 7. Stopped early via native bridge sets active=false
  const stoppedNative = await workingBridge.stopNativeFocusSession('focus_native_25', 'cancelled');
  assert.equal(stoppedNative.active, false);
  assert.equal(nativeActive, false);

  console.log('All PrayFirst Focus Mode tests passed (7 scenario suites verified).');
}

void runFocusModeTests();

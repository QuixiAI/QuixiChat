import { useState } from "react";
import type { InteractionPreferences, SendKey, ThemeName } from "@quixi/core/contracts";
import { THEME_NAMES } from "@quixi/core/contracts";
const THEME_LABELS: Record<ThemeName, string> = { "warm-reading": "Warm Reading", "cool-minimal": "Cool Minimal", "compact-ops": "Compact Ops", terminal: "Terminal", bubbles: "Bubbles", focus: "Focus" };
import type { PreferenceController, PreferenceSnapshot } from "./controller.ts";
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';

export function PreferencesPanel({ controller, snapshot, onboarding }: { controller: PreferenceController; snapshot: PreferenceSnapshot; onboarding?: { completedAt: number | null; busy: boolean; showAgain(): Promise<void> } }) {
  const focus = useFocusRecovery();
  const disabled = !snapshot.ready || snapshot.busy;
  const [edited, setEdited] = useState(false);
  const update = (change: Partial<InteractionPreferences>) => { setEdited(true); void controller.setInteractionPreferences({
    showTimestamps: snapshot.value.showTimestamps,
    showModelBadges: snapshot.value.showModelBadges,
    composerLayout: snapshot.value.composerLayout,
    modelSwitcherStyle: snapshot.value.modelSwitcherStyle,
    ...change,
  }); };
  return <section className="preferences-page page-card" aria-label="Preferences" ref={focus.rootRef} onFocusCapture={focus.onFocusCapture}>
    <h1 ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Preferences</h1>
    <h2>Appearance</h2><label htmlFor="theme-preference">Theme</label>
    <select id="theme-preference" value={snapshot.value.theme} disabled={disabled}
      onChange={event => { setEdited(true); void controller.setTheme(event.target.value as ThemeName); }}>
      {THEME_NAMES.map(name => <option key={name} value={name}>{THEME_LABELS[name]}</option>)}
    </select>
    <h2>Writing & reading</h2><label htmlFor="send-key-preference">Send key</label>
      <select id="send-key-preference" value={snapshot.value.sendKey} disabled={disabled}
        onChange={event => { setEdited(true); void controller.setSendKey(event.target.value as SendKey); }}>
        <option value="mod-enter">⌘ / Ctrl + Enter</option>
        <option value="enter">Enter (Shift + Enter for a new line)</option>
      </select>
    <label className="checkbox"><input type="checkbox" checked={snapshot.value.showTimestamps} disabled={disabled}
      onChange={event => update({ showTimestamps: event.target.checked })} /> Show message timestamps</label>
    <label className="checkbox"><input type="checkbox" checked={snapshot.value.showModelBadges} disabled={disabled}
      onChange={event => update({ showModelBadges: event.target.checked })} /> Show model badges</label>
    <label htmlFor="composer-layout-preference">Composer layout</label>
    <select id="composer-layout-preference" value={snapshot.value.composerLayout} disabled={disabled}
      onChange={event => update({ composerLayout: event.target.value as InteractionPreferences["composerLayout"] })}>
      <option value="comfortable">Comfortable</option>
      <option value="compact">Compact</option>
    </select>
    <label htmlFor="model-switcher-preference">Model switcher style</label>
    <select id="model-switcher-preference" value={snapshot.value.modelSwitcherStyle} disabled={disabled}
      onChange={event => update({ modelSwitcherStyle: event.target.value as InteractionPreferences["modelSwitcherStyle"] })}>
      <option value="select">Dropdown</option>
      <option value="list">Model list</option>
    </select>
    <p role="status">{snapshot.busy ? "Saving…" : snapshot.ready ? edited ? "Saved" : "" : "Preferences are unavailable."}</p>
    {(!snapshot.ready || snapshot.error) && <button disabled={snapshot.busy} onClick={() => void controller.refresh()}>Reload preferences</button>}
    {onboarding?.completedAt === null && <p><button disabled={onboarding.busy} onClick={() => void onboarding.showAgain()}>Continue setup</button></p>}
  </section>;
}

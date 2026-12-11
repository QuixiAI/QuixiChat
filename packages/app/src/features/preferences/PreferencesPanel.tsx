import { useState } from "react";
import type { InteractionPreferences, ThemeName } from "@quixi/core/contracts";
import { THEME_NAMES } from "@quixi/core/contracts";
const THEME_LABELS: Record<ThemeName, string> = { "warm-reading": "Warm Dark", "cool-minimal": "Slate", "compact-ops": "Compact", terminal: "Terminal", bubbles: "Bubbles", focus: "Focus" };
import type { PreferenceController, PreferenceSnapshot } from "./controller.ts";
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';
import "./preferences.css";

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
  const statusText = snapshot.busy ? "Saving…" : snapshot.ready ? edited ? "Saved" : "" : "Preferences are unavailable.";
  const statusTone = !snapshot.ready ? "is-danger" : snapshot.busy ? "is-neutral" : "";
  return <section className="preferences-page page-card quixi-settings-page" aria-label="Preferences" ref={focus.rootRef} onFocusCapture={focus.onFocusCapture}>
    <div className="settings-header">
      <div className="settings-header-copy">
        <h1 ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Preferences</h1>
        <p className="settings-subtitle">Choose your theme and how messages appear.</p>
      </div>
      <p role="status" className={`settings-status-pill ${statusTone}`}>{statusText}</p>
    </div>

    <div className="settings-group">
      <h2 className="settings-group-title">Appearance</h2>
      <div className="settings-card">
        <div className="settings-row">
          <div className="settings-row-copy">
            <label className="settings-row-label" htmlFor="theme-preference">Theme</label>
            <p className="settings-row-desc">Choose the visual palette and reading rhythm.</p>
          </div>
          <div className="settings-row-control">
            <select id="theme-preference" value={snapshot.value.theme} disabled={disabled}
              onChange={event => { setEdited(true); void controller.setTheme(event.target.value as ThemeName); }}>
              {THEME_NAMES.map(name => <option key={name} value={name}>{THEME_LABELS[name]}</option>)}
            </select>
          </div>
        </div>
      </div>
    </div>

    <div className="settings-group">
      <h2 className="settings-group-title">Writing &amp; reading</h2>
      <div className="settings-card">
        <div className="settings-row is-toggle">
          <div className="settings-row-copy">
            <label className="settings-row-label" htmlFor="show-timestamps-preference">Show message timestamps</label>
            <p className="settings-row-desc">Display sent and received times beside messages.</p>
          </div>
          <div className="settings-row-control">
            <input id="show-timestamps-preference" className="quixi-switch" type="checkbox" checked={snapshot.value.showTimestamps} disabled={disabled}
              onChange={event => update({ showTimestamps: event.target.checked })} />
          </div>
        </div>
        <div className="settings-row is-toggle">
          <div className="settings-row-copy">
            <label className="settings-row-label" htmlFor="show-model-badges-preference">Show model badges</label>
            <p className="settings-row-desc">Label assistant replies with the model that generated them.</p>
          </div>
          <div className="settings-row-control">
            <input id="show-model-badges-preference" className="quixi-switch" type="checkbox" checked={snapshot.value.showModelBadges} disabled={disabled}
              onChange={event => update({ showModelBadges: event.target.checked })} />
          </div>
        </div>
      </div>
    </div>

    <div className="settings-group is-secondary">
      <h2 className="settings-group-title">Layout options</h2>
      <div className="settings-card settings-card-compact">
        <div className="settings-row">
          <div className="settings-row-copy">
            <label className="settings-row-label" htmlFor="composer-layout-preference">Composer layout</label>
            <p className="settings-row-desc">Choose comfortable or compact spacing in the message box.</p>
          </div>
          <div className="settings-row-control">
            <select id="composer-layout-preference" value={snapshot.value.composerLayout} disabled={disabled}
              onChange={event => update({ composerLayout: event.target.value as InteractionPreferences["composerLayout"] })}>
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </select>
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row-copy">
            <label className="settings-row-label" htmlFor="model-switcher-preference">Model switcher style</label>
            <p className="settings-row-desc">Pick models from a dropdown or an inline list.</p>
          </div>
          <div className="settings-row-control">
            <select id="model-switcher-preference" value={snapshot.value.modelSwitcherStyle} disabled={disabled}
              onChange={event => update({ modelSwitcherStyle: event.target.value as InteractionPreferences["modelSwitcherStyle"] })}>
              <option value="select">Dropdown</option>
              <option value="list">Model list</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    {(!snapshot.ready || snapshot.error || onboarding?.completedAt === null) && <div className="settings-footer-bar">
      {(!snapshot.ready || snapshot.error) && <button className="settings-btn-secondary" disabled={snapshot.busy} onClick={() => void controller.refresh()}>Reload preferences</button>}
      {onboarding?.completedAt === null && <button className="settings-btn-secondary" disabled={onboarding.busy} onClick={() => void onboarding.showAgain()}>Continue setup</button>}
    </div>}
  </section>;
}

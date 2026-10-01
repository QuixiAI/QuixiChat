import { useId } from 'react';

interface Props {
  providers: readonly { id: string; label: string; models: readonly { id: string; name: string; availability?: string }[] }[];
  providerId: string;
  modelId: string;
  list: boolean;
  disabled: boolean;
  onSelect(providerId: string, modelId: string): void;
}

/** One choice across providers, without resetting the current conversation. */
export function ChatModelPicker({ providers, providerId, modelId, list, disabled, onSelect }: Props) {
  const group = useId();
  const selected = JSON.stringify([providerId, modelId]);
  const known = providers.some(provider => provider.id === providerId && provider.models.some(model => model.id === modelId));
  const placeholder = modelId ? `${providerId} · ${modelId} (not connected)` : 'Choose a model';
  if (list) return <fieldset className="model-switcher-list chat-model-picker" disabled={disabled}>
    <legend>Model for this conversation</legend>
    {!known && <p role="status">{placeholder}</p>}
    {providers.map(provider => <div key={provider.id}><strong>{provider.label}</strong>
      {provider.models.map(model => <label key={model.id}><input type="radio" name={group}
        checked={provider.id === providerId && model.id === modelId}
        onChange={() => onSelect(provider.id, model.id)} />{model.name}{model.availability && model.availability!=='loaded' ? ` (${model.availability})` : ''}</label>)}
    </div>)}
  </fieldset>;
  return <label className="chat-model-picker"><span>Model</span>
    <select aria-label="Model" value={known ? selected : ''} disabled={disabled}
      onChange={event => { const [provider, model] = JSON.parse(event.target.value) as [string, string]; onSelect(provider, model); }}>
      {!known && <option value="" disabled>{placeholder}</option>}
      {providers.map(provider => <optgroup key={provider.id} label={provider.label}>
        {provider.models.map(model => <option key={model.id} value={JSON.stringify([provider.id, model.id])}>{provider.label} · {model.name}{model.availability && model.availability!=='loaded' ? ` (${model.availability})` : ''}</option>)}
      </optgroup>)}
    </select>
  </label>;
}

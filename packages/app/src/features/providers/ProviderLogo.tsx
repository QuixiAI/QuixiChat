const logos: Record<string, string> = {
  local: new URL('./logos/local.svg', import.meta.url).href,
  llamacpp: new URL('./logos/llamacpp.svg', import.meta.url).href,
  ollama: new URL('./logos/ollama.svg', import.meta.url).href,
  lmstudio: new URL('./logos/lmstudio.svg', import.meta.url).href,
  openai: new URL('./logos/openai.svg', import.meta.url).href,
  anthropic: new URL('./logos/anthropic.svg', import.meta.url).href,
  deepseek: new URL('./logos/deepseek.svg', import.meta.url).href,
  zai: new URL('./logos/zai.svg', import.meta.url).href,
  kimi: new URL('./logos/kimi.svg', import.meta.url).href,
  gemini: new URL('./logos/gemini.svg', import.meta.url).href,
  grok: new URL('./logos/grok.svg', import.meta.url).href,
  mistral: new URL('./logos/mistral.svg', import.meta.url).href,
  groq: new URL('./logos/groq.svg', import.meta.url).href,
  qwen: new URL('./logos/qwen.svg', import.meta.url).href,
};
export function ProviderLogo({ id }: { id: string }) {
  if (id === 'openrouter') {
    const source = new URL('./logos/openrouter-sprite.png', import.meta.url).href;
    return <span className="provider-logo provider-logo-openrouter" aria-hidden="true"><span className="provider-logo-openrouter-mark" style={{ backgroundImage: `url(${JSON.stringify(source)})` }} /></span>;
  }
  const source = logos[id] ?? logos.local;
  return <span className={`provider-logo provider-logo-${id}`} aria-hidden="true" style={{ maskImage: `url(${JSON.stringify(source)})`, WebkitMaskImage: `url(${JSON.stringify(source)})` }} />;
}

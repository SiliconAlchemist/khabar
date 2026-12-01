export const localModels = {
  qwen: { endpoint: 'http://127.0.0.1:8081/v1', model: 'khabar-qwen' },
  inkling: { endpoint: 'http://127.0.0.1:8082/v1', model: 'inkling-2-mini-ud-iq3-xxs' }
};

export function modelConfig(env) {
  const profile = env.KHABAR_LLM_PROFILE?.trim();
  if (profile) {
    if (!Object.hasOwn(localModels, profile)) throw new Error('KHABAR_LLM_PROFILE must be qwen or inkling');
    return localModels[profile];
  }
  return {
    endpoint: (env.KHABAR_LLM_BASE_URL ?? localModels.qwen.endpoint).replace(/\/+$/, ''),
    model: env.KHABAR_LLM_MODEL ?? localModels.qwen.model,
    key: env.KHABAR_LLM_API_KEY
  };
}

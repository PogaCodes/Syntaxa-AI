const PROVIDERS = [
  { id: "openrouter", name: "OpenRouter", auth: false, description: "Unified catalog with pricing and free-model variants." },
  { id: "groq", name: "Groq", auth: true, description: "Models available to the configured Groq account." },
  { id: "gemini", name: "Google Gemini", auth: true, description: "Models available to the configured Google AI account." },
  { id: "deepseek", name: "DeepSeek", auth: true, description: "Official DeepSeek model list and capability metadata." },
  { id: "mistral", name: "Mistral AI", auth: true, description: "Models available to the configured Mistral account." },
  { id: "cohere", name: "Cohere", auth: true, description: "Models and endpoint support available to the account." },
  { id: "cloudflare", name: "Cloudflare Workers AI", auth: true, description: "Workers AI catalog for the configured Cloudflare account." },
  { id: "nvidia", name: "NVIDIA NIM", auth: true, description: "Models listed by NVIDIA's hosted inference endpoint." },
  { id: "sambanova", name: "SambaNova", auth: false, supported: false, description: "No supported public model-list endpoint is currently exposed; discoverable models may still appear through OpenRouter." }
];

const ENV_KEYS = {
  openrouter: "OPENROUTER_API_KEY",
  groq: "GROQ_API_KEY",
  gemini: "GEMINI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  mistral: "MISTRAL_API_KEY",
  cohere: "COHERE_API_KEY",
  cloudflare: "CLOUDFLARE_API_TOKEN",
  nvidia: "NVIDIA_API_KEY"
};

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function modalities(values) {
  return Array.isArray(values) ? values.filter(value => typeof value === "string") : [];
}

function pricing(prompt, completion, canVerify) {
  const input = numberOrNull(prompt);
  const output = numberOrNull(completion);
  if (input === null || output === null) {
    return { inputPerMillion: null, outputPerMillion: null, status: "unknown", isFree: null };
  }
  const inputPerMillion = input * 1_000_000;
  const outputPerMillion = output * 1_000_000;
  const isFree = input === 0 && output === 0;
  return {
    inputPerMillion,
    outputPerMillion,
    status: isFree ? "free" : "paid",
    isFree
  };
}

function normalizeOpenRouter(model, timestamp) {
  const price = pricing(model.pricing && model.pricing.prompt, model.pricing && model.pricing.completion, true);
  return {
    providerId: "openrouter",
    providerName: "OpenRouter",
    publisher: String(model.id || "").split("/")[0] || "Unknown",
    id: String(model.id || ""),
    name: model.name || model.id || "Unnamed model",
    description: model.description || "",
    contextLength: numberOrNull(model.context_length),
    maxOutputTokens: numberOrNull(model.top_provider && model.top_provider.max_completion_tokens),
    inputModalities: modalities(model.architecture && model.architecture.input_modalities),
    outputModalities: modalities(model.architecture && model.architecture.output_modalities),
    inputPerMillion: price.inputPerMillion,
    outputPerMillion: price.outputPerMillion,
    pricingStatus: price.status,
    isFree: price.isFree,
    deprecated: Boolean(model.deprecated || model.status === "deprecated"),
    source: "OpenRouter public model catalog",
    verifiedAt: timestamp
  };
}

function normalizeGeneric(providerId, providerName, model, timestamp) {
  const id = String(model.id || model.name || "");
  const prompt = model.pricing && model.pricing.prompt;
  const completion = model.pricing && model.pricing.completion;
  const price = pricing(prompt, completion, Boolean(model.pricing));
  const input = model.input_modalities || (model.architecture && model.architecture.input_modalities);
  const output = model.output_modalities || (model.architecture && model.architecture.output_modalities);
  return {
    providerId,
    providerName,
    publisher: model.owned_by || model.publisher || providerName,
    id,
    name: model.display_name || model.displayName || model.name || id,
    description: model.description || "",
    contextLength: numberOrNull(model.context_window || model.context_length || model.max_context_length || model.inputTokenLimit),
    maxOutputTokens: numberOrNull(model.max_output_tokens || model.max_completion_tokens || model.outputTokenLimit),
    inputModalities: modalities(input),
    outputModalities: modalities(output),
    inputPerMillion: price.inputPerMillion,
    outputPerMillion: price.outputPerMillion,
    pricingStatus: price.status,
    isFree: price.isFree,
    deprecated: Boolean(model.is_deprecated || model.deprecated || model.archived),
    source: providerName + " model API",
    verifiedAt: timestamp
  };
}

async function getJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data && data.error && (data.error.message || data.error) || data.message;
      throw new Error(typeof message === "string" ? message : "HTTP " + response.status);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function bearer(key) {
  return key ? { Authorization: "Bearer " + key } : {};
}

async function fetchProvider(provider, key, settings) {
  const timestamp = new Date().toISOString();
  let raw = [];
  if (provider.id === "openrouter") {
    const data = await getJson("https://openrouter.ai/api/v1/models", bearer(key));
    raw = data.data || [];
    return raw.filter(model => model && model.id).map(model => normalizeOpenRouter(model, timestamp));
  }
  if (!key) throw new Error("not_configured");

  if (provider.id === "groq") {
    const data = await getJson("https://api.groq.com/openai/v1/models", bearer(key));
    raw = data.data || [];
  } else if (provider.id === "gemini") {
    let next = "";
    for (let page = 0; page < 5; page++) {
      const url = new URL("https://generativelanguage.googleapis.com/v1beta/models");
      url.searchParams.set("key", key);
      if (next) url.searchParams.set("pageToken", next);
      const data = await getJson(url.toString());
      raw.push(...(data.models || []));
      next = data.nextPageToken || "";
      if (!next) break;
    }
  } else if (provider.id === "deepseek") {
    const data = await getJson("https://api.deepseek.com/models", bearer(key));
    raw = data.data || [];
  } else if (provider.id === "mistral") {
    const data = await getJson("https://api.mistral.ai/v1/models", bearer(key));
    raw = Array.isArray(data) ? data : (data.data || []);
  } else if (provider.id === "cohere") {
    let next = "";
    for (let page = 0; page < 5; page++) {
      const url = new URL("https://api.cohere.com/v1/models");
      url.searchParams.set("page_size", "1000");
      if (next) url.searchParams.set("page_token", next);
      const data = await getJson(url.toString(), bearer(key));
      raw.push(...(data.models || []));
      next = data.next_page_token || "";
      if (!next) break;
    }
  } else if (provider.id === "cloudflare") {
    const accountId = String(settings.cloudflareAccountId || "").trim();
    if (!accountId) throw new Error("Add your Cloudflare Account ID in Settings to sync Workers AI.");
    const url = new URL("https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) + "/ai/models/search");
    url.searchParams.set("format", "openrouter");
    url.searchParams.set("per_page", "1000");
    const data = await getJson(url.toString(), bearer(key));
    raw = data.result || [];
  } else if (provider.id === "nvidia") {
    const data = await getJson("https://integrate.api.nvidia.com/v1/models", bearer(key));
    raw = data.data || [];
  }

  return raw.filter(model => model && (model.id || model.name)).map(model => normalizeGeneric(provider.id, provider.name, model, timestamp));
}

function modelKey(model) {
  return model.providerId + "::" + model.id;
}

function compareCatalog(previous, current, successfulProviders, timestamp) {
  const oldMap = new Map((previous || []).map(model => [modelKey(model), model]));
  const newMap = new Map((current || []).map(model => [modelKey(model), model]));
  const events = [];
  for (const [key, model] of newMap) {
    const old = oldMap.get(key);
    if (!old) {
      events.push({ type: "new", providerId: model.providerId, providerName: model.providerName, modelId: model.id, modelName: model.name, details: "New model discovered", timestamp });
      continue;
    }
    if (old.inputPerMillion !== model.inputPerMillion || old.outputPerMillion !== model.outputPerMillion || old.pricingStatus !== model.pricingStatus) {
      events.push({ type: "pricing", providerId: model.providerId, providerName: model.providerName, modelId: model.id, modelName: model.name, details: "Pricing information changed", timestamp });
    }
    if (old.contextLength !== model.contextLength || JSON.stringify(old.inputModalities) !== JSON.stringify(model.inputModalities) || JSON.stringify(old.outputModalities) !== JSON.stringify(model.outputModalities) || old.deprecated !== model.deprecated) {
      events.push({ type: "metadata", providerId: model.providerId, providerName: model.providerName, modelId: model.id, modelName: model.name, details: "Model capabilities or availability metadata changed", timestamp });
    }
  }
  for (const [key, model] of oldMap) {
    if (!newMap.has(key) && successfulProviders.has(model.providerId)) {
      events.push({ type: "removed", providerId: model.providerId, providerName: model.providerName, modelId: model.id, modelName: model.name, details: "Model no longer appears in the provider catalog", timestamp });
    }
  }
  return events;
}

module.exports = {
  PROVIDERS,
  ENV_KEYS,
  fetchProvider,
  compareCatalog
};

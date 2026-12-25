export const AI_MODELS = {
  classify: "@cf/qwen/qwen3-30b-a3b",
  general: "@cf/google/gemma-4-26b-a4b-it"
};

/**
 * Invoca Workers AI disabilitando il thinking mode quando supportato
 * (evita che `reasoning` consumi `max_tokens` lasciando `content: null`).
 * Se il modello rifiuta `chat_template_kwargs`, ritenta senza parametro extra.
 */
export async function eseguiModelloAi(env, model, { messages, max_tokens, temperature }) {
  const basePayload = { messages, max_tokens, temperature };
  try {
    return await env.AI.run(model, {
      ...basePayload,
      chat_template_kwargs: { enable_thinking: false }
    });
  } catch (err) {
    const msg = String(err?.message || "").toLowerCase();
    if (msg.includes("chat_template_kwargs") || msg.includes("additional") || msg.includes("validation") || msg.includes("400")) {
      return await env.AI.run(model, basePayload);
    }
    throw err;
  }
}

/**
 * Estrae il testo pulito da una risposta Workers AI (supporta sia formato
 * legacy `{ response }` sia formato OpenAI-compatible `{ choices }`),
 * rimuovendo eventuali blocchi di ragionamento `<think>...</think>`.
 */
export function estraiTestoRispostaAi(aiResp) {
  let raw = "";
  if (typeof aiResp === "string") {
    raw = aiResp;
  } else if (typeof aiResp?.response === "string") {
    raw = aiResp.response;
  } else if (typeof aiResp?.result?.response === "string") {
    raw = aiResp.result.response;
  } else if (Array.isArray(aiResp?.choices) && aiResp.choices.length > 0) {
    const content = aiResp.choices[0]?.message?.content;
    if (typeof content === "string") {
      raw = content;
    } else if (Array.isArray(content)) {
      raw = content
        .map((part) => (typeof part?.text === "string" ? part.text : ""))
        .join("");
    }
  } else if (aiResp?.response && typeof aiResp.response === "object") {
    raw = JSON.stringify(aiResp.response);
  }

  return String(raw || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/gi, "")
    .trim();
}

/**
 * Estrae e parsifica il primo oggetto JSON valido dalla risposta AI,
 * dopo aver rimosso `<think>...</think>` ed eventuali fence Markdown.
 */
export function estraiJsonDaRispostaAi(aiResp) {
  const testoPulito = estraiTestoRispostaAi(aiResp)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const match = testoPulito.match(/\{[\s\S]*\}/);
  if (!match) {
    return { ok: false, raw: testoPulito, data: null };
  }
  try {
    return { ok: true, raw: testoPulito, data: JSON.parse(match[0]) };
  } catch {
    return { ok: false, raw: testoPulito, data: null };
  }
}

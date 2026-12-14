export type AssistantEngine = "nlp";

/**
 * In Phase 2, offline TypeScript NLP is the sole engine for both
 * development and production releases.
 */
export function selectAssistantEngine(_isDev?: boolean, _configured?: string): AssistantEngine {
  return "nlp";
}

export const USE_NLP_ASSISTANT = true;

type LicenseState = { activated: boolean; expired: boolean; clockWarning?: unknown };
export function assistantLandingRoute(license: LicenseState, pinMustChange: boolean, _useNlp: boolean = true) {
  if (!license.activated) return "/activate" as const;
  if (license.expired && license.clockWarning) return "/date-error" as const;
  if (license.expired) return "/expired" as const;
  if (pinMustChange) return "/set-owner-pin" as const;
  return "/(tabs)" as const;
}

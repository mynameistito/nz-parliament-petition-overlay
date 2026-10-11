/** A parsed, trusted projection of the upstream petition payload. */
export type PetitionSnapshot = Readonly<{
  closingAt: string;
  isClosed: boolean;
  signatureCount: number;
  status: string;
}>;

/** Stable failure categories that are safe to persist and expose. */
export type PetitionFetchErrorCode =
  | "invalid_payload"
  | "upstream_http_error"
  | "upstream_unreachable";

/** The expected result of reading and parsing the public petition API. */
export type PetitionFetchResult =
  | Readonly<{ ok: true; snapshot: PetitionSnapshot }>
  | Readonly<{ errorCode: PetitionFetchErrorCode; ok: false }>;

type JsonRecord = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

const isValidSignatureCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * Parses the untrusted Parliament API payload into the exact fields used by the
 * checker. Returns null when any required invariant is missing.
 */
export const parsePetitionPayload = (
  value: unknown,
  petitionId: string
): PetitionSnapshot | null => {
  if (
    !isRecord(value) ||
    value["id"] !== petitionId ||
    !isRecord(value["status"])
  ) {
    return null;
  }

  const { signatureCount, isClosed, signatureClosingDate } = value;
  const { statusName } = value["status"];
  if (
    !isValidSignatureCount(signatureCount) ||
    typeof isClosed !== "boolean" ||
    !isNonEmptyString(signatureClosingDate) ||
    !isNonEmptyString(statusName)
  ) {
    return null;
  }

  return {
    closingAt: signatureClosingDate,
    isClosed,
    signatureCount,
    status: statusName,
  };
};

/**
 * Fetches one petition snapshot. Network, HTTP, and payload failures are
 * classified as values so callers can record the failed pulse without logging
 * arbitrary upstream content.
 */
export const fetchPetitionSnapshot = async (
  petitionId: string,
  fetcher: typeof fetch = fetch
): Promise<PetitionFetchResult> => {
  const petitionApiUrl = `https://petitions.parliament.nz/api/petition/${encodeURIComponent(petitionId)}`;
  let response: Response;
  try {
    response = await fetcher(petitionApiUrl, {
      headers: {
        accept: "application/json",
        "user-agent": "nz-parliament-petition-overlay/1.0",
      },
    });
  } catch {
    return { errorCode: "upstream_unreachable", ok: false };
  }

  if (!response.ok) {
    return { errorCode: "upstream_http_error", ok: false };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { errorCode: "invalid_payload", ok: false };
  }

  const snapshot = parsePetitionPayload(payload, petitionId);
  return snapshot === null
    ? { errorCode: "invalid_payload", ok: false }
    : { ok: true, snapshot };
};

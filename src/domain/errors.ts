export type DomainErrorCode =
  | "UNAUTHORIZED"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RESTAURANT_CLOSED"
  | "ALLERGEN_CONFLICT"
  | "ALLERGEN_DATA_MISSING"
  | "UNKNOWN_ALLERGEN"
  | "DIET_VIOLATION"
  | "BUDGET_EXCEEDED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_ALREADY_USED"
  | "CONFIRMATION_STALE"
  | "EMPTY_CART"
  | "MIXED_RESTAURANT_CART"
  | "INVALID_STATUS_TRANSITION"
  | "CANCEL_NOT_ALLOWED"
  | "APPROVAL_REQUIRED"
  | "CONFIGURATION_ERROR";

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly httpStatus: number;
  readonly safeNextStep: string;
  readonly details?: Record<string, unknown>;

  constructor(params: {
    code: DomainErrorCode;
    message: string;
    safeNextStep: string;
    httpStatus?: number;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "DomainError";
    this.code = params.code;
    this.safeNextStep = params.safeNextStep;
    this.httpStatus = params.httpStatus ?? defaultHttpStatus(params.code);
    this.details = params.details;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        safe_next_step: this.safeNextStep,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

function defaultHttpStatus(code: DomainErrorCode): number {
  switch (code) {
    case "UNAUTHORIZED":
      return 401;
    case "NOT_FOUND":
      return 404;
    case "VALIDATION_ERROR":
    case "UNKNOWN_ALLERGEN":
    case "EMPTY_CART":
    case "INVALID_STATUS_TRANSITION":
    case "CANCEL_NOT_ALLOWED":
      return 400;
    case "CONFIGURATION_ERROR":
      return 500;
    case "CONFLICT":
    case "RESTAURANT_CLOSED":
    case "ALLERGEN_CONFLICT":
    case "ALLERGEN_DATA_MISSING":
    case "DIET_VIOLATION":
    case "BUDGET_EXCEEDED":
    case "HIGH_VALUE_CONFIRMATION_REQUIRED":
    case "CONFIRMATION_INVALID":
    case "CONFIRMATION_EXPIRED":
    case "CONFIRMATION_ALREADY_USED":
    case "CONFIRMATION_STALE":
    case "MIXED_RESTAURANT_CART":
    case "APPROVAL_REQUIRED":
      return 409;
  }
}

export function isDomainError(err: unknown): err is DomainError {
  return err instanceof DomainError;
}

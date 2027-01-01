// Fixed recovery text shared by the credential worker’s caller and the named-secret editor.
export const credentialGuidance = {
  NoStorageAccess:
    "Unlock the system credential store and allow stream3 to access it.",
  PlatformFailure:
    "Check that the system credential service is running and available to your user account.",
  NoDefaultStore: "Set up a default system credential store.",
  NotSupportedByStore:
    "The system credential store does not support this operation.",
  Ambiguous: "Check the system credential store for duplicate stream3 entries.",
  BadEncoding: "The saved credential is not valid text. Enter it again.",
  BadDataFormat: "The saved credential is unreadable. Enter it again.",
  BadStoreFormat:
    "The system credential store has an unreadable format. Check it in your system’s credential manager.",
  TooLong: "The credential exceeds the system credential store’s size limit.",
  Invalid:
    "The system credential store rejected the credential. Check the value.",
  NoEntry: "The system credential store could not find the requested entry.",
  GenericFailure: "System credential access failed",
} as const;

export const obsSecretFailure = {
  store: "Could not store the production request secret.",
  forget: "Could not forget the production request secret.",
} as const;
